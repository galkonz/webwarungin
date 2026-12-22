import { getDb, idNum, runInTransaction } from '../db.js';
import { hashPassword, verifyPassword } from '../auth/crypto.js';
import {
  buildSessionCookie,
  createSession,
  deleteOtherUserSessions,
  deleteSessionByToken,
} from '../auth/session.js';
import {
  checkRateLimit,
  clearRateLimit,
  recordRateLimitHit,
} from '../auth/rateLimit.js';
import { getClientIp, isRequestSecure, sendJson } from '../utils/http.js';
import { nowIso } from '../utils/time.js';
import {
  HttpError,
  parseBoolFlag,
  requireEmail,
  requirePassword,
  requireString,
} from '../utils/validate.js';
import { microToRupiahInt } from '../accounting/decimal.js';

function serializeAuthPayload(session, db) {
  let settings = null;
  let warungOut = null;
  if (session.warung) {
    warungOut = {
      id_warung: session.warung.id_warung,
      nama_warung: session.warung.nama_warung,
      alamat: session.warung.alamat,
      no_telepon: session.warung.no_telepon,
      jenis_awal_usaha: session.warung.jenis_awal_usaha,
      saldo_awal: microToRupiahInt(session.warung.saldo_awal_micro),
      saldo_kas_saat_ini: microToRupiahInt(session.warung.saldo_kas_saat_ini_micro),
      tanggal_mulai: session.warung.tanggal_mulai,
      status_onboarding: session.warung.status_onboarding,
      status_kelengkapan_persediaan_awal: session.warung.status_kelengkapan_persediaan_awal,
    };
    const s = db
      .prepare('SELECT * FROM pengaturan WHERE id_warung = ?')
      .get(session.warung.id_warung);
    if (s) {
      settings = {
        notifikasi_aplikasi: Boolean(s.notifikasi_aplikasi),
        notifikasi_perangkat: Boolean(s.notifikasi_perangkat),
        notifikasi_stok_menipis: Boolean(s.notifikasi_stok_menipis),
        notifikasi_stok_habis: Boolean(s.notifikasi_stok_habis),
      };
    }
  }
  return {
    user: session.user,
    warung: warungOut,
    settings,
    csrfToken: session.csrf_token,
  };
}

