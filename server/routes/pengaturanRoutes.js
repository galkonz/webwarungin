import { config } from '../config.js';
import { getDb } from '../db.js';
import { sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import {
  optionalString,
  parseBoolFlag,
  requireEnum,
  requireString,
} from '../utils/validate.js';

export function handleGetPengaturan(req, res, session) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const s = db.prepare('SELECT * FROM pengaturan WHERE id_warung = ?').get(idWarung);
  const w = db.prepare('SELECT * FROM warung WHERE id_warung = ?').get(idWarung);
  const pushCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE id_user = ? AND status_aktif = 1')
    .get(session.id_user);

  sendJson(res, 200, {
    profil: {
      nama_warung: w.nama_warung,
      alamat: w.alamat || '',
      no_telepon: w.no_telepon || '',
      jenis_awal_usaha: w.jenis_awal_usaha,
      status_kelengkapan_persediaan_awal: w.status_kelengkapan_persediaan_awal,
    },
    akun: {
      nama: session.user.nama,
      email: session.user.email,
      created_at: session.user.created_at,
    },
    notifikasi: {
      notifikasi_aplikasi: s ? Boolean(s.notifikasi_aplikasi) : true,
      notifikasi_perangkat: s ? Boolean(s.notifikasi_perangkat) : true,
      notifikasi_stok_menipis: s ? Boolean(s.notifikasi_stok_menipis) : true,
      notifikasi_stok_habis: s ? Boolean(s.notifikasi_stok_habis) : true,
      perangkat_terdaftar: Number(pushCount?.cnt || 0),
    },
    tentang: {
      nama_aplikasi: config.appName,
      versi: config.appVersion,
      deskripsi: config.appSubtitle,
      zona_waktu: config.timeZone,
      mata_uang: config.currency,
    },
  });
}

export function handleUpdateProfil(req, res, session, body) {
  const namaWarung = requireString(body.nama_warung, 'Nama warung', { min: 2, max: 120 });
  const alamat = optionalString(body.alamat, 'Alamat warung', { max: 300 });
  const noTelepon = optionalString(body.no_telepon, 'Nomor telepon', { max: 30 });
  const statusKelengkapan =
    body.status_kelengkapan_persediaan_awal !== undefined
      ? requireEnum(
          body.status_kelengkapan_persediaan_awal,
          ['lengkap', 'belum_lengkap'],
          'Status kelengkapan persediaan awal'
        )
      : session.warung.status_kelengkapan_persediaan_awal;

  getDb()
    .prepare(`
      UPDATE warung
      SET nama_warung = ?, alamat = ?, no_telepon = ?, status_kelengkapan_persediaan_awal = ?, updated_at = ?
      WHERE id_warung = ?
    `)
    .run(namaWarung, alamat, noTelepon, statusKelengkapan, nowIso(), session.warung.id_warung);

  sendJson(res, 200, {
    message: 'Profil warung berhasil diperbarui.',
    profil: {
      nama_warung: namaWarung,
      alamat,
      no_telepon: noTelepon,
      status_kelengkapan_persediaan_awal: statusKelengkapan,
    },
  });
}

export function handleUpdateNotifikasiSettings(req, res, session, body) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const cur = db.prepare('SELECT * FROM pengaturan WHERE id_warung = ?').get(idWarung);

  const notifApp = parseBoolFlag(body.notifikasi_aplikasi, cur ? Boolean(cur.notifikasi_aplikasi) : true);
  const notifDev = parseBoolFlag(body.notifikasi_perangkat, cur ? Boolean(cur.notifikasi_perangkat) : true);
  const notifLow = parseBoolFlag(body.notifikasi_stok_menipis, cur ? Boolean(cur.notifikasi_stok_menipis) : true);
  const notifEmpty = parseBoolFlag(body.notifikasi_stok_habis, cur ? Boolean(cur.notifikasi_stok_habis) : true);

  db.prepare(`
    INSERT INTO pengaturan (
      id_warung, notifikasi_aplikasi, notifikasi_perangkat,
      notifikasi_stok_menipis, notifikasi_stok_habis, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id_warung) DO UPDATE SET
      notifikasi_aplikasi = excluded.notifikasi_aplikasi,
      notifikasi_perangkat = excluded.notifikasi_perangkat,
      notifikasi_stok_menipis = excluded.notifikasi_stok_menipis,
      notifikasi_stok_habis = excluded.notifikasi_stok_habis,
      updated_at = excluded.updated_at
  `).run(idWarung, notifApp ? 1 : 0, notifDev ? 1 : 0, notifLow ? 1 : 0, notifEmpty ? 1 : 0, nowIso());

  sendJson(res, 200, {
    message: 'Pengaturan notifikasi berhasil disimpan.',
    notifikasi: {
      notifikasi_aplikasi: notifApp,
      notifikasi_perangkat: notifDev,
      notifikasi_stok_menipis: notifLow,
      notifikasi_stok_habis: notifEmpty,
    },
  });
}
