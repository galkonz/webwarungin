import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../server/config.js';

const backupFile = process.argv[2];
if (!backupFile) {
  console.error('Penggunaan: npm run restore -- <path-ke-file-backup.sqlite>');
  process.exit(1);
}

const src = path.resolve(backupFile);
if (!fs.existsSync(src)) {
  console.error(`[restore] File backup tidak ditemukan: ${src}`);
  process.exit(1);
}

// Verifikasi integritas file backup sebelum menggantikan database aktif
const checkDb = new DatabaseSync(src, { readOnly: true });
const integrity = checkDb.prepare('PRAGMA integrity_check').get();
const tableCount = checkDb
  .prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'")
  .get();
checkDb.close();

if (!integrity || integrity.integrity_check !== 'ok') {
  console.error('[restore] File backup gagal lolos integrity_check:', integrity);
  process.exit(1);
}

const target = config.databasePath;
fs.mkdirSync(path.dirname(target), { recursive: true });

// Simpan salinan pengaman sebelum restore
if (fs.existsSync(target)) {
  const safetyPath = path.join(
    config.backupDir,
    `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`
  );
  fs.mkdirSync(path.dirname(safetyPath), { recursive: true });
  fs.copyFileSync(target, safetyPath);
  console.log(`[restore] Salinan pengaman sebelum restore disimpan di: ${safetyPath}`);
}

// Hapus file WAL/SHM lama jika ada agar konsisten dengan file backup
for (const ext of ['-wal', '-shm']) {
  if (fs.existsSync(target + ext)) fs.unlinkSync(target + ext);
}

fs.copyFileSync(src, target);
console.log(
  `[restore] Restore berhasil ke ${target} (${Number(tableCount.cnt)} tabel terverifikasi).`
);