export async function handleRegister(req, res, body) {
  const ip = getClientIp(req);
  const rlKey = `register:${ip}`;
  const rl = checkRateLimit(rlKey, { max: 15, windowMs: 15 * 60 * 1000 });
  if (!rl.allowed) {
    throw new HttpError(
      429,
      `Terlalu banyak percobaan registrasi. Silakan coba lagi dalam ${rl.retryAfterSec} detik.`,
      'RATE_LIMITED'
    );
  }

  const nama = requireString(body.nama, 'Nama lengkap', { min: 2, max: 120 });
  const email = requireEmail(body.email);
  const password = requirePassword(body.password, 'Password');
  const konfirmasi = body.konfirmasi_password;
  if (password !== konfirmasi) {
    throw new HttpError(400, 'Konfirmasi password tidak cocok.', 'VALIDATION_ERROR');
  }

  const db = getDb();
  const existing = db.prepare('SELECT id_user FROM users WHERE lower(email) = ?').get(email);
  if (existing) {
    recordRateLimitHit(rlKey);
    throw new HttpError(409, 'Email sudah terdaftar. Silakan gunakan email lain atau login.', 'EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(password);
  const now = nowIso();
  const rememberMe = parseBoolFlag(body.remember_me, true);

  let created;
  try {
    created = runInTransaction((tx) => {
      const info = tx
        .prepare('INSERT INTO users (nama, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(nama, email, passwordHash, now, now);
      const idUser = idNum(info.lastInsertRowid);
      const sess = createSession(idUser, { rememberMe }, tx);
      return { idUser, sess };
    }, db);
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE')) {
      throw new HttpError(409, 'Email sudah terdaftar.', 'EMAIL_EXISTS');
    }
    throw err;
  }

  const cookie = buildSessionCookie(created.sess.token, {
    rememberMe,
    secure: isRequestSecure(req),
  });
  sendJson(
    res,
    201,
    {
      message: 'Registrasi berhasil. Silakan lengkapi profil warung Anda.',
      user: { id_user: created.idUser, nama, email, created_at: now },
      warung: null,
      settings: null,
      csrfToken: created.sess.csrfToken,
    },
    { 'Set-Cookie': cookie }
  );
}

export async function handleLogin(req, res, body) {
  const ip = getClientIp(req);
  const email = requireEmail(body.email);
  const password = requireString(body.password, 'Password', { min: 1, max: 128, trim: false });
  const rememberMe = parseBoolFlag(body.remember_me, false);

  const rlKey = `login:${ip}:${email}`;
  const rlIpKey = `login-ip:${ip}`;
  const check1 = checkRateLimit(rlKey, { max: 8, windowMs: 15 * 60 * 1000 });
  const check2 = checkRateLimit(rlIpKey, { max: 30, windowMs: 15 * 60 * 1000 });
  if (!check1.allowed || !check2.allowed) {
    const wait = Math.max(check1.retryAfterSec, check2.retryAfterSec);
    throw new HttpError(
      429,
      `Terlalu banyak percobaan login gagal. Coba lagi dalam ${wait} detik.`,
      'RATE_LIMITED'
    );
  }

  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
  const ok = user ? await verifyPassword(password, user.password_hash) : false;

  if (!user || !ok) {
    recordRateLimitHit(rlKey);
    recordRateLimitHit(rlIpKey);
    throw new HttpError(401, 'Email atau password salah.', 'INVALID_CREDENTIALS');
  }

  clearRateLimit(rlKey);
  const idUser = idNum(user.id_user);
  const sess = createSession(idUser, { rememberMe }, db);
  const cookie = buildSessionCookie(sess.token, {
    rememberMe,
    secure: isRequestSecure(req),
  });

  const warungRow = db.prepare('SELECT * FROM warung WHERE id_user = ?').get(idUser);
  let settings = null;
  let warungOut = null;
  if (warungRow) {
    warungOut = {
      id_warung: idNum(warungRow.id_warung),
      nama_warung: warungRow.nama_warung,
      alamat: warungRow.alamat || '',
      no_telepon: warungRow.no_telepon || '',
      jenis_awal_usaha: warungRow.jenis_awal_usaha,
      saldo_awal: microToRupiahInt(warungRow.saldo_awal_micro),
      saldo_kas_saat_ini: microToRupiahInt(warungRow.saldo_kas_saat_ini_micro),
      tanggal_mulai: warungRow.tanggal_mulai,
      status_onboarding: warungRow.status_onboarding,
      status_kelengkapan_persediaan_awal: warungRow.status_kelengkapan_persediaan_awal,
    };
    const s = db.prepare('SELECT * FROM pengaturan WHERE id_warung = ?').get(warungRow.id_warung);
    if (s) {
      settings = {
        notifikasi_aplikasi: Boolean(s.notifikasi_aplikasi),
        notifikasi_perangkat: Boolean(s.notifikasi_perangkat),
        notifikasi_stok_menipis: Boolean(s.notifikasi_stok_menipis),
        notifikasi_stok_habis: Boolean(s.notifikasi_stok_habis),
      };
    }
  }

  sendJson(
    res,
    200,
    {
      message: 'Login berhasil.',
      user: { id_user: idUser, nama: user.nama, email: user.email, created_at: user.created_at },
      warung: warungOut,
      settings,
      csrfToken: sess.csrfToken,
    },
    { 'Set-Cookie': cookie }
  );
}

export function handleLogout(req, res, sessionToken) {
  deleteSessionByToken(sessionToken, getDb());
  const cookie = buildSessionCookie('', { clear: true, secure: isRequestSecure(req) });
  sendJson(res, 200, { message: 'Berhasil keluar.' }, { 'Set-Cookie': cookie });
}

export function handleMe(req, res, session) {
  sendJson(res, 200, serializeAuthPayload(session, getDb()));
}

export async function handleChangePassword(req, res, session, body) {
  const ip = getClientIp(req);
  const rlKey = `pwd:${ip}:${session.id_user}`;
  const rl = checkRateLimit(rlKey, { max: 8, windowMs: 15 * 60 * 1000 });
  if (!rl.allowed) {
    throw new HttpError(429, `Terlalu banyak percobaan. Coba lagi dalam ${rl.retryAfterSec} detik.`, 'RATE_LIMITED');
  }

  const passwordLama = requireString(body.password_lama, 'Password saat ini', { min: 1, max: 128, trim: false });
  const passwordBaru = requirePassword(body.password_baru, 'Password baru');
  if (passwordBaru !== body.konfirmasi_password) {
    throw new HttpError(400, 'Konfirmasi password baru tidak cocok.', 'VALIDATION_ERROR');
  }
  if (passwordLama === passwordBaru) {
    throw new HttpError(400, 'Password baru harus berbeda dari password saat ini.', 'VALIDATION_ERROR');
  }

  const db = getDb();
  const user = db.prepare('SELECT password_hash FROM users WHERE id_user = ?').get(session.id_user);
  const ok = user ? await verifyPassword(passwordLama, user.password_hash) : false;
  if (!ok) {
    recordRateLimitHit(rlKey);
    throw new HttpError(400, 'Password saat ini tidak sesuai.', 'INVALID_PASSWORD');
  }

  clearRateLimit(rlKey);
  const newHash = await hashPassword(passwordBaru);
  runInTransaction((tx) => {
    tx.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id_user = ?').run(
      newHash,
      nowIso(),
      session.id_user
    );
    deleteOtherUserSessions(session.id_user, session.id_session, tx);
  }, db);

  sendJson(res, 200, { message: 'Password berhasil diperbarui. Sesi di perangkat lain telah dikeluarkan.' });
}
