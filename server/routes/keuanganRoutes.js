import { getDb, idNum, runInTransaction } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso, toWibDateKey, wibDayEndUtcIso, wibDayStartUtcIso } from '../utils/time.js';
import { HttpError, requireEnum, requireString } from '../utils/validate.js';
import { formatRupiah, microToRupiahInt, parseMoneyToMicro, toBig } from '../accounting/decimal.js';
import { allocateTransactionNumber, recalculateAndPersistWarung } from '../accounting/engine.js';
import { computePeriodReports } from '../accounting/reports.js';
import { getIdempotentResponse, saveIdempotentResponse } from '../services/idempotency.js';

const KEUANGAN_TYPES = [
  'pemasukan_lainnya',
  'pengeluaran_operasional',
  'pengambilan_pribadi',
  'tambahan_modal',
];

const KEUANGAN_PREFIX = {
  pemasukan_lainnya: 'PL',
  pengeluaran_operasional: 'OP',
  pengambilan_pribadi: 'PR',
  tambahan_modal: 'TM',
};

export function handleGetKeuangan(req, res, session) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const todayKey = toWibDateKey();
  const startIso = wibDayStartUtcIso(todayKey);
  const endIso = wibDayEndUtcIso(todayKey);

  const warung = db
    .prepare('SELECT saldo_kas_saat_ini_micro FROM warung WHERE id_warung = ?')
    .get(idWarung);
  const todayRep = computePeriodReports(db, idWarung, todayKey, todayKey);

  const todayRows = db
    .prepare(`
      SELECT * FROM keuangan
      WHERE id_warung = ? AND tanggal_transaksi >= ? AND tanggal_transaksi <= ?
      ORDER BY tanggal_transaksi DESC, urutan_kronologis DESC
    `)
    .all(idWarung, startIso, endIso)
    .map((r) => ({
      id_keuangan: idNum(r.id_keuangan),
      nomor_transaksi: r.nomor_transaksi,
      jenis_transaksi: r.jenis_transaksi,
      nominal: microToRupiahInt(r.nominal_micro),
      keterangan: r.keterangan,
      status_transaksi: r.status_transaksi,
      tanggal_transaksi: r.tanggal_transaksi,
    }));

  sendJson(res, 200, {
    tanggal_wib: todayKey,
    saldo_kas: microToRupiahInt(warung.saldo_kas_saat_ini_micro),
    kas_masuk_hari_ini: todayRep.arus_kas.total_kas_masuk,
    kas_keluar_hari_ini: todayRep.arus_kas.total_kas_keluar,
    transaksi_hari_ini: todayRows,
  });
}

export function handleCreateKeuangan(req, res, session, body) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const idempKey = req.headers['idempotency-key'] || body.idempotency_key || '';
  const endpoint = 'POST /api/keuangan';

  const cached = getIdempotentResponse(db, idWarung, idempKey, endpoint);
  if (cached) {
    return sendJson(res, cached.statusCode, { ...cached.body, idempotentReplay: true });
  }

  const jenis = requireEnum(body.jenis_transaksi, KEUANGAN_TYPES, 'Jenis transaksi keuangan');
  const nominalMicro = parseMoneyToMicro(body.nominal, 'Nominal transaksi');
  if (nominalMicro <= 0n) {
    throw new HttpError(400, 'Nominal transaksi harus lebih dari 0.', 'VALIDATION_ERROR');
  }
  const keterangan = requireString(body.keterangan, 'Keterangan transaksi', { min: 2, max: 300 });
  const isCashOut = jenis === 'pengeluaran_operasional' || jenis === 'pengambilan_pribadi';
  const now = nowIso();

  const responseBody = runInTransaction((tx) => {
    const warung = tx
      .prepare('SELECT saldo_kas_saat_ini_micro FROM warung WHERE id_warung = ?')
      .get(idWarung);
    const currentCash = toBig(warung.saldo_kas_saat_ini_micro);
    if (isCashOut && currentCash < nominalMicro) {
      throw new HttpError(
        400,
        `Saldo kas tidak mencukupi. Saldo tersedia ${formatRupiah(currentCash)}, dibutuhkan ${formatRupiah(nominalMicro)}.`,
        'INSUFFICIENT_CASH'
      );
    }

    const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, KEUANGAN_PREFIX[jenis]);
    const info = tx
      .prepare(`
        INSERT INTO keuangan (
          id_warung, nomor_transaksi, jenis_transaksi, nominal_micro,
          keterangan, tanggal_transaksi, status_transaksi, urutan_kronologis, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'aktif', ?, ?)
      `)
      .run(idWarung, nomorTransaksi, jenis, nominalMicro, keterangan, now, seq, now);
    const idKeuangan = idNum(info.lastInsertRowid);

    const kasMasuk = isCashOut ? 0n : nominalMicro;
    const kasKeluar = isCashOut ? nominalMicro : 0n;
    tx.prepare(`
      INSERT INTO transaksi_ledger (
        id_warung, nomor_transaksi, jenis_transaksi, id_ref, urutan_kronologis,
        tanggal_transaksi, kas_masuk_micro, kas_keluar_micro, ringkasan,
        status_transaksi, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?)
    `).run(idWarung, nomorTransaksi, jenis, idKeuangan, seq, now, kasMasuk, kasKeluar, keterangan, now);

    const sim = recalculateAndPersistWarung(tx, idWarung);

    const bodyOut = {
      message: 'Transaksi keuangan berhasil disimpan.',
      transaksi: {
        id_keuangan: idKeuangan,
        nomor_transaksi: nomorTransaksi,
        jenis_transaksi: jenis,
        nominal: microToRupiahInt(nominalMicro),
        keterangan,
        tanggal_transaksi: now,
        saldo_kas_setelah: microToRupiahInt(sim.cashMicro),
      },
    };
    saveIdempotentResponse(tx, idWarung, idempKey, endpoint, 201, bodyOut);
    return bodyOut;
  }, db);

  sendJson(res, 201, responseBody);
}
