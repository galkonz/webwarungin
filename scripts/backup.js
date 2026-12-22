import fs from 'node:fs';
import path from 'node:path';
import { config } from '../server/config.js';
import { closeDb, createDatabaseBackup, getDb, getDbPath } from '../server/db.js';

const dbPath = getDbPath();
if (!fs.existsSync(dbPath)) {
  console.error(`[backup] File database tidak ditemukan: ${dbPath}`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const customOut = process.argv[2];
const outPath = customOut
  ? path.resolve(customOut)
  : path.join(config.backupDir, `warungin-backup-${stamp}.sqlite`);

const db = getDb();
await createDatabaseBackup(outPath, db);
const size = fs.statSync(outPath).size;
console.log(`[backup] Backup selesai: ${outPath} (${size} bytes)`);
closeDb();
