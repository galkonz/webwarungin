/**
 * Utilitas waktu zona Asia/Jakarta (WIB, UTC+7 tanpa DST).
 * Timestamp database selalu disimpan dalam ISO-8601 UTC.
 * Semua batas hari, bulan kalender, dan label tampilan menggunakan WIB.
 */

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function nowIso() {
  return new Date().toISOString();
}

/** Mengembalikan tanggal YYYY-MM-DD pada zona WIB untuk timestamp ISO/Date tertentu. */
export function toWibDateKey(input = new Date()) {
  const date = input instanceof Date ? input : new Date(input);
  const wibMs = date.getTime() + WIB_OFFSET_MS;
  const wib = new Date(wibMs);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Mengembalikan YYYY-MM bulan kalender WIB. */
export function toWibMonthKey(input = new Date()) {
  return toWibDateKey(input).slice(0, 7);
}

/** Batas awal hari WIB (00:00:00.000+07:00) dalam ISO UTC. */
export function wibDayStartUtcIso(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error(`Format tanggal tidak valid: ${dateKey}`);
  }
  return new Date(`${dateKey}T00:00:00.000+07:00`).toISOString();
}

/** Batas akhir hari WIB (23:59:59.999+07:00) dalam ISO UTC. */
export function wibDayEndUtcIso(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error(`Format tanggal tidak valid: ${dateKey}`);
  }
  return new Date(`${dateKey}T23:59:59.999+07:00`).toISOString();
}

/** Menggeser tanggal YYYY-MM-DD sebanyak `deltaDays`. */
export function shiftDateKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Daftar N hari berurutan (YYYY-MM-DD) berakhir di endDateKey (inklusif). */
export function listDateKeys(days, endDateKey = toWibDateKey()) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    out.push(shiftDateKey(endDateKey, -i));
  }
  return out;
}

/** Awal & akhir bulan kalender berjalan di WIB. */
export function getWibMonthRange(dateKey = toWibDateKey()) {
  const [y, m] = dateKey.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

/** Format tampilan WIB: DD/MM/YYYY HH:MM WIB */
export function formatWibDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const fmt = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${fmt.format(d).replace('.', ':')} WIB`;
}

/** Format tampilan WIB tanggal saja: DD/MM/YYYY */
export function formatWibDate(dateKeyOrIso) {
  if (!dateKeyOrIso) return '-';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateKeyOrIso)) {
    const [y, m, d] = dateKeyOrIso.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(dateKeyOrIso);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}
