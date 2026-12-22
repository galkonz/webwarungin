/**
 * Validasi input backend & error class HTTP terstruktur.
 */

export class HttpError extends Error {
  constructor(status, message, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function requireString(value, label, { min = 1, max = 255, trim = true } = {}) {
  if (typeof value !== 'string') {
    throw new HttpError(400, `${label} wajib berupa teks.`, 'VALIDATION_ERROR');
  }
  const out = trim ? value.trim() : value;
  if (out.length < min) {
    throw new HttpError(400, `${label} wajib diisi.`, 'VALIDATION_ERROR');
  }
  if (out.length > max) {
    throw new HttpError(400, `${label} maksimal ${max} karakter.`, 'VALIDATION_ERROR');
  }
  return out;
}

export function optionalString(value, label, { max = 500 } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new HttpError(400, `${label} tidak valid.`, 'VALIDATION_ERROR');
  }
  const out = value.trim();
  if (out.length > max) {
    throw new HttpError(400, `${label} maksimal ${max} karakter.`, 'VALIDATION_ERROR');
  }
  return out;
}

export function requireEmail(value) {
  const email = requireString(value, 'Email', { min: 5, max: 180 }).toLowerCase();
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!re.test(email)) {
    throw new HttpError(400, 'Format email tidak valid.', 'VALIDATION_ERROR');
  }
  return email;
}

export function requirePassword(value, label = 'Password') {
  if (typeof value !== 'string' || value.length < 8) {
    throw new HttpError(400, `${label} minimal 8 karakter.`, 'VALIDATION_ERROR');
  }
  if (value.length > 128) {
    throw new HttpError(400, `${label} maksimal 128 karakter.`, 'VALIDATION_ERROR');
  }
  return value;
}

export function requirePositiveIntId(value, label = 'ID') {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new HttpError(400, `${label} tidak valid.`, 'VALIDATION_ERROR');
  }
  return num;
}

export function requireDateKey(value, label = 'Tanggal') {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, `${label} harus berformat YYYY-MM-DD.`, 'VALIDATION_ERROR');
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new HttpError(400, `${label} bukan tanggal kalender yang valid.`, 'VALIDATION_ERROR');
  }
  return value;
}

export function requireEnum(value, allowed, label = 'Pilihan') {
  if (!allowed.includes(value)) {
    throw new HttpError(400, `${label} tidak valid.`, 'VALIDATION_ERROR');
  }
  return value;
}

export function parseBoolFlag(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return fallback;
}
