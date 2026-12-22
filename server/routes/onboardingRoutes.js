import { getDb, idNum, runInTransaction } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import {
  HttpError,
  optionalString,
  parseBoolFlag,
  requireEnum,
  requireString,
} from '../utils/validate.js';
import {
  microToRupiahInt,
  mulQtyMoney,
  parseMoneyToMicro,
  parseQtyToMilli,
} from '../accounting/decimal.js';
import { computeStockStatus } from '../accounting/engine.js';

export function handleOnboarding(req, res, session, body) {
  if (session.warung && session.warung.status_onboarding === 'selesai') {
    throw new HttpError(409, 'Onboarding warung sudah selesai dilakukan.', 'ALREADY_ONBOARDED');
  }

  const namaWarung = requireString(body.nama_warung, 'Nama warung', { min: 2, max: 120 });
  const alamat = optionalString(body.alamat, 'Alamat warung', { max: 300 });
  const noTelepon = optionalString(body.no_telepon, 'Nomor telepon', { max: 30 });
  const jenisAwal = requireEnum(
    body.jenis_awal_usaha,
    ['baru', 'sudah_berjalan'],
    'Jenis awal usaha'
  );

  const saldoAwalMicro = parseMoneyToMicro(body.saldo_awal ?? 0, 'Saldo kas awal');
  if (saldoAwalMicro < 0n) {
    throw new HttpError(400, 'Saldo kas awal tidak boleh negatif.', 'VALIDATION_ERROR');
  }

  const belumLengkap =
    jenisAwal === 'sudah_berjalan' ? parseBoolFlag(body.persediaan_belum_lengkap, false) : false;
  const statusKelengkapan = belumLengkap ? 'belum_lengkap' : 'lengkap';

  const persediaanAwalInput = Array.isArray(body.persediaan_awal) ? body.persediaan_awal : [];
  if (jenisAwal === 'baru' && persediaanAwalInput.length > 0) {
    throw new HttpError(
      400,
      'Warung baru memulai persediaan dari nol. Gunakan menu Barang Masuk untuk pembelian pertama.',
      'VALIDATION_ERROR'
    );
  }

  const seenNames = new Set();
  const parsedItems = persediaanAwalInput.map((raw, idx) => {
    const namaBarang = requireString(raw.nama_barang, `Nama barang #${idx + 1}`, {
      min: 1,
      max: 120,
    });
    const norm = namaBarang.toLowerCase();
    if (seenNames.has(norm)) {
      throw new HttpError(400, `Nama barang duplikat pada daftar awal: ${namaBarang}.`, 'DUPLICATE_ITEM');
    }
    seenNames.add(norm);

    const satuan = requireString(raw.satuan, `Satuan barang ${namaBarang}`, { min: 1, max: 30 });
    const stokAwalMilli = parseQtyToMilli(raw.stok_awal ?? 0, `Stok awal ${namaBarang}`);
    if (stokAwalMilli < 0n) {
      throw new HttpError(400, `Stok awal ${namaBarang} tidak boleh negatif.`, 'VALIDATION_ERROR');
    }
    const hargaModalMicro = parseMoneyToMicro(
      raw.harga_modal_awal ?? 0,
      `Harga modal awal ${namaBarang}`
    );
    const hargaJualMicro = parseMoneyToMicro(raw.harga_jual ?? 0, `Harga jual ${namaBarang}`);
    if (hargaModalMicro < 0n || hargaJualMicro < 0n) {
      throw new HttpError(400, `Harga barang ${namaBarang} tidak boleh negatif.`, 'VALIDATION_ERROR');
    }
    const stokMinMilli = parseQtyToMilli(
      raw.stok_minimum !== undefined && raw.stok_minimum !== '' ? raw.stok_minimum : 5,
      `Batas minimum ${namaBarang}`
    );
    if (stokMinMilli < 0n) {
      throw new HttpError(400, `Batas minimum ${namaBarang} tidak boleh negatif.`, 'VALIDATION_ERROR');
    }
    const estimasi =
      raw.status_estimasi_harga_modal === 'perkiraan' ? 'perkiraan' : 'pasti';

    const nilaiAwalMicro = mulQtyMoney(stokAwalMilli, hargaModalMicro);
    return {
      namaBarang,
      satuan,
      stokAwalMilli,
      hargaModalMicro,
      nilaiAwalMicro,
      hargaJualMicro,
      stokMinMilli,
      estimasi,
    };
  });

  const now = nowIso();
  const db = getDb();

  const result = runInTransaction((tx) => {
    const wInfo = tx
      .prepare(`
        INSERT INTO warung (
          id_user, nama_warung, alamat, no_telepon, jenis_awal_usaha,
          saldo_awal_micro, saldo_kas_saat_ini_micro, tanggal_mulai,
          status_onboarding, status_kelengkapan_persediaan_awal, next_sequence,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'selesai', ?, 1, ?, ?)
      `)
      .run(
        session.id_user,
        namaWarung,
        alamat,
        noTelepon,
        jenisAwal,
        saldoAwalMicro,
        saldoAwalMicro,
        now,
        statusKelengkapan,
        now,
        now
      );
    const idWarung = idNum(wInfo.lastInsertRowid);

    tx.prepare(`
      INSERT INTO pengaturan (
        id_warung, notifikasi_aplikasi, notifikasi_perangkat,
        notifikasi_stok_menipis, notifikasi_stok_habis, updated_at
      ) VALUES (?, 1, 1, 1, 1, ?)
    `).run(idWarung, now);

    const insBarang = tx.prepare(`
      INSERT INTO barang (
        id_warung, nama_barang, satuan, stok_awal_milli, harga_modal_awal_micro,
        nilai_awal_micro, tanggal_efektif_persediaan_awal, status_estimasi_harga_modal,
        stok_saat_ini_milli, nilai_persediaan_micro, harga_modal_rata_rata_micro,
        harga_jual_micro, stok_minimum_milli, status_barang, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?, ?)
    `);
    const insAlert = tx.prepare(`
      INSERT INTO inventory_state_alerts (id_barang, id_warung, last_state, updated_at)
      VALUES (?, ?, ?, ?)
    `);

    for (const it of parsedItems) {
      const avgMicro = it.stokAwalMilli > 0n ? it.hargaModalMicro : 0n;
      const bInfo = insBarang.run(
        idWarung,
        it.namaBarang,
        it.satuan,
        it.stokAwalMilli,
        it.hargaModalMicro,
        it.nilaiAwalMicro,
        now,
        it.estimasi,
        it.stokAwalMilli,
        it.nilaiAwalMicro,
        avgMicro,
        it.hargaJualMicro,
        it.stokMinMilli,
        now,
        now
      );
      const idBarang = idNum(bInfo.lastInsertRowid);
      const state = computeStockStatus(it.stokAwalMilli, it.stokMinMilli);
      insAlert.run(idBarang, idWarung, state, now);
    }

    return {
      id_warung: idWarung,
      nama_warung: namaWarung,
      alamat,
      no_telepon: noTelepon,
      jenis_awal_usaha: jenisAwal,
      saldo_awal: microToRupiahInt(saldoAwalMicro),
      saldo_kas_saat_ini: microToRupiahInt(saldoAwalMicro),
      tanggal_mulai: now,
      status_onboarding: 'selesai',
      status_kelengkapan_persediaan_awal: statusKelengkapan,
    };
  }, db);

  sendJson(res, 201, {
    message: 'Profil warung berhasil disimpan.',
    warung: result,
  });
}
