import { isCrossOriginApi, isStaticPagesWithoutBackend, resolveApiUrl } from './config.js';

let csrfToken = null;
let onUnauthorized = null;

export function setCsrfToken(token) {
  csrfToken = token || null;
}

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

export class ApiError extends Error {
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.code = data.code || 'ERROR';
    this.data = data;
  }
}

export async function apiRequest(method, path, body = null, options = {}) {
  if (!navigator.onLine) {
    throw new ApiError(
      0,
      'Tidak ada koneksi internet. Periksa jaringan Anda lalu coba lagi.',
      { code: 'OFFLINE' }
    );
  }

  if (isStaticPagesWithoutBackend()) {
    throw new ApiError(
      503,
      'Backend API Warungin belum terhubung. GitHub Pages hanya melayani file statis — isi apiBaseUrl di public/js/config.js dengan URL HTTPS server Node.js Warungin.',
      { code: 'BACKEND_NOT_CONFIGURED' }
    );
  }

  const headers = { Accept: 'application/json' };
  const upperMethod = method.toUpperCase();
  if (upperMethod !== 'GET' && upperMethod !== 'HEAD') {
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs || 15000);
  const url = resolveApiUrl(path);

  let res;
  try {
    res = await fetch(url, {
      method: upperMethod,
      headers,
      credentials: isCrossOriginApi() ? 'include' : 'same-origin',
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new ApiError(
        0,
        'Koneksi ke server melebihi batas waktu. Periksa Riwayat Transaksi sebelum mencoba menyimpan ulang.',
        { code: 'TIMEOUT' }
      );
    }
    throw new ApiError(
      0,
      'Gagal terhubung ke server. Periksa koneksi internet Anda lalu coba kembali.',
      { code: 'NETWORK_ERROR' }
    );
  }
  clearTimeout(timeoutId);

  let data = {};
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    if (res.status === 401 && !options.skipAuthRedirect && typeof onUnauthorized === 'function') {
      onUnauthorized();
    }
    const isStatic404 = res.status === 404 && !ct.includes('application/json');
    throw new ApiError(
      res.status,
      isStatic404
        ? 'Endpoint API tidak ditemukan (404). Pastikan server backend Node.js Warungin berjalan, atau jika menggunakan GitHub Pages/server statis, isi apiBaseUrl di public/js/config.js dengan URL HTTPS backend.'
        : data.error || data.message || `Permintaan gagal (${res.status}).`,
      data
    );
  }

  return data;
}

export const api = {
  get: (path, opts) => apiRequest('GET', path, null, opts),
  post: (path, body, opts) => apiRequest('POST', path, body, opts),
  put: (path, body, opts) => apiRequest('PUT', path, body, opts),
  patch: (path, body, opts) => apiRequest('PATCH', path, body, opts),
  del: (path, opts) => apiRequest('DELETE', path, null, opts),
};
