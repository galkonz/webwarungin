import { getDb, idNum, runInTransaction } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import {
  HttpError,
  parseBoolFlag,
  requireEnum,
  requirePositiveIntId,
  requireString,
} from '../utils/validate.js';
import {
  microToExactString,
  microToNumber,
  microToRupiahInt,
  milliToNumber,
  mulQtyMoney,
  parseMoneyToMicro,
  parseQtyToMilli,
  toBig,
} from '../accounting/decimal.js';
import { computeStockStatus } from '../accounting/engine.js';

function itemHasHistory(db, idWarung, idBarang) {
  const c1 = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM detail_barang_masuk d
       JOIN barang_masuk bm ON bm.id_barang_masuk = d.id_barang_masuk
       WHERE bm.id_warung = ? AND d.id_barang = ?`
    )
    .get(idWarung, idBarang);
  if (idNum(c1.cnt) > 0) return true;
  const c2 = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM detail_barang_keluar d
       JOIN barang_keluar bk ON bk.id_barang_keluar = d.id_barang_keluar
       WHERE bk.id_warung = ? AND d.id_barang = ?`
    )
    .get(idWarung, idBarang);
  if (idNum(c2.cnt) > 0) return true;
  const c3 = db
    .prepare('SELECT COUNT(*) AS cnt FROM penyesuaian_stok WHERE id_warung = ? AND id_barang = ?')
    .get(idWarung, idBarang);
  return idNum(c3.cnt) > 0;
}

