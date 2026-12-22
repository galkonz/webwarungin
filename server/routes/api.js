import crypto from 'node:crypto';
import { config } from '../config.js';
import { findSessionByToken } from '../auth/session.js';
import { getDb } from '../db.js';
import {
  applyCorsHeaders,
  parseCookies,
  readJsonBody,
  sendJson,
  verifySameOrigin,
} from '../utils/http.js';
import { HttpError } from '../utils/validate.js';
import {
  handleChangePassword,
  handleLogin,
  handleLogout,
  handleMe,
  handleRegister,
} from './authRoutes.js';
import { handleOnboarding } from './onboardingRoutes.js';
import { handleDashboard } from './dashboardRoutes.js';
import {
  handleCreateBarang,
  handleDeleteBarang,
  handleListBarang,
  handleToggleBarangStatus,
  handleUpdateBarang,
} from './barangRoutes.js';
import { handleCreateBarangMasuk } from './barangMasukRoutes.js';
import { handleCreateBarangKeluar } from './barangKeluarRoutes.js';
import { handleCreatePenyesuaianStok, handleGetStok } from './stokRoutes.js';
import { handleCreateKeuangan, handleGetKeuangan } from './keuanganRoutes.js';
import {
  handleGetTransaksiDetail,
  handleKoreksiTransaksi,
  handleListTransaksi,
} from './transaksiRoutes.js';
import { handleExportLaporan, handleGetLaporan } from './laporanRoutes.js';
import {
  handleGetVapidPublicKey,
  handleListNotifikasi,
  handlePushSubscribe,
  handlePushUnsubscribe,
  handleReadAllNotifikasi,
  handleReadNotifikasi,
} from './notifikasiRoutes.js';
import {
  handleGetPengaturan,
  handleUpdateNotifikasiSettings,
  handleUpdateProfil,
} from './pengaturanRoutes.js';

