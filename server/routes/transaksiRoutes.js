import { getDb, idNum, runInTransaction } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso, wibDayEndUtcIso, wibDayStartUtcIso } from '../utils/time.js';
import {
  HttpError,
  optionalString,
  requireDateKey,
  requireEnum,
  requirePositiveIntId,
  requireString,
} from '../utils/validate.js';
import {
  divMoneyByQty,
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
  recalculateAndPersistWarung,
} from '../accounting/engine.js';
import {
  dispatchPushQueue,
  evaluateStockTransitionAlerts,
} from '../services/notifications.js';

function loadTransactionDetailObject(db, idWarung, ledgerRow) {
  const jenis = ledgerRow.jenis_transaksi;
  const idRef = idNum(ledgerRow.id_ref);
  const base = {
    id_ledger: idNum(ledgerRow.id_ledger),
    nomor_transaksi: ledgerRow.nomor_transaksi,
    jenis_transaksi: jenis,
    id_ref: idRef,
    tanggal_transaksi: ledgerRow.tanggal_transaksi,
    status_transaksi: ledgerRow.status_transaksi,
    kas_masuk: microToRupiahInt(ledgerRow.kas_masuk_micro),
    kas_keluar: microToRupiahInt(ledgerRow.kas_keluar_micro),
    ringkasan: ledgerRow.ringkasan,
    can_correct: ledgerRow.status_transaksi === 'aktif' && jenis !== 'koreksi_transaksi',
  };

  if (jenis === 'barang_masuk') {
    const h = db
      .prepare('SELECT * FROM barang_masuk WHERE id_barang_masuk = ? AND id_warung = ?')
      .get(idRef, idWarung);
    const items = db
      .prepare(`
        SELECT d.*, b.nama_barang, b.satuan
        FROM detail_barang_masuk d
        JOIN barang b ON b.id_barang = d.id_barang
        WHERE d.id_barang_masuk = ?
        ORDER BY d.id_detail_masuk ASC
      `)
      .all(idRef)
      .map((d) => ({
        id_barang: idNum(d.id_barang),
        nama_barang: d.nama_barang,
        satuan: d.satuan,
        jumlah: milliToNumber(d.jumlah_masuk_milli),
        harga_beli_satuan: microToNumber(d.harga_beli_satuan_micro, 2),
        subtotal: microToRupiahInt(d.subtotal_micro),
        modal_rata_rata_sebelum: microToNumber(d.modal_rata_rata_sebelum_micro, 2),
        modal_rata_rata_sesudah: microToNumber(d.modal_rata_rata_sesudah_micro, 2),
      }));
    return {
      ...base,
      nominal: h ? microToRupiahInt(h.total_pembelian_micro) : 0,
      keterangan: h?.keterangan || '',
      items,
    };
  }

  if (jenis === 'barang_keluar') {
    const h = db
      .prepare('SELECT * FROM barang_keluar WHERE id_barang_keluar = ? AND id_warung = ?')
      .get(idRef, idWarung);
    const items = db
      .prepare(`
        SELECT d.*, b.nama_barang, b.satuan
        FROM detail_barang_keluar d
        JOIN barang b ON b.id_barang = d.id_barang
        WHERE d.id_barang_keluar = ?
        ORDER BY d.id_detail_keluar ASC
      `)
      .all(idRef)
      .map((d) => ({
        id_barang: idNum(d.id_barang),
        nama_barang: d.nama_barang,
        satuan: d.satuan,
        jumlah: milliToNumber(d.jumlah_keluar_milli),
        harga_jual_satuan: microToRupiahInt(d.harga_jual_satuan_micro),
        harga_modal_satuan: microToNumber(d.harga_modal_satuan_micro, 2),
        subtotal_penjualan: microToRupiahInt(d.subtotal_penjualan_micro),
        subtotal_hpp: microToRupiahInt(d.subtotal_hpp_micro),
        laba_kotor: microToRupiahInt(d.laba_kotor_micro),
      }));
    return {
      ...base,
      nominal: h ? microToRupiahInt(h.total_penjualan_micro) : 0,
      total_hpp: h ? microToRupiahInt(h.total_hpp_micro) : 0,
      laba_kotor: h ? microToRupiahInt(h.laba_kotor_micro) : 0,
      keterangan: h?.keterangan || '',
      items,
    };
  }

  if (
    ['pemasukan_lainnya', 'pengeluaran_operasional', 'pengambilan_pribadi', 'tambahan_modal'].includes(
      jenis
    )
  ) {
    const k = db
      .prepare('SELECT * FROM keuangan WHERE id_keuangan = ? AND id_warung = ?')
      .get(idRef, idWarung);
    return {
      ...base,
      nominal: k ? microToRupiahInt(k.nominal_micro) : 0,
      keterangan: k?.keterangan || '',
    };
  }

  if (jenis === 'penyesuaian_stok') {
    const p = db
      .prepare(`
        SELECT ps.*, b.nama_barang, b.satuan
        FROM penyesuaian_stok ps
        JOIN barang b ON b.id_barang = ps.id_barang
        WHERE ps.id_penyesuaian = ? AND ps.id_warung = ?
      `)
      .get(idRef, idWarung);
    return {
      ...base,
      id_barang: p ? idNum(p.id_barang) : null,
      nama_barang: p?.nama_barang || '',
      satuan: p?.satuan || '',
      stok_sebelum: p ? milliToNumber(p.stok_sebelum_milli) : 0,
      stok_aktual: p ? milliToNumber(p.stok_aktual_milli) : 0,
      selisih_stok: p ? milliToNumber(p.selisih_stok_milli) : 0,
      harga_modal_satuan: p ? microToNumber(p.harga_modal_satuan_micro, 2) : 0,
      nilai_selisih: p ? microToRupiahInt(p.nilai_selisih_micro) : 0,
      nominal: p ? microToRupiahInt(p.nilai_selisih_micro) : 0,
      kategori_penyesuaian: p?.kategori_penyesuaian || '',
      keterangan: p?.alasan || '',
    };
  }

  if (jenis === 'koreksi_transaksi') {
    const k = db
      .prepare(`
        SELECT kt.*, u.nama AS nama_user
        FROM koreksi_transaksi kt
        JOIN users u ON u.id_user = kt.id_user
        WHERE kt.id_koreksi = ? AND kt.id_warung = ?
      `)
      .get(idRef, idWarung);
    const hppAudit = k
      ? db
        .prepare(`
            SELECT a.*, b.nama_barang
            FROM audit_hpp_changes a
            JOIN barang b ON b.id_barang = a.id_barang
            WHERE a.id_koreksi = ? AND a.id_warung = ?
            ORDER BY a.id_audit ASC
          `)
        .all(idRef, idWarung)
        .map((a) => ({
          jenis_transaksi_terdampak: a.jenis_transaksi_terdampak,
          id_transaksi_terdampak: idNum(a.id_transaksi_terdampak),
          nama_barang: a.nama_barang,
          hpp_sebelum: microToRupiahInt(a.hpp_sebelum_micro),
          hpp_sesudah: microToRupiahInt(a.hpp_sesudah_micro),
        }))
      : [];
    return {
      ...base,
      keterangan: k?.alasan_koreksi || '',
      nama_user: k?.nama_user || '',
      id_transaksi_asal: k ? idNum(k.id_transaksi_asal) : null,
      id_transaksi_pengganti: k?.id_transaksi_pengganti ? idNum(k.id_transaksi_pengganti) : null,
      data_sebelum: k ? JSON.parse(k.data_sebelum) : null,
      data_sesudah: k ? JSON.parse(k.data_sesudah) : null,
      audit_hpp_changes: hppAudit,
    };
  }

  return base;
}

