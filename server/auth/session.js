import { config } from '../config.js';
import { getDb, idNum } from '../db.js';
import { nowIso } from '../utils/time.js';
import { generateRandomToken, sha256Hex } from './crypto.js';

export function buildSessionCookie(token, { rememberMe = false, secure = config.cookieSecure, clear = false } = {}) {
  const sameSite = config.cookieSameSite || 'Lax';
  const parts = [
    `${config.sessionCookieName}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
  ];
  if (secure || sameSite === 'None') parts.push('Secure');
  if (clear) {
    parts.push('Max-Age=0');
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  } else if (rememberMe) {
    const maxAge = Math.floor(config.rememberSessionTtlMs / 1000);
    parts.push(`Max-Age=${maxAge}`);
  }
  return parts.join('; ');
}

export function createSession(idUser, { rememberMe = false } = {}, db = getDb()) {
  const token = generateRandomToken(32);
  const tokenHash = sha256Hex(token);
  const csrfToken = generateRandomToken(24);
  const now = new Date();
  const ttl = rememberMe ? config.rememberSessionTtlMs : config.sessionTtlMs;
  const expiresAt = new Date(now.getTime() + ttl).toISOString();

  db.prepare(`
    INSERT INTO sessions (id_user, token_hash, csrf_token, remember_me, expires_at, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(idUser, tokenHash, csrfToken, rememberMe ? 1 : 0, expiresAt, now.toISOString(), now.toISOString());

  // Bersihkan sesi kedaluwarsa secara berkala
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now.toISOString());

  return { token, csrfToken, expiresAt, rememberMe };
}

export function findSessionByToken(token, db = getDb()) {
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const now = nowIso();
  const row = db.prepare(`
    SELECT
      s.id_session, s.id_user, s.csrf_token, s.remember_me, s.expires_at,
      u.nama, u.email, u.created_at AS user_created_at,
      w.id_warung, w.nama_warung, w.alamat, w.no_telepon,
      w.jenis_awal_usaha, w.saldo_awal_micro, w.saldo_kas_saat_ini_micro,
      w.tanggal_mulai, w.status_onboarding, w.status_kelengkapan_persediaan_awal
    FROM sessions s
    JOIN users u ON u.id_user = s.id_user
    LEFT JOIN warung w ON w.id_user = u.id_user
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(tokenHash, now);

  if (!row) return null;

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_session = ?').run(now, row.id_session);

  return {
    id_session: idNum(row.id_session),
    id_user: idNum(row.id_user),
    csrf_token: row.csrf_token,
    remember_me: Boolean(row.remember_me),
    expires_at: row.expires_at,
    user: {
      id_user: idNum(row.id_user),
      nama: row.nama,
      email: row.email,
      created_at: row.user_created_at,
    },
    warung: row.id_warung
      ? {
          id_warung: idNum(row.id_warung),
          nama_warung: row.nama_warung,
          alamat: row.alamat || '',
          no_telepon: row.no_telepon || '',
          jenis_awal_usaha: row.jenis_awal_usaha,
          saldo_awal_micro: row.saldo_awal_micro,
          saldo_kas_saat_ini_micro: row.saldo_kas_saat_ini_micro,
          tanggal_mulai: row.tanggal_mulai,
          status_onboarding: row.status_onboarding,
          status_kelengkapan_persediaan_awal: row.status_kelengkapan_persediaan_awal,
        }
      : null,
  };
}

export function deleteSessionByToken(token, db = getDb()) {
  if (!token) return;
  const tokenHash = sha256Hex(token);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteOtherUserSessions(idUser, currentSessionId, db = getDb()) {
  db.prepare('DELETE FROM sessions WHERE id_user = ? AND id_session != ?').run(idUser, currentSessionId);
}
