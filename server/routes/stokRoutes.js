import { getDb, idNum, runInTransaction } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import {
  HttpError,
  requireEnum,
  requirePositiveIntId,
  requireString,
} from '../utils/validate.js';
import {
  formatQty,
  microToNumber,
  microToRupiahInt,
  milliToNumber,
  mulQtyMoney,
  parseMoneyToMicro,
  parseQtyToMilli,
  toBig,
} from '../accounting/decimal.js';
import {
  allocateTransactionNumber,
  computeStockStatus,
  recalculateAndPersistWarung,
} from '../accounting/engine.js';
import {
  dispatchPushQueue,
  evaluateStockTransitionAlerts,
} from '../services/notifications.js';
import {
  getIdempotentResponse,
  saveIdempotentResponse,
} from '../services/idempotency.js';

export function handleGetStok(req, res, session, query) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const q = (query.get('q') || '').trim().toLowerCase();
  const statusFilter = query.get('status') || 'all';

  const allActive = db
    .prepare("SELECT * FROM barang WHERE id_warung = ? AND status_barang = 'aktif' ORDER BY lower(nama_barang) ASC")
    .all(idWarung);

  let aman = 0;
  let menipis = 0;
  let habis = 0;
  const mapped = allActive.map((r) => {
    const status = computeStockStatus(r.stok_saat_ini_milli, r.stok_minimum_milli);
    if (status === 'aman') aman += 1;
    else if (status === 'menipis') menipis += 1;
    else habis += 1;
    return {
      id_barang: idNum(r.id_barang),
      nama_barang: r.nama_barang,
      satuan: r.satuan,
      stok_saat_ini: milliToNumber(r.stok_saat_ini_milli),
      stok_minimum: milliToNumber(r.stok_minimum_milli),
      harga_modal_rata_rata: microToNumber(r.harga_modal_rata_rata_micro, 2),
      harga_modal_rata_rata_micro: toBig(r.harga_modal_rata_rata_micro).toString(),
      harga_jual: microToRupiahInt(r.harga_jual_micro),
      nilai_persediaan: microToRupiahInt(r.nilai_persediaan_micro),
      status_stok: status,
    };
  });

  const filtered = mapped.filter((it) => {
    if (statusFilter !== 'all' && it.status_stok !== statusFilter) return false;
    if (q && !it.nama_barang.toLowerCase().includes(q)) return false;
    return true;
  });

  const riwayatPenyesuaian = db
    .prepare(`
      SELECT ps.*, b.nama_barang, b.satuan
      FROM penyesuaian_stok ps
      JOIN barang b ON b.id_barang = ps.id_barang
      WHERE ps.id_warung = ?
      ORDER BY ps.tanggal_transaksi DESC, ps.urutan_kronologis DESC
      LIMIT 30
    `)
    .all(idWarung)
    .map((p) => ({
      id_penyesuaian: idNum(p.id_penyesuaian),
      nomor_transaksi: p.nomor_transaksi,
      id_barang: idNum(p.id_barang),
      nama_barang: p.nama_barang,
      satuan: p.satuan,
      stok_sebelum: milliToNumber(p.stok_sebelum_milli),
      stok_aktual: milliToNumber(p.stok_aktual_milli),
      selisih_stok: milliToNumber(p.selisih_stok_milli),
      nilai_selisih: microToRupiahInt(p.nilai_selisih_micro),
      kategori_penyesuaian: p.kategori_penyesuaian,
      alasan: p.alasan,
      status_transaksi: p.status_transaksi,
      tanggal_transaksi: p.tanggal_transaksi,
    }));

  sendJson(res, 200, {
    ringkasan: {
      total_jenis: allActive.length,
      aman,
      menipis,
      habis,
    },
    items: filtered,
    riwayat_penyesuaian: riwayatPenyesuaian,
  });
}