export function handleListTransaksi(req, res, session, query) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const q = (query.get('q') || '').trim().toLowerCase();
  const jenis = query.get('jenis') || 'all';
  const startDate = query.get('start') || '';
  const endDate = query.get('end') || '';
  const status = query.get('status') || 'all';

  let sql = 'SELECT * FROM transaksi_ledger WHERE id_warung = ?';
  const params = [idWarung];

  if (jenis !== 'all') {
    sql += ' AND jenis_transaksi = ?';
    params.push(jenis);
  }
  if (status === 'aktif' || status === 'dibatalkan') {
    sql += ' AND status_transaksi = ?';
    params.push(status);
  }
  if (startDate) {
    const sk = requireDateKey(startDate, 'Tanggal awal');
    sql += ' AND tanggal_transaksi >= ?';
    params.push(wibDayStartUtcIso(sk));
  }
  if (endDate) {
    const ek = requireDateKey(endDate, 'Tanggal akhir');
    sql += ' AND tanggal_transaksi <= ?';
    params.push(wibDayEndUtcIso(ek));
  }
  if (q) {
    sql += ' AND (lower(nomor_transaksi) LIKE ? OR lower(ringkasan) LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }

  sql += ' ORDER BY tanggal_transaksi DESC, urutan_kronologis DESC LIMIT 500';
  const rows = db.prepare(sql).all(...params);

  let totalKasMasukMicro = 0n;
  let totalKasKeluarMicro = 0n;

  const items = rows.map((r) => {
    if (r.status_transaksi === 'aktif') {
      totalKasMasukMicro += toBig(r.kas_masuk_micro);
      totalKasKeluarMicro += toBig(r.kas_keluar_micro);
    }
    return {
      id_ledger: idNum(r.id_ledger),
      nomor_transaksi: r.nomor_transaksi,
      jenis_transaksi: r.jenis_transaksi,
      id_ref: idNum(r.id_ref),
      tanggal_transaksi: r.tanggal_transaksi,
      kas_masuk: microToRupiahInt(r.kas_masuk_micro),
      kas_keluar: microToRupiahInt(r.kas_keluar_micro),
      ringkasan: r.ringkasan,
      status_transaksi: r.status_transaksi,
      can_correct: r.status_transaksi === 'aktif' && r.jenis_transaksi !== 'koreksi_transaksi',
    };
  });

  sendJson(res, 200, {
    ringkasan: {
      total_transaksi: items.length,
      total_kas_masuk: microToRupiahInt(totalKasMasukMicro),
      total_kas_keluar: microToRupiahInt(totalKasKeluarMicro),
    },
    items,
  });
}

