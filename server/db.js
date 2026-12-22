import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { config } from './config.js';
import { nowIso } from './utils/time.js';

let dbInstance = null;
let currentDbPath = null;

/** Membuka koneksi SQLite dengan konfigurasi integritas & concurrency penuh. */
export function openDatabase(dbPath = config.databasePath) {
  const resolved = path.resolve(dbPath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true });

  const db = new DatabaseSync(resolved, { readBigInts: true });
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA synchronous = FULL;');
  return db;
}

export function getDb() {
  if (!dbInstance) {
    currentDbPath = config.databasePath;
    dbInstance = openDatabase(currentDbPath);
  }
  return dbInstance;
}

/** Digunakan oleh suite pengujian untuk mengganti database ke file isolasi sementara. */
export function initDb(dbPath = config.databasePath) {
  if (dbInstance) {
    try { dbInstance.close(); } catch { /* ignore */ }
  }
  currentDbPath = path.resolve(dbPath);
  dbInstance = openDatabase(currentDbPath);
  runMigrations(dbInstance);
  return dbInstance;
}

export function closeDb() {
  if (dbInstance) {
    try { dbInstance.close(); } catch { /* ignore */ }
    dbInstance = null;
    currentDbPath = null;
  }
}

export function getDbPath() {
  return currentDbPath || config.databasePath;
}

/** Menjalankan semua file SQL migration yang belum pernah diterapkan. */
export function runMigrations(db = getDb(), migrationsDir = config.migrationsDir) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  if (!fs.existsSync(migrationsDir)) return [];
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
  );
  const newlyApplied = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        file,
        nowIso()
      );
      db.exec('COMMIT;');
      newlyApplied.push(file);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
  return newlyApplied;
}

/**
 * Menjalankan callback secara atomik dengan BEGIN IMMEDIATE.
 * Mencegah race condition antar-perangkat (stok negatif, saldo negatif, hilang update).
 */
export function runInTransaction(fn, db = getDb()) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch { /* already rolled back */ }
    throw err;
  }
}

/** Helper membaca angka ID/count aman sebagai JS Number. */
export function idNum(val) {
  if (val === null || val === undefined) return null;
  return Number(val);
}

/** Membuat backup online aman menggunakan node:sqlite backup API. */
export async function createDatabaseBackup(targetPath, db = getDb()) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  await backup(db, targetPath);
  return targetPath;
}