function csrfMatches(expected, received) {
  if (!expected || !received || typeof received !== 'string') return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function requireAuth(req) {
  const cookies = parseCookies(req);
  const token = cookies[config.sessionCookieName];
  const session = findSessionByToken(token, getDb());
  if (!session) {
    throw new HttpError(401, 'Silakan login terlebih dahulu.', 'UNAUTHORIZED');
  }
  return { session, token };
}

function requireOnboarded(session) {
  if (!session.warung || session.warung.status_onboarding !== 'selesai') {
    throw new HttpError(
      403,
      'Silakan selesaikan pengaturan profil warung terlebih dahulu.',
      'ONBOARDING_REQUIRED'
    );
  }
}

export async function dispatchApi(req, res, url) {
  const method = req.method.toUpperCase();
  const pathname = url.pathname;
  const query = url.searchParams;

  try {
    // Terapkan CORS hanya untuk origin eksplisit pada ALLOWED_ORIGINS (mis. https://galkonz.github.io)
    const corsAllowed = applyCorsHeaders(req, res);
    if (method === 'OPTIONS') {
      if (!corsAllowed && req.headers.origin) {
        throw new HttpError(403, 'Origin permintaan tidak diizinkan.', 'FORBIDDEN_ORIGIN');
      }
      res.statusCode = 204;
      res.end();
      return;
    }

    // Health check (tanpa autentikasi)
    if (method === 'GET' && pathname === '/api/health') {
      getDb().prepare('SELECT 1 AS ok').get();
      return sendJson(res, 200, {
        status: 'ok',
        app: config.appName,
        version: config.appVersion,
        timeZone: config.timeZone,
      });
    }

    // Validasi Same-Origin pada seluruh request mutasi
    if (method !== 'GET' && method !== 'HEAD' && !verifySameOrigin(req)) {
      throw new HttpError(403, 'Origin permintaan tidak diizinkan.', 'FORBIDDEN_ORIGIN');
    }

    // Rute publik autentikasi
    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJsonBody(req);
      return await handleRegister(req, res, body);
    }
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      return await handleLogin(req, res, body);
    }
    if (method === 'POST' && pathname === '/api/auth/logout') {
      const cookies = parseCookies(req);
      const token = cookies[config.sessionCookieName];
      const session = findSessionByToken(token, getDb());
      if (session) {
        const csrfHeader = req.headers['x-csrf-token'];
        if (csrfHeader && !csrfMatches(session.csrf_token, csrfHeader)) {
          throw new HttpError(403, 'Token CSRF tidak valid.', 'INVALID_CSRF');
        }
      }
      return handleLogout(req, res, token);
    }

    // Semua rute di bawah ini wajib login
    const { session } = requireAuth(req);

    // Validasi CSRF token pada seluruh request mutasi terautentikasi
    if (method !== 'GET' && method !== 'HEAD') {
      const csrfHeader = req.headers['x-csrf-token'];
      if (!csrfMatches(session.csrf_token, csrfHeader)) {
        throw new HttpError(403, 'Sesi keamanan tidak valid. Muat ulang halaman lalu coba kembali.', 'INVALID_CSRF');
      }
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      return handleMe(req, res, session);
    }
    if (method === 'POST' && pathname === '/api/auth/change-password') {
      const body = await readJsonBody(req);
      return await handleChangePassword(req, res, session, body);
    }
    if (method === 'POST' && pathname === '/api/onboarding') {
      const body = await readJsonBody(req);
      return handleOnboarding(req, res, session, body);
    }

    // Semua rute operasional wajib selesai onboarding
    requireOnboarded(session);

    if (method === 'GET' && pathname === '/api/dashboard') {
      return handleDashboard(req, res, session, query);
    }

    // Data Barang
    if (method === 'GET' && pathname === '/api/barang') {
      return handleListBarang(req, res, session, query);
    }
    if (method === 'POST' && pathname === '/api/barang') {
      const body = await readJsonBody(req);
      return handleCreateBarang(req, res, session, body);
    }
    let m;
    if ((m = pathname.match(/^\/api\/barang\/(\d+)\/status$/)) && method === 'PATCH') {
      const body = await readJsonBody(req);
      return handleToggleBarangStatus(req, res, session, m[1], body);
    }
    if ((m = pathname.match(/^\/api\/barang\/(\d+)$/))) {
      if (method === 'PUT') {
        const body = await readJsonBody(req);
        return handleUpdateBarang(req, res, session, m[1], body);
      }
      if (method === 'DELETE') {
        return handleDeleteBarang(req, res, session, m[1]);
      }
    }

    // Barang Masuk & Keluar
    if (method === 'POST' && pathname === '/api/barang-masuk') {
      const body = await readJsonBody(req);
      return await handleCreateBarangMasuk(req, res, session, body);
    }
    if (method === 'POST' && pathname === '/api/barang-keluar') {
      const body = await readJsonBody(req);
      return await handleCreateBarangKeluar(req, res, session, body);
    }

    // Pantau Stok & Penyesuaian
    if (method === 'GET' && pathname === '/api/stok') {
      return handleGetStok(req, res, session, query);
    }
    if (method === 'POST' && pathname === '/api/stok/penyesuaian') {
      const body = await readJsonBody(req);
      return await handleCreatePenyesuaianStok(req, res, session, body);
    }

    // Keuangan
    if (method === 'GET' && pathname === '/api/keuangan') {
      return handleGetKeuangan(req, res, session);
    }
    if (method === 'POST' && pathname === '/api/keuangan') {
      const body = await readJsonBody(req);
      return handleCreateKeuangan(req, res, session, body);
    }

    // Riwayat Transaksi & Koreksi
    if (method === 'GET' && pathname === '/api/transaksi') {
      return handleListTransaksi(req, res, session, query);
    }
    if ((m = pathname.match(/^\/api\/transaksi\/(\d+)\/koreksi$/)) && method === 'POST') {
      const body = await readJsonBody(req);
      return await handleKoreksiTransaksi(req, res, session, m[1], body);
    }
    if ((m = pathname.match(/^\/api\/transaksi\/(\d+)$/)) && method === 'GET') {
      return handleGetTransaksiDetail(req, res, session, m[1]);
    }

    // Laporan Keuangan & Ekspor
    if (method === 'GET' && pathname === '/api/laporan') {
      return handleGetLaporan(req, res, session, query);
    }
    if (method === 'GET' && pathname === '/api/laporan/export') {
      return handleExportLaporan(req, res, session, query);
    }

    // Notifikasi & Web Push
    if (method === 'GET' && pathname === '/api/notifikasi') {
      return handleListNotifikasi(req, res, session);
    }
    if (method === 'POST' && pathname === '/api/notifikasi/read-all') {
      return handleReadAllNotifikasi(req, res, session);
    }
    if ((m = pathname.match(/^\/api\/notifikasi\/(\d+)\/read$/)) && method === 'POST') {
      return handleReadNotifikasi(req, res, session, m[1]);
    }
    if (method === 'GET' && pathname === '/api/push/vapid-public-key') {
      return handleGetVapidPublicKey(req, res);
    }
    if (method === 'POST' && pathname === '/api/push/subscribe') {
      const body = await readJsonBody(req);
      return handlePushSubscribe(req, res, session, body);
    }
    if (method === 'POST' && pathname === '/api/push/unsubscribe') {
      const body = await readJsonBody(req);
      return handlePushUnsubscribe(req, res, session, body);
    }

    // Pengaturan
    if (method === 'GET' && pathname === '/api/pengaturan') {
      return handleGetPengaturan(req, res, session);
    }
    if (method === 'PUT' && pathname === '/api/pengaturan/profil') {
      const body = await readJsonBody(req);
      return handleUpdateProfil(req, res, session, body);
    }
    if (method === 'PUT' && pathname === '/api/pengaturan/notifikasi') {
      const body = await readJsonBody(req);
      return handleUpdateNotifikasiSettings(req, res, session, body);
    }

    throw new HttpError(404, 'Endpoint API tidak ditemukan.', 'NOT_FOUND');
  } catch (err) {
    if (err instanceof HttpError) {
      return sendJson(res, err.status, {
        error: err.message,
        code: err.code,
        ...(err.details ? err.details : {}),
      });
    }
    if (String(err?.message || '').includes('UNIQUE constraint')) {
      return sendJson(res, 409, {
        error: 'Data yang sama sudah tercatat di sistem.',
        code: 'CONFLICT',
      });
    }
    console.error('[Warungin API Error]', method, pathname, err);
    return sendJson(res, 500, {
      error: 'Terjadi kesalahan pada server. Silakan coba kembali.',
      code: 'INTERNAL_ERROR',
    });
  }
}