export async function handleCreatePenyesuaianStok(req, res, session, body) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const idempKey = req.headers['idempotency-key'] || body.idempotency_key || '';
  const endpoint = 'POST /api/stok/penyesuaian';

  const cached = getIdempotentResponse(db, idWarung, idempKey, endpoint);
  if (cached) {
    return sendJson(res, cached.statusCode, { ...cached.body, idempotentReplay: true });
  }

  // Jika disebabkan penjualan belum dicatat, tolak dan arahkan ke Barang Keluar.
  if (body.kategori_penyesuaian === 'penjualan_belum_dicatat') {
    throw new HttpError(
      400,
      'Jika selisih disebabkan penjualan yang belum dicatat, jangan gunakan Penyesuaian Stok. Silakan catat transaksi melalui menu Barang Keluar.',
      'REDIRECT_BARANG_KELUAR'
    );
  }

  const idBarang = requirePositiveIntId(body.id_barang, 'Barang');
  const stokAktualMilli = parseQtyToMilli(body.stok_aktual, 'Jumlah stok sebenarnya');
  if (stokAktualMilli < 0n) {
    throw new HttpError(400, 'Stok sebenarnya tidak boleh negatif.', 'VALIDATION_ERROR');
  }
  const kategori = requireEnum(
    body.kategori_penyesuaian,
    ['rusak', 'hilang', 'koreksi_persediaan_awal', 'keuntungan_penyesuaian'],
    'Kategori penyesuaian'
  );
  const alasan = requireString(body.alasan, 'Alasan penyesuaian', { min: 3, max: 300 });
  const now = nowIso();

  const result = runInTransaction((tx) => {
    const item = tx
      .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
      .get(idBarang, idWarung);
    if (!item) {
      throw new HttpError(404, 'Barang tidak ditemukan.', 'NOT_FOUND');
    }

    const stokSebelumMilli = toBig(item.stok_saat_ini_milli);
    const selisihMilli = stokAktualMilli - stokSebelumMilli;
    if (selisihMilli === 0n) {
      throw new HttpError(
        400,
        'Stok sebenarnya sama dengan stok dalam sistem. Tidak ada selisih yang perlu disesuaikan.',
        'NO_CHANGE'
      );
    }

    if (selisihMilli < 0n && !['rusak', 'hilang'].includes(kategori)) {
      throw new HttpError(
        400,
        'Untuk pengurangan stok, pilih kategori "Barang Rusak" atau "Barang Hilang".',
        'VALIDATION_ERROR'
      );
    }
    if (
      selisihMilli > 0n &&
      !['koreksi_persediaan_awal', 'keuntungan_penyesuaian'].includes(kategori)
    ) {
      throw new HttpError(
        400,
        'Untuk kelebihan stok, pilih kategori "Koreksi Persediaan Awal" atau "Keuntungan Penyesuaian Stok".',
        'VALIDATION_ERROR'
      );
    }

    let unitCostMicro = toBig(item.harga_modal_rata_rata_micro);
    if (selisihMilli > 0n && unitCostMicro === 0n) {
      if (body.harga_modal_satuan !== undefined && body.harga_modal_satuan !== '') {
        unitCostMicro = parseMoneyToMicro(body.harga_modal_satuan, 'Harga modal satuan');
        if (unitCostMicro < 0n) {
          throw new HttpError(400, 'Harga modal satuan tidak boleh negatif.', 'VALIDATION_ERROR');
        }
      }
    }
    const nilaiPreviewMicro =
      selisihMilli < 0n
        ? -mulQtyMoney(-selisihMilli, unitCostMicro)
        : mulQtyMoney(selisihMilli, unitCostMicro);

    const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'PS');
    const psInfo = tx
      .prepare(`
        INSERT INTO penyesuaian_stok (
          id_warung, id_barang, nomor_transaksi, stok_sebelum_milli, stok_aktual_milli,
          selisih_stok_milli, harga_modal_satuan_micro, nilai_selisih_micro,
          kategori_penyesuaian, alasan, tanggal_transaksi, status_transaksi,
          urutan_kronologis, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?, ?)
      `)
      .run(
        idWarung,
        idBarang,
        nomorTransaksi,
        stokSebelumMilli,
        stokAktualMilli,
        selisihMilli,
        unitCostMicro,
        nilaiPreviewMicro,
        kategori,
        alasan,
        now,
        seq,
        now
      );
    const idPenyesuaian = idNum(psInfo.lastInsertRowid);

    const ringkasan = `${item.nama_barang}: ${formatQty(stokSebelumMilli)} -> ${formatQty(stokAktualMilli)} ${item.satuan} (${kategori.replace(/_/g, ' ')})`;
    tx.prepare(`
      INSERT INTO transaksi_ledger (
        id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
        tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
        status_transaksi, created_at
      ) VALUES (?, ?, 'penyesuaian_stok', ?, ?, ?, 0, 0, ?, 'aktif', ?)
    `).run(idWarung, nomorTransaksi, idPenyesuaian, seq, now, ringkasan, now);

    const sim = recalculateAndPersistWarung(tx, idWarung);
    const saved = tx
      .prepare('SELECT * FROM penyesuaian_stok WHERE id_penyesuaian = ?')
      .get(idPenyesuaian);
    const pushQueue = evaluateStockTransitionAlerts(tx, idWarung, [idBarang]);

    const responseBody = {
      message: 'Penyesuaian stok berhasil disimpan.',
      penyesuaian: {
        id_penyesuaian: idPenyesuaian,
        nomor_transaksi: nomorTransaksi,
        id_barang: idBarang,
        nama_barang: item.nama_barang,
        stok_sebelum: milliToNumber(saved.stok_sebelum_milli),
        stok_aktual: milliToNumber(saved.stok_aktual_milli),
        selisih_stok: milliToNumber(saved.selisih_stok_milli),
        harga_modal_satuan: microToNumber(saved.harga_modal_satuan_micro, 2),
        nilai_selisih: microToRupiahInt(saved.nilai_selisih_micro),
        kategori_penyesuaian: saved.kategori_penyesuaian,
        alasan: saved.alasan,
        saldo_kas_setelah: microToRupiahInt(sim.cashMicro),
      },
    };

    saveIdempotentResponse(tx, idWarung, idempKey, endpoint, 201, responseBody);
    return { responseBody, pushQueue };
  }, db);

  dispatchPushQueue(db, result.pushQueue).catch(() => {});

  sendJson(res, 201, result.responseBody);
}
