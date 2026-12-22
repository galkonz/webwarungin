/** Escaping HTML untuk mencegah XSS pada seluruh teks dari pengguna/server. */
export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRp(value, { showDecimals = false } = {}) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return 'Rp0';
  const neg = num < 0;
  const abs = Math.abs(num);
  if (showDecimals && !Number.isInteger(abs)) {
    return `${neg ? '-' : ''}Rp${abs.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }
  return `${neg ? '-' : ''}Rp${Math.round(abs).toLocaleString('id-ID')}`;
}

export function formatQty(value) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

export function formatDateTimeWib(iso) {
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

export function formatDateWib(dateKeyOrIso) {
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

export function formatShortDate(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const [, m, d] = dateKey.split('-');
  return `${Number(d)}/${Number(m)}`;
}

export function todayWibDateKey() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${d}`;
}

export function firstOfMonthWib() {
  return `${todayWibDateKey().slice(0, 7)}-01`;
}

export const JENIS_TRANSAKSI_LABEL = {
  barang_masuk: 'Barang Masuk',
  barang_keluar: 'Barang Keluar',
  pemasukan_lainnya: 'Pemasukan Lainnya',
  pengeluaran_operasional: 'Pengeluaran Operasional',
  pengambilan_pribadi: 'Pengambilan Pribadi',
  tambahan_modal: 'Tambahan Modal',
  penyesuaian_stok: 'Penyesuaian Stok',
  koreksi_transaksi: 'Koreksi Transaksi',
};

export const KATEGORI_PENYESUAIAN_LABEL = {
  rusak: 'Barang Rusak',
  hilang: 'Barang Hilang',
  koreksi_persediaan_awal: 'Koreksi Persediaan Awal',
  keuntungan_penyesuaian: 'Keuntungan Penyesuaian Terverifikasi',
  penjualan_belum_dicatat: 'Penjualan Belum Dicatat',
};

export function stockBadgeHtml(status, { pulse = false } = {}) {
  if (status === 'habis') {
    return `<span class="badge badge-red ${pulse ? 'badge-pulse-danger' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>Stok Habis</span>`;
  }
  if (status === 'menipis') {
    return `<span class="badge badge-orange ${pulse ? 'badge-pulse-warn' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>Stok Menipis</span>`;
  }
  return '<span class="badge badge-green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>Stok Aman</span>';
}

export function generateIdempotencyKey() {
  if (window.crypto && window.crypto.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `wk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