export function handleGetTransaksiDetail(req, res, session, idParam) {
  const idLedger = requirePositiveIntId(idParam, 'ID Transaksi');
  const db = getDb();
  const idWarung = session.warung.id_warung;

  const ledger = db
    .prepare('SELECT * FROM transaksi_ledger WHERE id_ledger = ? AND id_warung = ?')
    .get(idLedger, idWarung);
  if (!ledger) {
    throw new HttpError(404, 'Transaksi tidak ditemukan.', 'NOT_FOUND');
  }

  const detail = loadTransactionDetailObject(db, idWarung, ledger);
  // Sertakan riwayat koreksi yang terkait transaksi ini
  const koreksiRows = db
    .prepare(`
      SELECT kt.id_koreksi, kt.alasan_koreksi, kt.tanggal_koreksi, kt.id_transaksi_asal,
             kt.id_transaksi_pengganti, u.nama AS nama_user
      FROM koreksi_transaksi kt
      JOIN users u ON u.id_user = kt.id_user
      WHERE kt.id_warung = ? AND (kt.id_transaksi_asal = ? OR kt.id_transaksi_pengganti = ?)
      ORDER BY kt.tanggal_koreksi DESC
    `)
    .all(idWarung, idLedger, idLedger)
    .map((k) => ({
      id_koreksi: idNum(k.id_koreksi),
      alasan_koreksi: k.alasan_koreksi,
      tanggal_koreksi: k.tanggal_koreksi,
      id_transaksi_asal: idNum(k.id_transaksi_asal),
      id_transaksi_pengganti: k.id_transaksi_pengganti ? idNum(k.id_transaksi_pengganti) : null,
      nama_user: k.nama_user,
    }));

  sendJson(res, 200, { transaksi: detail, koreksi: koreksiRows });
}

