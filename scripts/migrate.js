import { closeDb, getDb, runMigrations } from '../server/db.js';

const db = getDb();
const applied = runMigrations(db);
if (applied.length === 0) {
  console.log('[migrate] Tidak ada migrasi baru. Database sudah mutakhir.');
} else {
  console.log(`[migrate] Berhasil menerapkan migrasi: ${applied.join(', ')}`);
}
closeDb();
