import { getDb, idNum, runInTransaction } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import {
  HttpError,
  optionalString,
  requirePositiveIntId,
} from '../utils/validate.js';
import {
  formatQty,
  microToNumber,
  microToRupiahInt,
  mulQtyMoney,
  parseQtyToMilli,
  toBig,
} from '../accounting/decimal.js';
import {
  allocateTransactionNumber,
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

export async function handleCreateBarangKeluar(req, res, session, body) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const idempKey = req.headers['idempotency-key'] || body.idempotency_key || '';
  const endpoint = 'POST /api/barang-keluar';

  const cached = getIdempotentResponse(db, idWarung, idempKey, endpoint);
  if (cached) {
    return sendJson(res, cached.statusCode, { ...cached.body, idempotentReplay: true });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    throw new HttpError(400, 'Daftar penjualan tidak boleh kosong.', 'VALIDATION_ERROR');
  }
  const keterangan = optionalString(body.keterangan, 'Keterangan', { max: 300 });
  const now = nowIso();

  // Gabungkan kuantitas bila barang yang sama dikirim berulang dalam satu keranjang
  const grouped = new Map();
  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    const idBarang = requirePositiveIntId(raw.id_barang, `Barang #${i + 1}`);
    const qtyMilli = parseQtyToMilli(raw.jumlah, `Jumlah barang #${i + 1}`);
    if (qtyMilli <= 0n) {
      throw new HttpError(400, `Jumlah barang #${i + 1} harus lebih dari 0.`, 'VALIDATION_ERROR');
    }
    grouped.set(idBarang, (grouped.get(idBarang) || 0n) + qtyMilli);
  }

  const result = runInTransaction((tx) => {
    const lines = [];
    let totalPenjualanMicro = 0n;
    const affectedIds = [];

    for (const [idBarang, qtyMilli] of grouped.entries()) {
      const item = tx
        .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
        .get(idBarang, idWarung);
      if (!item) {
        throw new HttpError(404, 'Salah satu barang tidak ditemukan.', 'NOT_FOUND');
      }
      if (item.status_barang !== 'aktif') {
        throw new HttpError(
          400,
          `Barang "${item.nama_barang}" sedang nonaktif dan tidak dapat dijual.`,
          'ITEM_INACTIVE'
        );
      }
      const stokTersedia = toBig(item.stok_saat_ini_milli);
      if (qtyMilli > stokTersedia) {
        throw new HttpError(
          400,
          `Stok ${item.nama_barang} tidak mencukupi. Stok tersedia: ${formatQty(stokTersedia)} ${item.satuan}, diminta: ${formatQty(qtyMilli)} ${item.satuan}.`,
          'INSUFFICIENT_STOCK'
        );
      }
      const hargaJualMicro = toBig(item.harga_jual_micro);
      const hargaModalMicro = toBig(item.harga_modal_rata_rata_micro);
      const subtotalPenjualanMicro = mulQtyMoney(qtyMilli, hargaJualMicro);
      totalPenjualanMicro += subtotalPenjualanMicro;
      affectedIds.push(idBarang);
      lines.push({
        idBarang,
        namaBarang: item.nama_barang,
        satuan: item.satuan,
        qtyMilli,
        hargaJualMicro,
        hargaModalMicro,
        subtotalPenjualanMicro,
      });
    }

    const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'BK');
    const bkInfo = tx
      .prepare(`
        INSERT INTO barang_keluar (
          id_warung, nomor_transaksi, tanggal_transaksi, total_penjualan_micro,
          total_hpp_micro, laba_kotor_micro, keterangan, status_transaksi,
          urutan_kronologis, created_at
        ) VALUES (?, ?, ?, ?, 0, 0, ?, 'aktif', ?, ?)
      `)
      .run(idWarung, nomorTransaksi, now, totalPenjualanMicro, keterangan, seq, now);
    const idBarangKeluar = idNum(bkInfo.lastInsertRowid);

    const insDetail = tx.prepare(`
      INSERT INTO detail_barang_keluar (
        id_barang_keluar, id_barang, jumlah_keluar_milli, harga_jual_satuan_micro,
        harga_modal_satuan_micro, subtotal_penjualan_micro, subtotal_hpp_micro, laba_kotor_micro
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0)
    `);
    for (const l of lines) {
      insDetail.run(
        idBarangKeluar,
        l.idBarang,
        l.qtyMilli,
        l.hargaJualMicro,
        l.hargaModalMicro,
        l.subtotalPenjualanMicro
      );
    }

    const ringkasan = lines
      .map((l) => `${l.namaBarang} (${formatQty(l.qtyMilli)} ${l.satuan})`)
      .join(', ');
    tx.prepare(`
      INSERT INTO transaksi_ledger (
        id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
        tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
        status_transaksi, created_at
      ) VALUES (?, ?, 'barang_keluar', ?, ?, ?, ?, 0, ?, 'aktif', ?)
    `).run(idWarung, nomorTransaksi, idBarangKeluar, seq, now, totalPenjualanMicro, ringkasan, now);

    // Hitung ulang & persist HPP, laba kotor, stok, saldo kas
    const sim = recalculateAndPersistWarung(tx, idWarung);
    const updatedHeader = tx
      .prepare('SELECT * FROM barang_keluar WHERE id_barang_keluar = ?')
      .get(idBarangKeluar);
    const updatedDetails = tx
      .prepare(`
        SELECT d.*, b.nama_barang, b.satuan
        FROM detail_barang_keluar d
        JOIN barang b ON b.id_barang = d.id_barang
        WHERE d.id_barang_keluar = ?
      `)
      .all(idBarangKeluar);

    const pushQueue = evaluateStockTransitionAlerts(tx, idWarung, affectedIds);

    const responseBody = {
      message: 'Transaksi penjualan berhasil disimpan.',
      transaksi: {
        id_barang_keluar: idBarangKeluar,
        nomor_transaksi: nomorTransaksi,
        tanggal_transaksi: now,
        total_penjualan: microToRupiahInt(updatedHeader.total_penjualan_micro),
        total_hpp: microToRupiahInt(updatedHeader.total_hpp_micro),
        laba_kotor: microToRupiahInt(updatedHeader.laba_kotor_micro),
        saldo_kas_setelah: microToRupiahInt(sim.cashMicro),
        items: updatedDetails.map((d) => ({
          id_barang: idNum(d.id_barang),
          nama_barang: d.nama_barang,
          satuan: d.satuan,
          jumlah: Number(d.jumlah_keluar_milli) / 1000,
          harga_jual_satuan: microToRupiahInt(d.harga_jual_satuan_micro),
          harga_modal_satuan: microToNumber(d.harga_modal_satuan_micro, 2),
          subtotal_penjualan: microToRupiahInt(d.subtotal_penjualan_micro),
          subtotal_hpp: microToRupiahInt(d.subtotal_hpp_micro),
          laba_kotor: microToRupiahInt(d.laba_kotor_micro),
        })),
      },
      notifikasi_terpicu: pushQueue.length,
    };

    saveIdempotentResponse(tx, idWarung, idempKey, endpoint, 201, responseBody);
    return { responseBody, pushQueue };
  }, db);

  dispatchPushQueue(db, result.pushQueue).catch(() => {});

  sendJson(res, 201, result.responseBody);
}