export async function handleKoreksiTransaksi(req, res, session, idParam, body) {
  const idLedgerAsal = requirePositiveIntId(idParam, 'ID Transaksi');
  const mode = requireEnum(body.mode, ['batalkan', 'ganti'], 'Mode koreksi');
  const alasanKoreksi = requireString(body.alasan_koreksi, 'Alasan koreksi', { min: 3, max: 300 });
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const now = nowIso();

  const result = runInTransaction((tx) => {
    const asalLedger = tx
      .prepare('SELECT * FROM transaksi_ledger WHERE id_ledger = ? AND id_warung = ?')
      .get(idLedgerAsal, idWarung);
    if (!asalLedger) {
      throw new HttpError(404, 'Transaksi tidak ditemukan.', 'NOT_FOUND');
    }
    if (asalLedger.status_transaksi !== 'aktif') {
      throw new HttpError(400, 'Transaksi yang sudah dibatalkan tidak dapat dikoreksi lagi.', 'ALREADY_CANCELLED');
    }
    if (asalLedger.jenis_transaksi === 'koreksi_transaksi') {
      throw new HttpError(400, 'Catatan audit koreksi tidak dapat dikoreksi.', 'INVALID_TYPE');
    }

    const jenis = asalLedger.jenis_transaksi;
    const idRefAsal = idNum(asalLedger.id_ref);
    const origSeq = idNum(asalLedger.urutan_kronologis);
    const origTanggal = asalLedger.tanggal_transaksi;

    const beforeSnapshot = loadTransactionDetailObject(tx, idWarung, asalLedger);
    const affectedItemIds = new Set();

    // Batalkan transaksi asal (tetap tersimpan sebagai riwayat!)
    tx.prepare("UPDATE transaksi_ledger SET status_transaksi = 'dibatalkan' WHERE id_ledger = ?").run(
      idLedgerAsal
    );

    if (jenis === 'barang_masuk') {
      tx.prepare("UPDATE barang_masuk SET status_transaksi = 'dibatalkan' WHERE id_barang_masuk = ?").run(idRefAsal);
      tx.prepare('SELECT id_barang FROM detail_barang_masuk WHERE id_barang_masuk = ?')
        .all(idRefAsal)
        .forEach((d) => affectedItemIds.add(idNum(d.id_barang)));
    } else if (jenis === 'barang_keluar') {
      tx.prepare("UPDATE barang_keluar SET status_transaksi = 'dibatalkan' WHERE id_barang_keluar = ?").run(idRefAsal);
      tx.prepare('SELECT id_barang FROM detail_barang_keluar WHERE id_barang_keluar = ?')
        .all(idRefAsal)
        .forEach((d) => affectedItemIds.add(idNum(d.id_barang)));
    } else if (jenis === 'penyesuaian_stok') {
      tx.prepare("UPDATE penyesuaian_stok SET status_transaksi = 'dibatalkan' WHERE id_penyesuaian = ?").run(idRefAsal);
      const p = tx.prepare('SELECT id_barang FROM penyesuaian_stok WHERE id_penyesuaian = ?').get(idRefAsal);
      if (p) affectedItemIds.add(idNum(p.id_barang));
    } else {
      tx.prepare("UPDATE keuangan SET status_transaksi = 'dibatalkan' WHERE id_keuangan = ?").run(idRefAsal);
    }

    let idLedgerPengganti = null;
    let afterSnapshot = { status_transaksi: 'dibatalkan', mode: 'batalkan' };

    if (mode === 'ganti') {
      const dataBaru = body.data_baru || {};
      const nomorPengganti = `${asalLedger.nomor_transaksi}-R`;

      if (jenis === 'barang_masuk') {
        const rawItems = Array.isArray(dataBaru.items) ? dataBaru.items : [];
        if (rawItems.length === 0) {
          throw new HttpError(400, 'Daftar barang pengganti tidak boleh kosong.', 'VALIDATION_ERROR');
        }
        let totalMicro = 0n;
        const lines = rawItems.map((raw, idx) => {
          const idBarang = requirePositiveIntId(raw.id_barang, `Barang #${idx + 1}`);
          const item = tx
            .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
            .get(idBarang, idWarung);
          if (!item) throw new HttpError(404, 'Barang pengganti tidak ditemukan.', 'NOT_FOUND');
          const qtyMilli = parseQtyToMilli(raw.jumlah, `Jumlah barang #${idx + 1}`);
          const subtotalMicro = parseMoneyToMicro(raw.total_harga, `Total harga #${idx + 1}`);
          if (qtyMilli <= 0n || subtotalMicro <= 0n) {
            throw new HttpError(400, 'Jumlah dan total harga harus lebih dari 0.', 'VALIDATION_ERROR');
          }
          totalMicro += subtotalMicro;
          affectedItemIds.add(idBarang);
          return {
            idBarang,
            namaBarang: item.nama_barang,
            satuan: item.satuan,
            qtyMilli,
            subtotalMicro,
            hargaBeliSatuanMicro: divMoneyByQty(subtotalMicro, qtyMilli),
          };
        });
        const ket = optionalString(dataBaru.keterangan, 'Keterangan', { max: 300 });
        const bmInfo = tx
          .prepare(`
            INSERT INTO barang_masuk (
              id_warung, nomor_transaksi, tanggal_transaksi, total_pembelian_micro,
              keterangan, status_transaksi, urutan_kronologis, created_at
            ) VALUES (?, ?, ?, ?, ?, 'aktif', ?, ?)
          `)
          .run(idWarung, nomorPengganti, origTanggal, totalMicro, ket, origSeq, now);
        const newRefId = idNum(bmInfo.lastInsertRowid);
        const insD = tx.prepare(`
          INSERT INTO detail_barang_masuk (
            id_barang_masuk, id_barang, jumlah_masuk_milli, harga_beli_satuan_micro,
            subtotal_micro, modal_rata_rata_sebelum_micro, modal_rata_rata_sesudah_micro
          ) VALUES (?, ?, ?, ?, ?, 0, 0)
        `);
        for (const l of lines) {
          insD.run(newRefId, l.idBarang, l.qtyMilli, l.hargaBeliSatuanMicro, l.subtotalMicro);
        }
        const ringkasan = lines.map((l) => `${l.namaBarang} (${formatQty(l.qtyMilli)} ${l.satuan})`).join(', ');
        const lInfo = tx
          .prepare(`
            INSERT INTO transaksi_ledger (
              id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
              tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
              status_transaksi, created_at
            ) VALUES (?, ?, 'barang_masuk', ?, ?, ?, 0, ?, ?, 'aktif', ?)
          `)
          .run(idWarung, nomorPengganti, newRefId, origSeq, origTanggal, totalMicro, ringkasan, now);
        idLedgerPengganti = idNum(lInfo.lastInsertRowid);
      } else if (jenis === 'barang_keluar') {
        const rawItems = Array.isArray(dataBaru.items) ? dataBaru.items : [];
        if (rawItems.length === 0) {
          throw new HttpError(400, 'Daftar barang penjualan pengganti tidak boleh kosong.', 'VALIDATION_ERROR');
        }
        const grouped = new Map();
        for (let i = 0; i < rawItems.length; i++) {
          const idBarang = requirePositiveIntId(rawItems[i].id_barang, `Barang #${i + 1}`);
          const qtyMilli = parseQtyToMilli(rawItems[i].jumlah, `Jumlah #${i + 1}`);
          if (qtyMilli <= 0n) throw new HttpError(400, 'Jumlah harus lebih dari 0.', 'VALIDATION_ERROR');
          const existingPrice =
            rawItems[i].harga_jual_satuan !== undefined && rawItems[i].harga_jual_satuan !== ''
              ? parseMoneyToMicro(rawItems[i].harga_jual_satuan, 'Harga jual satuan')
              : null;
          const prev = grouped.get(idBarang) || { qtyMilli: 0n, overridePrice: existingPrice };
          prev.qtyMilli += qtyMilli;
          grouped.set(idBarang, prev);
        }
        const origDetails = new Map(
          tx
            .prepare('SELECT id_barang, harga_jual_satuan_micro FROM detail_barang_keluar WHERE id_barang_keluar = ?')
            .all(idRefAsal)
            .map((d) => [idNum(d.id_barang), toBig(d.harga_jual_satuan_micro)])
        );

        let totalPenjualanMicro = 0n;
        const lines = [];
        for (const [idBarang, g] of grouped.entries()) {
          const item = tx
            .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
            .get(idBarang, idWarung);
          if (!item) throw new HttpError(404, 'Barang pengganti tidak ditemukan.', 'NOT_FOUND');
          // Gunakan harga yang berlaku saat transaksi asal jika barang sama, kecuali override eksplisit
          const hargaJualMicro =
            g.overridePrice !== null
              ? g.overridePrice
              : origDetails.has(idBarang)
                ? origDetails.get(idBarang)
                : toBig(item.harga_jual_micro);
          const subtotalMicro = mulQtyMoney(g.qtyMilli, hargaJualMicro);
          totalPenjualanMicro += subtotalMicro;
          affectedItemIds.add(idBarang);
          lines.push({
            idBarang,
            namaBarang: item.nama_barang,
            satuan: item.satuan,
            qtyMilli: g.qtyMilli,
            hargaJualMicro,
            subtotalMicro,
          });
        }
        const ket = optionalString(dataBaru.keterangan, 'Keterangan', { max: 300 });
        const bkInfo = tx
          .prepare(`
            INSERT INTO barang_keluar (
              id_warung, nomor_transaksi, tanggal_transaksi, total_penjualan_micro,
              total_hpp_micro, laba_kotor_micro, keterangan, status_transaksi,
              urutan_kronologis, created_at
            ) VALUES (?, ?, ?, ?, 0, 0, ?, 'aktif', ?, ?)
          `)
          .run(idWarung, nomorPengganti, origTanggal, totalPenjualanMicro, ket, origSeq, now);
        const newRefId = idNum(bkInfo.lastInsertRowid);
        const insD = tx.prepare(`
          INSERT INTO detail_barang_keluar (
            id_barang_keluar, id_barang, jumlah_keluar_milli, harga_jual_satuan_micro,
            harga_modal_satuan_micro, subtotal_penjualan_micro, subtotal_hpp_micro, laba_kotor_micro
          ) VALUES (?, ?, ?, ?, 0, ?, 0, 0)
        `);
        for (const l of lines) {
          insD.run(newRefId, l.idBarang, l.qtyMilli, l.hargaJualMicro, l.subtotalMicro);
        }
        const ringkasan = lines.map((l) => `${l.namaBarang} (${formatQty(l.qtyMilli)} ${l.satuan})`).join(', ');
        const lInfo = tx
          .prepare(`
            INSERT INTO transaksi_ledger (
              id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
              tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
              status_transaksi, created_at
            ) VALUES (?, ?, 'barang_keluar', ?, ?, ?, ?, 0, ?, 'aktif', ?)
          `)
          .run(idWarung, nomorPengganti, newRefId, origSeq, origTanggal, totalPenjualanMicro, ringkasan, now);
        idLedgerPengganti = idNum(lInfo.lastInsertRowid);
      } else if (jenis === 'penyesuaian_stok') {
        const origPs = tx
          .prepare('SELECT * FROM penyesuaian_stok WHERE id_penyesuaian = ?')
          .get(idRefAsal);
        const idBarang = idNum(origPs.id_barang);
        const item = tx.prepare('SELECT * FROM barang WHERE id_barang = ?').get(idBarang);
        const stokAktualMilli = parseQtyToMilli(dataBaru.stok_aktual, 'Stok sebenarnya');
        const stokSebelumOrig = toBig(origPs.stok_sebelum_milli);
        const selisihMilli = stokAktualMilli - stokSebelumOrig;
        if (selisihMilli === 0n) {
          throw new HttpError(400, 'Stok sebenarnya sama dengan stok sebelum transaksi.', 'NO_CHANGE');
        }
        const kategori = requireEnum(
          dataBaru.kategori_penyesuaian || origPs.kategori_penyesuaian,
          ['rusak', 'hilang', 'koreksi_persediaan_awal', 'keuntungan_penyesuaian'],
          'Kategori penyesuaian'
        );
        const ket = optionalString(dataBaru.alasan, 'Alasan', { max: 300 }) || alasanKoreksi;
        const psInfo = tx
          .prepare(`
            INSERT INTO penyesuaian_stok (
              id_warung, id_barang, nomor_transaksi, stok_sebelum_milli, stok_aktual_milli,
              selisih_stok_milli, harga_modal_satuan_micro, nilai_selisih_micro,
              kategori_penyesuaian, alasan, tanggal_transaksi, status_transaksi,
              urutan_kronologis, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'aktif', ?, ?)
          `)
          .run(
            idWarung,
            idBarang,
            nomorPengganti,
            stokSebelumOrig,
            stokAktualMilli,
            selisihMilli,
            origPs.harga_modal_satuan_micro,
            kategori,
            ket,
            origTanggal,
            origSeq,
            now
          );
        const newRefId = idNum(psInfo.lastInsertRowid);
        const ringkasan = `${item.nama_barang}: selisih ${formatQty(selisihMilli)} ${item.satuan} (${kategori.replace(/_/g, ' ')})`;
        const lInfo = tx
          .prepare(`
            INSERT INTO transaksi_ledger (
              id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
              tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
              status_transaksi, created_at
            ) VALUES (?, ?, 'penyesuaian_stok', ?, ?, ?, 0, 0, ?, 'aktif', ?)
          `)
          .run(idWarung, nomorPengganti, newRefId, origSeq, origTanggal, ringkasan, now);
        idLedgerPengganti = idNum(lInfo.lastInsertRowid);
        affectedItemIds.add(idBarang);
      } else {
        // keuangan
        const nominalMicro = parseMoneyToMicro(dataBaru.nominal, 'Nominal pengganti');
        if (nominalMicro <= 0n) {
          throw new HttpError(400, 'Nominal pengganti harus lebih dari 0.', 'VALIDATION_ERROR');
        }
        const ket = requireString(dataBaru.keterangan || beforeSnapshot.keterangan, 'Keterangan', {
          min: 2,
          max: 300,
        });
        const isCashOut = jenis === 'pengeluaran_operasional' || jenis === 'pengambilan_pribadi';
        const kInfo = tx
          .prepare(`
            INSERT INTO keuangan (
              id_warung, nomor_transaksi, jenis_transaksi, nominal_micro,
              keterangan, tanggal_transaksi, status_transaksi, urutan_kronologis, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'aktif', ?, ?)
          `)
          .run(idWarung, nomorPengganti, jenis, nominalMicro, ket, origTanggal, origSeq, now);
        const newRefId = idNum(kInfo.lastInsertRowid);
        const lInfo = tx
          .prepare(`
            INSERT INTO transaksi_ledger (
              id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
              tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
              status_transaksi, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?)
          `)
          .run(
            idWarung,
            nomorPengganti,
            jenis,
            newRefId,
            origSeq,
            origTanggal,
            isCashOut ? 0n : nominalMicro,
            isCashOut ? nominalMicro : 0n,
            ket,
            now
          );
        idLedgerPengganti = idNum(lInfo.lastInsertRowid);
      }
    }

    // Validasi & hitung ulang seluruh riwayat secara kronologis.
    // Jika terjadi stok negatif atau saldo kas negatif di titik mana pun, ROLLBACK otomatis!
    const sim = recalculateAndPersistWarung(tx, idWarung);

    if (idLedgerPengganti) {
      const penggantiRow = tx
        .prepare('SELECT * FROM transaksi_ledger WHERE id_ledger = ?')
        .get(idLedgerPengganti);
      afterSnapshot = loadTransactionDetailObject(tx, idWarung, penggantiRow);
    }

    const { seq: kSeq, nomorTransaksi: kNomor } = allocateTransactionNumber(tx, idWarung, 'KR');
    const kInfo = tx
      .prepare(`
        INSERT INTO koreksi_transaksi (
          id_warung, id_user, jenis_transaksi, id_transaksi_asal, id_transaksi_pengganti,
          data_sebelum, data_sesudah, alasan_koreksi, tanggal_koreksi
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        idWarung,
        session.id_user,
        jenis,
        idLedgerAsal,
        idLedgerPengganti,
        JSON.stringify(beforeSnapshot),
        JSON.stringify(afterSnapshot),
        alasanKoreksi,
        now
      );
    const idKoreksi = idNum(kInfo.lastInsertRowid);

    // Catat perubahan HPP historis untuk audit trail
    if (sim.hppChanges.length > 0) {
      const insAudit = tx.prepare(`
        INSERT INTO audit_hpp_changes (
          id_warung, id_koreksi, jenis_transaksi_terdampak, id_transaksi_terdampak,
          id_barang, hpp_sebelum_micro, hpp_sesudah_micro, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of sim.hppChanges) {
        insAudit.run(
          idWarung,
          idKoreksi,
          c.jenis_transaksi_terdampak,
          c.id_transaksi_terdampak,
          c.id_barang,
          c.hpp_sebelum_micro,
          c.hpp_sesudah_micro,
          now
        );
      }
    }

    const ringkasanKoreksi = `${mode === 'batalkan' ? 'Pembatalan' : 'Koreksi'} ${asalLedger.nomor_transaksi}: ${alasanKoreksi}`;
    tx.prepare(`
      INSERT INTO transaksi_ledger (
        id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
        tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
        status_transaksi, created_at
      ) VALUES (?, ?, 'koreksi_transaksi', ?, ?, ?, 0, 0, ?, 'aktif', ?)
    `).run(idWarung, kNomor, idKoreksi, kSeq, now, ringkasanKoreksi, now);

    const pushQueue =
      affectedItemIds.size > 0
        ? evaluateStockTransitionAlerts(tx, idWarung, [...affectedItemIds])
        : [];

    return {
      responseBody: {
        message:
          mode === 'batalkan'
            ? `Transaksi ${asalLedger.nomor_transaksi} berhasil dibatalkan dan seluruh saldo dihitung ulang.`
            : `Transaksi ${asalLedger.nomor_transaksi} berhasil dikoreksi dan seluruh saldo/HPP dihitung ulang.`,
        id_koreksi: idKoreksi,
        id_transaksi_pengganti: idLedgerPengganti,
        saldo_kas_setelah: microToRupiahInt(sim.cashMicro),
        jumlah_hpp_terdampak: sim.hppChanges.length,
      },
      pushQueue,
    };
  }, db);

  dispatchPushQueue(db, result.pushQueue).catch(() => { });

  sendJson(res, 200, result.responseBody);
}
