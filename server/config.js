import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

export const config = {
  appName: 'Warungin',
  appVersion: '1.0',
  appSubtitle: 'Sistem Informasi Akuntansi Sederhana untuk Modernisasi Warung Kelontong Berbasis Web',
  timeZone: 'Asia/Jakarta',
  currency: 'IDR',
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: (process.env.NODE_ENV || 'development') === 'production',
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 3000),
  databasePath: path.resolve(ROOT_DIR, process.env.DATABASE_PATH || './data/warungin.sqlite'),
  backupDir: path.resolve(ROOT_DIR, process.env.BACKUP_DIR || './data/backups'),
  migrationsDir: path.join(ROOT_DIR, 'db', 'migrations'),
  publicDir: path.join(ROOT_DIR, 'public'),
  trustProxy: process.env.TRUST_PROXY === 'true',
  cookieSecure: process.env.COOKIE_SECURE === 'true' || (process.env.NODE_ENV || 'development') === 'production',
  cookieSameSite: ['Lax', 'Strict', 'None'].includes(process.env.COOKIE_SAMESITE)
    ? process.env.COOKIE_SAMESITE
    : 'Lax',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@warungin.local',
  sessionCookieName: 'warungin_session',
  sessionTtlMs: 24 * 60 * 60 * 1000,           // 24 jam
  rememberSessionTtlMs: 30 * 24 * 60 * 60 * 1000, // 30 hari
};
