import { getDb, idNum } from '../db.js';
import { getOrInitVapidKeys } from '../services/webPush.js';
import { sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import { HttpError, requirePositiveIntId, requireString } from '../utils/validate.js';

export function handleListNotifikasi(req, res, session) {
  const db = getDb();
  const idWarung = session.warung.id_warung;
  const rows = db
    .prepare(`
      SELECT n.*, b.nama_barang
      FROM notifikasi n
      LEFT JOIN barang b ON b.id_barang = n.id_barang
      WHERE n.id_warung = ?
      ORDER BY n.status_baca ASC, n.created_at DESC
      LIMIT 100
    `)
    .all(idWarung)
    .map((r) => ({
      id_notifikasi: idNum(r.id_notifikasi),
      id_barang: r.id_barang ? idNum(r.id_barang) : null,
      nama_barang: r.nama_barang || null,
      jenis_notifikasi: r.jenis_notifikasi,
      judul: r.judul,
      pesan: r.pesan,
      status_baca: Boolean(r.status_baca),
      created_at: r.created_at,
      read_at: r.read_at,
    }));

  const unread = rows.filter((r) => !r.status_baca).length;
  sendJson(res, 200, { unread_count: unread, items: rows });
}

export function handleReadNotifikasi(req, res, session, idParam) {
  const idNotif = requirePositiveIntId(idParam, 'ID Notifikasi');
  const db = getDb();
  const info = db
    .prepare(
      'UPDATE notifikasi SET status_baca = 1, read_at = COALESCE(read_at, ?) WHERE id_notifikasi = ? AND id_warung = ?'
    )
    .run(nowIso(), idNotif, session.warung.id_warung);
  if (Number(info.changes) === 0) {
    throw new HttpError(404, 'Notifikasi tidak ditemukan.', 'NOT_FOUND');
  }
  sendJson(res, 200, { message: 'Notifikasi ditandai sudah dibaca.' });
}

export function handleReadAllNotifikasi(req, res, session) {
  getDb()
    .prepare(
      'UPDATE notifikasi SET status_baca = 1, read_at = COALESCE(read_at, ?) WHERE id_warung = ? AND status_baca = 0'
    )
    .run(nowIso(), session.warung.id_warung);
  sendJson(res, 200, { message: 'Semua notifikasi ditandai sudah dibaca.' });
}

export function handleGetVapidPublicKey(req, res) {
  const keys = getOrInitVapidKeys(getDb());
  sendJson(res, 200, { publicKey: keys.publicKey });
}

export function handlePushSubscribe(req, res, session, body) {
  const endpoint = requireString(body.endpoint, 'Endpoint push', { min: 10, max: 1000 });
  const keys = body.keys || {};
  const p256dh = requireString(keys.p256dh, 'Kunci p256dh', { min: 10, max: 300 });
  const auth = requireString(keys.auth, 'Kunci auth', { min: 10, max: 120 });

  let parsedUrl;
  try {
    parsedUrl = new URL(endpoint);
  } catch {
    throw new HttpError(400, 'Endpoint push tidak valid.', 'VALIDATION_ERROR');
  }
  if (parsedUrl.protocol !== 'https:') {
    throw new HttpError(400, 'Endpoint Web Push harus menggunakan HTTPS.', 'VALIDATION_ERROR');
  }

  const now = nowIso();
  getDb()
    .prepare(`
      INSERT INTO push_subscriptions (id_user, endpoint, p256dh, auth, status_aktif, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        id_user = excluded.id_user,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        status_aktif = 1,
        updated_at = excluded.updated_at
    `)
    .run(session.id_user, endpoint, p256dh, auth, now, now);

  sendJson(res, 201, { message: 'Notifikasi perangkat berhasil diaktifkan.' });
}

export function handlePushUnsubscribe(req, res, session, body) {
  const endpoint = requireString(body.endpoint, 'Endpoint push', { min: 10, max: 1000 });
  getDb()
    .prepare(
      'UPDATE push_subscriptions SET status_aktif = 0, updated_at = ? WHERE endpoint = ? AND id_user = ?'
    )
    .run(nowIso(), endpoint, session.id_user);
  sendJson(res, 200, { message: 'Langganan notifikasi perangkat dinonaktifkan.' });
}
