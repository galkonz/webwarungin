/**
 * Konfigurasi Runtime Frontend Warungin v1.0
 *
 * - Kosongkan `apiBaseUrl` ('') saat dijalankan langsung bersama backend Node.js
 *   (mis. http://localhost:3000 atau hosting Docker/Render/VPS).
 * - Jika frontend di-hosting terpisah di GitHub Pages (https://galkonz.github.io/-webwarungin/),
 *   isi `apiBaseUrl` dengan URL HTTPS backend Warungin Anda (tanpa garis miring di akhir),
 *   misalnya: 'https://warungin-api.onrender.com'
 *   dan tambahkan 'https://galkonz.github.io' pada ALLOWED_ORIGINS di backend.
 */
export const APP_CONFIG = {
  apiBaseUrl: '',
};

const normalizedBase = String(APP_CONFIG.apiBaseUrl || '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '');

export function getApiBaseUrl() {
  return normalizedBase;
}

export function resolveApiUrl(apiPath) {
  if (!normalizedBase) return apiPath;
  return `${normalizedBase}${apiPath.startsWith('/') ? '' : '/'}${apiPath}`;
}

export function isCrossOriginApi() {
  if (!normalizedBase) return false;
  try {
    return new URL(normalizedBase).origin !== window.location.origin;
  } catch {
    return false;
  }
}

export function isStaticPagesWithoutBackend() {
  return !normalizedBase && window.location.hostname.endsWith('.github.io');
}