export function serializeBarangRow(row, hasHistory = false) {
  const stokMilli = toBig(row.stok_saat_ini_milli);
  const minMilli = toBig(row.stok_minimum_milli);
  const avgMicro = toBig(row.harga_modal_rata_rata_micro);
  const jualMicro = toBig(row.harga_jual_micro);
  const nilaiMicro = toBig(row.nilai_persediaan_micro);
  const potensiLabaMicro = jualMicro - avgMicro;

  return {
    id_barang: idNum(row.id_barang),
    nama_barang: row.nama_barang,
    satuan: row.satuan,
    stok_awal: milliToNumber(row.stok_awal_milli),
    harga_modal_awal: microToNumber(row.harga_modal_awal_micro, 2),
    tanggal_efektif_persediaan_awal: row.tanggal_efektif_persediaan_awal,
    status_estimasi_harga_modal: row.status_estimasi_harga_modal,
    stok_saat_ini: milliToNumber(stokMilli),
    stok_minimum: milliToNumber(minMilli),
    harga_modal_rata_rata: microToNumber(avgMicro, 2),
    harga_modal_rata_rata_exact: microToExactString(avgMicro),
    harga_modal_rata_rata_micro: avgMicro.toString(),
    harga_jual: microToRupiahInt(jualMicro),
    harga_jual_exact: microToExactString(jualMicro),
    nilai_persediaan: microToRupiahInt(nilaiMicro),
    potensi_laba_per_satuan: microToNumber(potensiLabaMicro, 2),
    status_stok: computeStockStatus(stokMilli, minMilli),
    status_barang: row.status_barang,
    has_history: hasHistory,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function handleListBarang(req, res, session, query) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const q = (query.get('q') || '').trim().toLowerCase();
  const statusFilter = query.get('status') || 'all';

  let sql = 'SELECT * FROM barang WHERE id_warung = ?';
  const params = [idWarung];

  if (statusFilter === 'aktif' || statusFilter === 'nonaktif') {
    sql += ' AND status_barang = ?';
    params.push(statusFilter);
  }
  if (q) {
    sql += ' AND lower(nama_barang) LIKE ?';
    params.push(`%${q}%`);
  }
  sql += ' ORDER BY status_barang ASC, lower(nama_barang) ASC';

  const rows = db.prepare(sql).all(...params);
  const items = rows.map((r) =>
    serializeBarangRow(r, itemHasHistory(db, idWarung, idNum(r.id_barang)))
  );
  sendJson(res, 200, { items });
}

export function handleCreateBarang(req, res, session, body) {
  const db = getDb();
  const idWarung = session.warung.id_warung;

  const namaBarang = requireString(body.nama_barang, 'Nama barang', { min: 1, max: 120 });
  const satuan = requireString(body.satuan, 'Satuan barang', { min: 1, max: 30 });
  const stokAwalMilli = parseQtyToMilli(body.stok_awal ?? 0, 'Jumlah persediaan awal');
  const hargaModalAwalMicro = parseMoneyToMicro(
    body.harga_modal_awal ?? 0,
    'Harga modal awal per satuan'
  );
  const hargaJualMicro = parseMoneyToMicro(body.harga_jual, 'Harga jual per satuan');
  const stokMinMilli = parseQtyToMilli(
    body.stok_minimum !== undefined && body.stok_minimum !== '' ? body.stok_minimum : 5,
    'Batas minimum stok'
  );

  if (stokAwalMilli < 0n) {
    throw new HttpError(400, 'Jumlah persediaan awal tidak boleh negatif.', 'VALIDATION_ERROR');
  }
  if (hargaModalAwalMicro < 0n) {
    throw new HttpError(400, 'Harga modal awal tidak boleh negatif.', 'VALIDATION_ERROR');
  }
  if (hargaJualMicro < 0n) {
    throw new HttpError(400, 'Harga jual tidak boleh negatif.', 'VALIDATION_ERROR');
  }
  if (stokMinMilli < 0n) {
    throw new HttpError(400, 'Batas minimum stok tidak boleh negatif.', 'VALIDATION_ERROR');
  }
  if (stokAwalMilli > 0n && hargaModalAwalMicro <= 0n) {
    throw new HttpError(
      400,
      'Harga modal awal wajib lebih dari 0 jika persediaan awal lebih dari 0.',
      'VALIDATION_ERROR'
    );
  }

  // Peringatan jika harga jual di bawah harga modal awal
  const confirmBelowCost = parseBoolFlag(body.confirm_below_cost, false);
  if (hargaModalAwalMicro > 0n && hargaJualMicro < hargaModalAwalMicro && !confirmBelowCost) {
    return sendJson(res, 409, {
      code: 'BELOW_COST_WARNING',
      message:
        'Harga jual berada di bawah harga modal awal. Anda berpotensi mengalami kerugian pada setiap penjualan barang ini. Tetap lanjutkan?',
      requiresConfirmation: true,
    });
  }

  const dup = db
    .prepare('SELECT id_barang, status_barang FROM barang WHERE id_warung = ? AND lower(trim(nama_barang)) = lower(trim(?))')
    .get(idWarung, namaBarang);
  if (dup) {
    throw new HttpError(
      409,
      dup.status_barang === 'nonaktif'
        ? `Barang "${namaBarang}" sudah pernah ada dalam status nonaktif. Aktifkan kembali dari daftar barang.`
        : `Barang "${namaBarang}" sudah ada di daftar barang.`,
      'DUPLICATE_ITEM'
    );
  }

  const estimasi = body.status_estimasi_harga_modal === 'perkiraan' ? 'perkiraan' : 'pasti';
  const nilaiAwalMicro = mulQtyMoney(stokAwalMilli, hargaModalAwalMicro);
  const avgMicro = stokAwalMilli > 0n ? hargaModalAwalMicro : 0n;
  const now = nowIso();
  // Persediaan awal efektif sejak tanggal mulai warung agar konsisten pada laporan periode awal.
  const warungRow = db.prepare('SELECT tanggal_mulai FROM warung WHERE id_warung = ?').get(idWarung);
  const tanggalEfektif = stokAwalMilli > 0n ? warungRow.tanggal_mulai : now;

  const created = runInTransaction((tx) => {
    const info = tx
      .prepare(`
        INSERT INTO barang (
          id_warung, nama_barang, satuan, stok_awal_milli, harga_modal_awal_micro,
          nilai_awal_micro, tanggal_efektif_persediaan_awal, status_estimasi_harga_modal,
          stok_saat_ini_milli, nilai_persediaan_micro, harga_modal_rata_rata_micro,
          harga_jual_micro, stok_minimum_milli, status_barang, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?, ?)
      `)
      .run(
        idWarung,
        namaBarang,
        satuan,
        stokAwalMilli,
        hargaModalAwalMicro,
        nilaiAwalMicro,
        tanggalEfektif,
        estimasi,
        stokAwalMilli,
        nilaiAwalMicro,
        avgMicro,
        hargaJualMicro,
        stokMinMilli,
        now,
        now
      );
    const idBarang = idNum(info.lastInsertRowid);
    const initialState = computeStockStatus(stokAwalMilli, stokMinMilli);
    tx.prepare(`
      INSERT INTO inventory_state_alerts (id_barang, id_warung, last_state, updated_at)
      VALUES (?, ?, ?, ?)
    `).run(idBarang, idWarung, initialState, now);

    return tx.prepare('SELECT * FROM barang WHERE id_barang = ?').get(idBarang);
  }, db);

  sendJson(res, 201, {
    message: 'Barang berhasil ditambahkan.',
    item: serializeBarangRow(created, false),
  });
}

export function handleUpdateBarang(req, res, session, idParam, body) {
  const idBarang = requirePositiveIntId(idParam, 'ID Barang');
  const db = getDb();
  const idWarung = session.warung.id_warung;

  const existing = db
    .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
    .get(idBarang, idWarung);
  if (!existing) {
    throw new HttpError(404, 'Barang tidak ditemukan.', 'NOT_FOUND');
  }

  // Tolak jika pengguna mencoba memodifikasi stok secara langsung lewat endpoint Data Barang
  if (body.stok_saat_ini !== undefined || body.stok_awal !== undefined) {
    throw new HttpError(
      400,
      'Stok tidak boleh diubah langsung dari menu Data Barang. Gunakan Barang Masuk, Barang Keluar, atau Penyesuaian Stok.',
      'DIRECT_STOCK_EDIT_FORBIDDEN'
    );
  }

  const namaBarang =
    body.nama_barang !== undefined
      ? requireString(body.nama_barang, 'Nama barang', { min: 1, max: 120 })
      : existing.nama_barang;
  const satuan =
    body.satuan !== undefined
      ? requireString(body.satuan, 'Satuan barang', { min: 1, max: 30 })
      : existing.satuan;
  const hargaJualMicro =
    body.harga_jual !== undefined
      ? parseMoneyToMicro(body.harga_jual, 'Harga jual')
      : toBig(existing.harga_jual_micro);
  const stokMinMilli =
    body.stok_minimum !== undefined
      ? parseQtyToMilli(body.stok_minimum, 'Batas minimum stok')
      : toBig(existing.stok_minimum_milli);

  if (hargaJualMicro < 0n || stokMinMilli < 0n) {
    throw new HttpError(400, 'Harga jual dan batas minimum tidak boleh negatif.', 'VALIDATION_ERROR');
  }

  const avgMicro = toBig(existing.harga_modal_rata_rata_micro);
  const confirmBelowCost = parseBoolFlag(body.confirm_below_cost, false);
  if (
    body.harga_jual !== undefined &&
    avgMicro > 0n &&
    hargaJualMicro < avgMicro &&
    !confirmBelowCost
  ) {
    return sendJson(res, 409, {
      code: 'BELOW_COST_WARNING',
      message:
        'Harga jual berada di bawah harga modal rata-rata saat ini. Tetap simpan perubahan harga jual?',
      requiresConfirmation: true,
    });
  }

  const dup = db
    .prepare(
      'SELECT id_barang FROM barang WHERE id_warung = ? AND lower(trim(nama_barang)) = lower(trim(?)) AND id_barang != ?'
    )
    .get(idWarung, namaBarang, idBarang);
  if (dup) {
    throw new HttpError(409, `Nama barang "${namaBarang}" sudah digunakan barang lain.`, 'DUPLICATE_ITEM');
  }

  const hasHist = itemHasHistory(db, idWarung, idBarang);
  const now = nowIso();
  const updated = runInTransaction((tx) => {
    tx.prepare(`
      UPDATE barang
      SET nama_barang = ?, satuan = ?, harga_jual_micro = ?, stok_minimum_milli = ?, updated_at = ?
      WHERE id_barang = ? AND id_warung = ?
    `).run(namaBarang, satuan, hargaJualMicro, stokMinMilli, now, idBarang, idWarung);

    // Sinkronkan state alert jika batas minimum berubah tanpa mengirim spam ulang jika status sama
    const currentState = computeStockStatus(existing.stok_saat_ini_milli, stokMinMilli);
    tx.prepare(`
      INSERT INTO inventory_state_alerts (id_barang, id_warung, last_state, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id_barang) DO UPDATE SET last_state = excluded.last_state, updated_at = excluded.updated_at
    `).run(idBarang, idWarung, currentState, now);

    return tx.prepare('SELECT * FROM barang WHERE id_barang = ?').get(idBarang);
  }, db);

  sendJson(res, 200, {
    message:
      hasHist && satuan !== existing.satuan
        ? 'Perubahan barang disimpan. Riwayat transaksi sebelumnya tetap utuh.'
        : 'Data barang berhasil diperbarui.',
    item: serializeBarangRow(updated, hasHist),
  });
}

export function handleToggleBarangStatus(req, res, session, idParam, body) {
  const idBarang = requirePositiveIntId(idParam, 'ID Barang');
  const statusBarang = requireEnum(body.status_barang, ['aktif', 'nonaktif'], 'Status barang');
  const db = getDb();
  const idWarung = session.warung.id_warung;

  const existing = db
    .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
    .get(idBarang, idWarung);
  if (!existing) {
    throw new HttpError(404, 'Barang tidak ditemukan.', 'NOT_FOUND');
  }

  db.prepare('UPDATE barang SET status_barang = ?, updated_at = ? WHERE id_barang = ? AND id_warung = ?').run(
    statusBarang,
    nowIso(),
    idBarang,
    idWarung
  );

  const updated = db.prepare('SELECT * FROM barang WHERE id_barang = ?').get(idBarang);
  sendJson(res, 200, {
    message:
      statusBarang === 'nonaktif'
        ? 'Barang dinonaktifkan. Riwayat transaksi tetap terjaga.'
        : 'Barang diaktifkan kembali.',
    item: serializeBarangRow(updated, itemHasHistory(db, idWarung, idBarang)),
  });
}

export function handleDeleteBarang(req, res, session, idParam) {
  const idBarang = requirePositiveIntId(idParam, 'ID Barang');
  const db = getDb();
  const idWarung = session.warung.id_warung;

  const existing = db
    .prepare('SELECT * FROM barang WHERE id_barang = ? AND id_warung = ?')
    .get(idBarang, idWarung);
  if (!existing) {
    throw new HttpError(404, 'Barang tidak ditemukan.', 'NOT_FOUND');
  }

  if (itemHasHistory(db, idWarung, idBarang)) {
    throw new HttpError(
      409,
      'Barang yang memiliki riwayat transaksi tidak boleh dihapus secara permanen. Gunakan tombol Nonaktifkan.',
      'HAS_HISTORY'
    );
  }

  runInTransaction((tx) => {
    tx.prepare('DELETE FROM inventory_state_alerts WHERE id_barang = ? AND id_warung = ?').run(
      idBarang,
      idWarung
    );
    tx.prepare('DELETE FROM notifikasi WHERE id_barang = ? AND id_warung = ?').run(
      idBarang,
      idWarung
    );
    tx.prepare('DELETE FROM barang WHERE id_barang = ? AND id_warung = ?').run(idBarang, idWarung);
  }, db);

  sendJson(res, 200, { message: 'Barang yang belum memiliki riwayat berhasil dihapus.' });
}
