import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { HttpError } from './validate.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
};

export function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data:",
      "font-src 'self' https://fonts.gstatic.com",
      "connect-src 'self'",
      "manifest-src 'self'",
      "worker-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
  if (config.isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

export function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(body);
}

export function sendBinary(res, status, buffer, contentType, filename) {
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Cache-Control', 'no-store');
  if (filename) {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  }
  res.end(buffer);
}

export function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export async function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        reject(new HttpError(413, 'Ukuran data terlalu besar.', 'PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) return resolve({});
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Format JSON tidak valid.', 'INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

export function getClientIp(req) {
  if (config.trustProxy && req.headers['x-forwarded-for']) {
    return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function isRequestSecure(req) {
  if (config.cookieSecure) return true;
  if (config.trustProxy && req.headers['x-forwarded-proto']) {
    const proto = String(req.headers['x-forwarded-proto']).split(',')[0].trim().toLowerCase();
    if (proto === 'https') return true;
  }
  return Boolean(req.socket?.encrypted);
}

/** Menerapkan header CORS hanya untuk origin yang secara eksplisit terdaftar di ALLOWED_ORIGINS. */
export function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (!origin) return false;
  const cleanOrigin = String(origin).trim().replace(/\/+$/, '');
  if (!config.allowedOrigins.includes(cleanOrigin)) return false;
  res.setHeader('Access-Control-Allow-Origin', cleanOrigin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, Idempotency-Key');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Vary', 'Origin');
  return true;
}

/** Validasi Origin header untuk melindungi endpoint mutasi dari CSRF lintas situs. */
export function verifySameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // curl / non-browser client; cookie endpoint tetap butuh CSRF token
  const cleanOrigin = String(origin).trim().replace(/\/+$/, '');
  const host = req.headers.host;
  try {
    const o = new URL(cleanOrigin);
    if (host && o.host === host) return true;
    if (config.allowedOrigins.includes(cleanOrigin)) return true;
    return false;
  } catch {
    return false;
  }
}

export function serveStatic(req, res, pathname) {
  let relPath = pathname === '/' ? '/index.html' : pathname;
  try {
    relPath = decodeURIComponent(relPath);
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return true;
  }

  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = path.join(config.publicDir, normalized);
  if (!filePath.startsWith(config.publicDir)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return true;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback hanya untuk rute halaman tanpa ekstensi file
    if (!path.extname(relPath)) {
      filePath = path.join(config.publicDir, 'index.html');
    } else {
      res.statusCode = 404;
      res.end('Not Found');
      return true;
    }
  }

  if (!fs.existsSync(filePath)) {
    res.statusCode = 404;
    res.end('Not Found');
    return true;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.statusCode = 200;
  res.setHeader('Content-Type', mime);

  // Service worker & HTML tidak boleh di-cache agresif agar pembaruan aplikasi cepat diterima.
  if (normalized.endsWith('sw.js') || ext === '.html' || ext === '.webmanifest') {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }

  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
  return true;
}
