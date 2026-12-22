import { nowIso } from '../utils/time.js';

/**
 * Mengambil hasil transaksi tersimpan jika Idempotency-Key yang sama pernah berhasil.
 * Mencegah transaksi ganda akibat klik tombol Simpan berulang atau retry jaringan.
 */
export function getIdempotentResponse(db, idWarung, key, endpoint) {
  if (!key || typeof key !== 'string') return null;
  const clean = key.trim().slice(0, 128);
  if (!clean) return null;
  const row = db
    .prepare(
      'SELECT endpoint, status_code, response_body FROM idempotency_keys WHERE id_warung = ? AND idempotency_key = ?'
    )
    .get(idWarung, clean);
  if (!row) return null;
  if (row.endpoint !== endpoint) return null;
  return {
    statusCode: Number(row.status_code),
    body: JSON.parse(row.response_body),
  };
}

export function saveIdempotentResponse(db, idWarung, key, endpoint, statusCode, bodyObj) {
  if (!key || typeof key !== 'string') return;
  const clean = key.trim().slice(0, 128);
  if (!clean) return;
  db.prepare(`
    INSERT OR IGNORE INTO idempotency_keys (id_warung, idempotency_key, endpoint, status_code, response_body, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(idWarung, clean, endpoint, statusCode, JSON.stringify(bodyObj), nowIso());
}
