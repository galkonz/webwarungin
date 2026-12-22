import { getDb, idNum, runInTransaction } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import {
  HttpError,
  optionalString,
  parseBoolFlag,
  requirePositiveIntId,
  requireString,
} from '../utils/validate.js';
import {
  divMoneyByQty,
  formatQty,
  formatRupiah,
  microToNumber,
  microToRupiahInt,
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

export async function handleCreateBarangMasuk(req, res, session, body) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const idempKey = req.headers['idempotency-key'] || body.idempotency_key || '';
  const endpoint = 'POST /api/barang-masuk';

  const cached = getIdempotentResponse(db, idWarung, idempKey, endpoint);
  if (cached) {
    return sendJson(res, cached.statusCode, { ...cached.body, idempotentReplay: true });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    throw new HttpError(400, 'Daftar pembelian tidak boleh kosong.', 'VALIDATION_ERROR');
  }
  const keterangan = optionalString(body.keterangan, 'Keterangan', { max: 300 });
  const confirmBelowCost = parseBoolFlag(body.confirm_below_cost, false);
  const now = nowIso();

  // Pra-validasi baris input
  let totalPembelianMicro = 0n;
  const parsedLines = rawItems.map((raw, idx) => {
    const qtyMilli = parseQtyToMilli(raw.jumlah, `Jumlah barang #${idx + 1}`);
    const subtotalMicro = parseMoneyToMicro(
      raw.total_harga,
      `Total harga pembelian barang #${idx + 1}`
    );
    if (qtyMilli <= 0n) {
      throw new HttpError(400, `Jumlah barang #${idx + 1} harus lebih dari 0.`, 'VALIDATION_ERROR');
    }
    if (subtotalMicro <= 0n) {
      throw new HttpError(
        400,
        `Total harga pembelian barang #${idx + 1} harus lebih dari 0.`,
        'VALIDATION_ERROR'
      );
    }
    totalPembelianMicro += subtotalMicro;

    if (raw.is_new) {
      const namaBarang = requireString(raw.nama_barang, `Nama barang baru #${idx + 1}`, {
        min: 1,
        max: 120,
      });
      const satuan = requireString(raw.satuan, `Satuan ${namaBarang}`, { min: 1, max: 30 });
      const hargaJualMicro = parseMoneyToMicro(raw.harga_jual, `Harga jual ${namaBarang}`);
      if (hargaJualMicro < 0n) {
        throw new HttpError(400, `Harga jual ${namaBarang} tidak boleh negatif.`, 'VALIDATION_ERROR');
      }
      const stokMinMilli = parseQtyToMilli(
        raw.stok_minimum !== undefined && raw.stok_minimum !== '' ? raw.stok_minimum : 5,
        `Batas minimum ${namaBarang}`
      );
      if (stokMinMilli < 0n) {
        throw new HttpError(400, `Batas minimum ${namaBarang} tidak boleh negatif.`, 'VALIDATION_ERROR');
      }
      return {
        isNew: true,
        namaBarang,
        satuan,
        hargaJualMicro,
        stokMinMilli,
        qtyMilli,
        subtotalMicro,
      };
    }

    const idBarang = requirePositiveIntId(raw.id_barang, `Barang #${idx + 1}`);
    return { isNew: false, idBarang, qtyMilli, subtotalMicro };
  });

  const result = runInTransaction((tx) => {
    const warung = tx
      .prepare('SELECT saldo_kas_saat_ini_micro FROM warung WHERE id_warung = ?')
      .get(idWarung);
    const currentCash = toBig(warung.saldo_kas_saat_ini_micro);
    if (currentCash < totalPembelianMicro) {
      throw new HttpError(
        400,
        `Saldo kas tidak mencukupi. Saldo saat ini ${formatRupiah(currentCash)}, total pembelian ${formatRupiah(totalPembelianMicro)}.`,
        'INSUFFICIENT_CASH'
      );
    }

    const affectedIds = [];
    const marginWarnings = [];
    const belowCostItems = [];
    const resolvedLines = [];
    const newNamesInTx = new Set();

    for (const line of parsedLines) {
      let idBarang;
      let namaBarang;
      let satuan;
      let prevAvgMicro = 0n;
      let prevStokMilli = 0n;
      let prevNilaiMicro = 0n;
      let hargaJualMicro = 0n;

      if (line.isNew) {
        const lower = line.namaBarang.toLowerCase();
        if (newNamesInTx.has(lower)) {
          throw new HttpError(
            400,
            `Barang baru "${line.namaBarang}" muncul lebih dari sekali dalam transaksi ini.`,
            'DUPLICATE_ITEM'
          );
        }
        newNamesInTx.add(lower);
        const dup = tx
          .prepare('SELECT id_barang FROM barang WHERE id_warung = ? AND lower(trim(nama_barang)) = lower(trim(?))')
          .get(idWarung, line.namaBarang);
        if (dup) {
          throw new HttpError(
            409,
            `Barang "${line.namaBarang}" sudah tersedia di Data Barang. Pilih barang tersebut dari pencarian.`,
            'DUPLICATE_ITEM'
          );
        }
        const info = tx
          .prepare(`
            INSERT INTO barang (
              id_warung, nama_barang, satuan, stok_awal_milli, harga_modal_awal_micro,
              nilai_awal_micro, tanggal_efektif_persediaan_awal, status_estimasi_harga_modal,
              stok_saat_ini_milli, nilai_persediaan_micro, harga_modal_rata_rata_micro,
              harga_jual_micro, stok_minimum_milli, status_barang, created_at, updated_at
            ) VALUES (?, ?, ?, 0, 0, 0, ?, 'pasti', 0, 0, 0, ?, ?, 'aktif', ?, ?)
          `)
          .run(
            idWarung,
            line.namaBarang,
            line.satuan,
            now,
            line.hargaJualMicro,
            line.stokMinMilli,
            now,
            now
          );
        idBarang = idNum(info.lastInsertRowid);
        namaBarang = line.namaBarang;
        satuan = line.satuan;
        hargaJualMicro = line.hargaJualMicro;
        tx.prepare(`
          INSERT INTO inventory_state_alerts (id_barang, id_warung, last_state, updated_at)
          VALUES (?, ?, 'habis', ?)
        `).run(idBarang, idWarung, now);
      } else {
        const item = tx
          .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
          .get(line.idBarang, idWarung);
        if (!item) {
          throw new HttpError(404, 'Salah satu barang tidak ditemukan.', 'NOT_FOUND');
        }
        if (item.status_barang !== 'aktif') {
          throw new HttpError(
            400,
            `Barang "${item.nama_barang}" sedang nonaktif. Aktifkan terlebih dahulu untuk mencatat pembelian.`,
            'ITEM_INACTIVE'
          );
        }
        idBarang = idNum(item.id_barang);
        namaBarang = item.nama_barang;
        satuan = item.satuan;
        prevAvgMicro = toBig(item.harga_modal_rata_rata_micro);
        prevStokMilli = toBig(item.stok_saat_ini_milli);
        prevNilaiMicro = toBig(item.nilai_persediaan_micro);
        hargaJualMicro = toBig(item.harga_jual_micro);
      }

      const newStokMilli = prevStokMilli + line.qtyMilli;
      const newNilaiMicro = prevNilaiMicro + line.subtotalMicro;
      const newAvgMicro = divMoneyByQty(newNilaiMicro, newStokMilli);
      const hargaBeliSatuanMicro = divMoneyByQty(line.subtotalMicro, line.qtyMilli);

      if (hargaJualMicro < newAvgMicro) {
        belowCostItems.push(namaBarang);
      }
      if (!line.isNew && prevAvgMicro > 0n && newAvgMicro > prevAvgMicro) {
        marginWarnings.push(
          `Harga modal rata-rata ${namaBarang} naik dari ${formatRupiah(prevAvgMicro)} menjadi ${formatRupiah(newAvgMicro)} per ${satuan}. Pertimbangkan meninjau harga jual.`
        );
      }

      affectedIds.push(idBarang);
      resolvedLines.push({
        idBarang,
        namaBarang,
        satuan,
        qtyMilli: line.qtyMilli,
        subtotalMicro: line.subtotalMicro,
        hargaBeliSatuanMicro,
        prevAvgMicro,
        newAvgMicro,
      });
    }

    if (belowCostItems.length > 0 && !confirmBelowCost) {
      throw new HttpError(
        409,
        `Harga jual lebih rendah dari harga modal terbaru untuk: ${belowCostItems.join(', ')}. Lanjutkan penyimpanan?`,
        'BELOW_COST_WARNING',
        { requiresConfirmation: true, items: belowCostItems }
      );
    }

    const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'BM');
    const bmInfo = tx
      .prepare(`
        INSERT INTO barang_masuk (
          id_warung, nomor_transaksi, tanggal_transaksi, total_pembelian_micro,
          keterangan, status_transaksi, urutan_kronologis, created_at
        ) VALUES (?, ?, ?, ?, ?, 'aktif', ?, ?)
      `)
      .run(idWarung, nomorTransaksi, now, totalPembelianMicro, keterangan, seq, now);
    const idBarangMasuk = idNum(bmInfo.lastInsertRowid);

    const insDetail = tx.prepare(`
      INSERT INTO detail_barang_masuk (
        id_barang_masuk, id_barang, jumlah_masuk_milli, harga_beli_satuan_micro,
        subtotal_micro, modal_rata_rata_sebelum_micro, modal_rata_rata_sesudah_micro
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const l of resolvedLines) {
      insDetail.run(
        idBarangMasuk,
        l.idBarang,
        l.qtyMilli,
        l.hargaBeliSatuanMicro,
        l.subtotalMicro,
        l.prevAvgMicro,
        l.newAvgMicro
      );
    }

    const ringkasan = resolvedLines
      .map((l) => `${l.namaBarang} (${formatQty(l.qtyMilli)} ${l.satuan})`)
      .join(', ');
    tx.prepare(`
      INSERT INTO transaksi_ledger (
        id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
        tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
        status_transaksi, created_at
      ) VALUES (?, ?, 'barang_masuk', ?, ?, ?, 0, ?, ?, 'aktif', ?)
    `).run(idWarung, nomorTransaksi, idBarangMasuk, seq, now, totalPembelianMicro, ringkasan, now);

    const sim = recalculateAndPersistWarung(tx, idWarung);
    const pushQueue = evaluateStockTransitionAlerts(tx, idWarung, [...new Set(affectedIds)]);

    const responseBody = {
      message: 'Transaksi barang masuk berhasil disimpan.',
      transaksi: {
        id_barang_masuk: idBarangMasuk,
        nomor_transaksi: nomorTransaksi,
        tanggal_transaksi: now,
        total_pembelian: microToRupiahInt(totalPembelianMicro),
        saldo_kas_setelah: microToRupiahInt(sim.cashMicro),
        items: resolvedLines.map((l) => {
          const st = sim.itemState.get(l.idBarang);
          return {
            id_barang: l.idBarang,
            nama_barang: l.namaBarang,
            satuan: l.satuan,
            jumlah: Number(l.qtyMilli) / 1000,
            harga_beli_satuan: microToNumber(l.hargaBeliSatuanMicro, 2),
            subtotal: microToRupiahInt(l.subtotalMicro),
            modal_rata_rata_sesudah: microToNumber(st.avgMicro, 2),
            stok_setelah: Number(st.stokMilli) / 1000,
            status_stok: computeStockStatus(
              st.stokMilli,
              tx.prepare('SELECT stok_minimum_milli FROM barang WHERE id_barang = ?').get(l.idBarang)
                .stok_minimum_milli
            ),
          };
        }),
      },
      warnings: marginWarnings,
    };

    saveIdempotentResponse(tx, idWarung, idempKey, endpoint, 201, responseBody);
    return { responseBody, pushQueue };
  }, db);

  // Kirim push notification di luar transaksi DB (non-blocking)
  dispatchPushQueue(db, result.pushQueue).catch(() => {});

  sendJson(res, 201, result.responseBody);
}
