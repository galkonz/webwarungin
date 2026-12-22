-- ============================================================
-- Warungin v1.0 — Migration 001: Initial Relational Schema
-- Database: SQLite 3 (ACID, WAL mode, Foreign Keys ON)
-- Catatan presisi numerik:
--   - Semua nilai uang *_micro disimpan sebagai INTEGER (1 Rp = 1.000.000 micro-Rp)
--   - Semua kuantitas *_milli disimpan sebagai INTEGER (1 satuan = 1.000 milli-unit)
--   - Perhitungan internal dilakukan dengan BigInt agar bebas galat floating-point.
--   - Semua timestamp disimpan dalam ISO-8601 UTC; tampilan & batas hari memakai Asia/Jakarta (WIB).
-- ============================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

-- ============================================================
-- 1. users (Akun pengguna)
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id_user INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (lower(email));

-- ============================================================
-- 2. warung (1-to-1 dengan users pada v1.0)
-- ============================================================
CREATE TABLE IF NOT EXISTS warung (
  id_warung INTEGER PRIMARY KEY AUTOINCREMENT,
  id_user INTEGER NOT NULL UNIQUE,
  nama_warung TEXT NOT NULL,
  alamat TEXT DEFAULT '',
  no_telepon TEXT DEFAULT '',
  jenis_awal_usaha TEXT NOT NULL CHECK (jenis_awal_usaha IN ('baru', 'sudah_berjalan')),
  saldo_awal_micro INTEGER NOT NULL DEFAULT 0 CHECK (saldo_awal_micro >= 0),
  saldo_kas_saat_ini_micro INTEGER NOT NULL DEFAULT 0 CHECK (saldo_kas_saat_ini_micro >= 0),
  tanggal_mulai TEXT NOT NULL,
  status_onboarding TEXT NOT NULL DEFAULT 'belum_selesai' CHECK (status_onboarding IN ('belum_selesai', 'selesai')),
  status_kelengkapan_persediaan_awal TEXT NOT NULL DEFAULT 'lengkap' CHECK (status_kelengkapan_persediaan_awal IN ('lengkap', 'belum_lengkap')),
  next_sequence INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (id_user) REFERENCES users(id_user) ON DELETE RESTRICT
);

-- ============================================================
-- 3. barang (Persediaan barang per warung)
-- ============================================================
CREATE TABLE IF NOT EXISTS barang (
  id_barang INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  nama_barang TEXT NOT NULL,
  satuan TEXT NOT NULL,
  stok_awal_milli INTEGER NOT NULL DEFAULT 0 CHECK (stok_awal_milli >= 0),
  harga_modal_awal_micro INTEGER NOT NULL DEFAULT 0 CHECK (harga_modal_awal_micro >= 0),
  nilai_awal_micro INTEGER NOT NULL DEFAULT 0 CHECK (nilai_awal_micro >= 0),
  tanggal_efektif_persediaan_awal TEXT NOT NULL,
  status_estimasi_harga_modal TEXT NOT NULL DEFAULT 'pasti' CHECK (status_estimasi_harga_modal IN ('pasti', 'perkiraan')),
  stok_saat_ini_milli INTEGER NOT NULL DEFAULT 0 CHECK (stok_saat_ini_milli >= 0),
  nilai_persediaan_micro INTEGER NOT NULL DEFAULT 0 CHECK (nilai_persediaan_micro >= 0),
  harga_modal_rata_rata_micro INTEGER NOT NULL DEFAULT 0 CHECK (harga_modal_rata_rata_micro >= 0),
  harga_jual_micro INTEGER NOT NULL DEFAULT 0 CHECK (harga_jual_micro >= 0),
  stok_minimum_milli INTEGER NOT NULL DEFAULT 5000 CHECK (stok_minimum_milli >= 0),
  status_barang TEXT NOT NULL DEFAULT 'aktif' CHECK (status_barang IN ('aktif', 'nonaktif')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_barang_unique_name ON barang (id_warung, lower(trim(nama_barang)));
CREATE INDEX IF NOT EXISTS idx_barang_warung_status ON barang (id_warung, status_barang);

-- ============================================================
-- 4. barang_masuk & detail_barang_masuk (Pembelian / Restock)
-- ============================================================
CREATE TABLE IF NOT EXISTS barang_masuk (
  id_barang_masuk INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  nomor_transaksi TEXT NOT NULL,
  tanggal_transaksi TEXT NOT NULL,
  total_pembelian_micro INTEGER NOT NULL CHECK (total_pembelian_micro > 0),
  keterangan TEXT DEFAULT '',
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_bm_warung_tanggal ON barang_masuk (id_warung, tanggal_transaksi, urutan_kronologis);

CREATE TABLE IF NOT EXISTS detail_barang_masuk (
  id_detail_masuk INTEGER PRIMARY KEY AUTOINCREMENT,
  id_barang_masuk INTEGER NOT NULL,
  id_barang INTEGER NOT NULL,
  jumlah_masuk_milli INTEGER NOT NULL CHECK (jumlah_masuk_milli > 0),
  harga_beli_satuan_micro INTEGER NOT NULL CHECK (harga_beli_satuan_micro >= 0),
  subtotal_micro INTEGER NOT NULL CHECK (subtotal_micro > 0),
  modal_rata_rata_sebelum_micro INTEGER NOT NULL DEFAULT 0,
  modal_rata_rata_sesudah_micro INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (id_barang_masuk) REFERENCES barang_masuk(id_barang_masuk) ON DELETE RESTRICT,
  FOREIGN KEY (id_barang) REFERENCES barang(id_barang) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_dbm_bm ON detail_barang_masuk (id_barang_masuk);
CREATE INDEX IF NOT EXISTS idx_dbm_barang ON detail_barang_masuk (id_barang);

-- ============================================================
-- 5. barang_keluar & detail_barang_keluar (Penjualan)
-- ============================================================
CREATE TABLE IF NOT EXISTS barang_keluar (
  id_barang_keluar INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  nomor_transaksi TEXT NOT NULL,
  tanggal_transaksi TEXT NOT NULL,
  total_penjualan_micro INTEGER NOT NULL CHECK (total_penjualan_micro >= 0),
  total_hpp_micro INTEGER NOT NULL DEFAULT 0,
  laba_kotor_micro INTEGER NOT NULL DEFAULT 0,
  keterangan TEXT DEFAULT '',
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_bk_warung_tanggal ON barang_keluar (id_warung, tanggal_transaksi, urutan_kronologis);

CREATE TABLE IF NOT EXISTS detail_barang_keluar (
  id_detail_keluar INTEGER PRIMARY KEY AUTOINCREMENT,
  id_barang_keluar INTEGER NOT NULL,
  id_barang INTEGER NOT NULL,
  jumlah_keluar_milli INTEGER NOT NULL CHECK (jumlah_keluar_milli > 0),
  harga_jual_satuan_micro INTEGER NOT NULL CHECK (harga_jual_satuan_micro >= 0),
  harga_modal_satuan_micro INTEGER NOT NULL DEFAULT 0,
  subtotal_penjualan_micro INTEGER NOT NULL CHECK (subtotal_penjualan_micro >= 0),
  subtotal_hpp_micro INTEGER NOT NULL DEFAULT 0,
  laba_kotor_micro INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (id_barang_keluar) REFERENCES barang_keluar(id_barang_keluar) ON DELETE RESTRICT,
  FOREIGN KEY (id_barang) REFERENCES barang(id_barang) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_dbk_bk ON detail_barang_keluar (id_barang_keluar);
CREATE INDEX IF NOT EXISTS idx_dbk_barang ON detail_barang_keluar (id_barang);

-- ============================================================
-- 6. keuangan (Pemasukan lainnya, operasional, prive, modal)
-- ============================================================
CREATE TABLE IF NOT EXISTS keuangan (
  id_keuangan INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  nomor_transaksi TEXT NOT NULL,
  jenis_transaksi TEXT NOT NULL CHECK (jenis_transaksi IN (
    'pemasukan_lainnya',
    'pengeluaran_operasional',
    'pengambilan_pribadi',
    'tambahan_modal'
  )),
  nominal_micro INTEGER NOT NULL CHECK (nominal_micro > 0),
  keterangan TEXT NOT NULL,
  tanggal_transaksi TEXT NOT NULL,
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_keuangan_warung_tanggal ON keuangan (id_warung, tanggal_transaksi, urutan_kronologis);

-- ============================================================
-- 7. penyesuaian_stok (Koreksi fisik persediaan)
-- ============================================================
CREATE TABLE IF NOT EXISTS penyesuaian_stok (
  id_penyesuaian INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  id_barang INTEGER NOT NULL,
  nomor_transaksi TEXT NOT NULL,
  stok_sebelum_milli INTEGER NOT NULL CHECK (stok_sebelum_milli >= 0),
  stok_aktual_milli INTEGER NOT NULL CHECK (stok_aktual_milli >= 0),
  selisih_stok_milli INTEGER NOT NULL,
  harga_modal_satuan_micro INTEGER NOT NULL DEFAULT 0 CHECK (harga_modal_satuan_micro >= 0),
  nilai_selisih_micro INTEGER NOT NULL DEFAULT 0,
  kategori_penyesuaian TEXT NOT NULL CHECK (kategori_penyesuaian IN (
    'rusak',
    'hilang',
    'koreksi_persediaan_awal',
    'keuntungan_penyesuaian'
  )),
  alasan TEXT NOT NULL,
  tanggal_transaksi TEXT NOT NULL,
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT,
  FOREIGN KEY (id_barang) REFERENCES barang(id_barang) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_ps_warung_tanggal ON penyesuaian_stok (id_warung, tanggal_transaksi, urutan_kronologis);
CREATE INDEX IF NOT EXISTS idx_ps_barang ON penyesuaian_stok (id_barang);

-- ============================================================
-- 8. transaksi_ledger (Tabel induk teknis untuk integritas koreksi,
--    urutan kronologis global, dan query riwayat terpadu)
-- ============================================================
CREATE TABLE IF NOT EXISTS transaksi_ledger (
  id_ledger INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  nomor_transaksi TEXT NOT NULL,
  jenis_transaksi TEXT NOT NULL CHECK (jenis_transaksi IN (
    'barang_masuk',
    'barang_keluar',
    'pemasukan_lainnya',
    'pengeluaran_operasional',
    'pengambilan_pribadi',
    'tambahan_modal',
    'penyesuaian_stok',
    'koreksi_transaksi'
  )),
  id_ref INTEGER NOT NULL,
  urutan_kronologis INTEGER NOT NULL,
  tanggal_transaksi TEXT NOT NULL,
  kas_masuk_micro INTEGER NOT NULL DEFAULT 0,
  kas_keluar_micro INTEGER NOT NULL DEFAULT 0,
  ringkasan TEXT NOT NULL DEFAULT '',
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT,
  UNIQUE (id_warung, id_ledger)
);
CREATE INDEX IF NOT EXISTS idx_ledger_warung_tanggal ON transaksi_ledger (id_warung, tanggal_transaksi DESC, urutan_kronologis DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_warung_jenis ON transaksi_ledger (id_warung, jenis_transaksi, id_ref);

-- ============================================================
-- 9. koreksi_transaksi (Audit trail koreksi & pembatalan)
--    Referensi memakai transaksi_ledger per-warung (composite FK)
--    sehingga mustahil mengoreksi transaksi milik warung lain.
-- ============================================================
CREATE TABLE IF NOT EXISTS koreksi_transaksi (
  id_koreksi INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  id_user INTEGER NOT NULL,
  jenis_transaksi TEXT NOT NULL,
  id_transaksi_asal INTEGER NOT NULL,
  id_transaksi_pengganti INTEGER,
  data_sebelum TEXT NOT NULL,
  data_sesudah TEXT NOT NULL,
  alasan_koreksi TEXT NOT NULL,
  tanggal_koreksi TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT,
  FOREIGN KEY (id_user) REFERENCES users(id_user) ON DELETE RESTRICT,
  FOREIGN KEY (id_warung, id_transaksi_asal) REFERENCES transaksi_ledger(id_warung, id_ledger) ON DELETE RESTRICT,
  FOREIGN KEY (id_warung, id_transaksi_pengganti) REFERENCES transaksi_ledger(id_warung, id_ledger) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_koreksi_warung_tanggal ON koreksi_transaksi (id_warung, tanggal_koreksi DESC);

-- ============================================================
-- 10. audit_hpp_changes (Audit trail teknis perubahan HPP historis)
-- ============================================================
CREATE TABLE IF NOT EXISTS audit_hpp_changes (
  id_audit INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  id_koreksi INTEGER NOT NULL,
  jenis_transaksi_terdampak TEXT NOT NULL,
  id_transaksi_terdampak INTEGER NOT NULL,
  id_barang INTEGER NOT NULL,
  hpp_sebelum_micro INTEGER NOT NULL,
  hpp_sesudah_micro INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT,
  FOREIGN KEY (id_koreksi) REFERENCES koreksi_transaksi(id_koreksi) ON DELETE RESTRICT,
  FOREIGN KEY (id_barang) REFERENCES barang(id_barang) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_audit_hpp_koreksi ON audit_hpp_changes (id_koreksi);

-- ============================================================
-- 11. notifikasi & inventory_state_alerts
-- ============================================================
CREATE TABLE IF NOT EXISTS notifikasi (
  id_notifikasi INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL,
  id_barang INTEGER,
  jenis_notifikasi TEXT NOT NULL CHECK (jenis_notifikasi IN ('stok_menipis', 'stok_habis', 'sistem')),
  judul TEXT NOT NULL,
  pesan TEXT NOT NULL,
  status_baca INTEGER NOT NULL DEFAULT 0 CHECK (status_baca IN (0, 1)),
  created_at TEXT NOT NULL,
  read_at TEXT,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT,
  FOREIGN KEY (id_barang) REFERENCES barang(id_barang) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_notifikasi_warung_unread ON notifikasi (id_warung, status_baca, created_at DESC);

CREATE TABLE IF NOT EXISTS inventory_state_alerts (
  id_barang INTEGER PRIMARY KEY,
  id_warung INTEGER NOT NULL,
  last_state TEXT NOT NULL CHECK (last_state IN ('aman', 'menipis', 'habis')),
  updated_at TEXT NOT NULL,
  FOREIGN KEY (id_barang) REFERENCES barang(id_barang) ON DELETE RESTRICT,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT
);

-- ============================================================
-- 12. pengaturan (1-to-1 dengan warung)
-- ============================================================
CREATE TABLE IF NOT EXISTS pengaturan (
  id_pengaturan INTEGER PRIMARY KEY AUTOINCREMENT,
  id_warung INTEGER NOT NULL UNIQUE,
  notifikasi_aplikasi INTEGER NOT NULL DEFAULT 1 CHECK (notifikasi_aplikasi IN (0, 1)),
  notifikasi_perangkat INTEGER NOT NULL DEFAULT 1 CHECK (notifikasi_perangkat IN (0, 1)),
  notifikasi_stok_menipis INTEGER NOT NULL DEFAULT 1 CHECK (notifikasi_stok_menipis IN (0, 1)),
  notifikasi_stok_habis INTEGER NOT NULL DEFAULT 1 CHECK (notifikasi_stok_habis IN (0, 1)),
  updated_at TEXT NOT NULL,
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE RESTRICT
);

-- ============================================================
-- 13. push_subscriptions (Web Push per perangkat pengguna)
-- ============================================================
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id_subscription INTEGER PRIMARY KEY AUTOINCREMENT,
  id_user INTEGER NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  status_aktif INTEGER NOT NULL DEFAULT 1 CHECK (status_aktif IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (id_user) REFERENCES users(id_user) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_push_user_aktif ON push_subscriptions (id_user, status_aktif);

-- ============================================================
-- 14. Tabel teknis: sessions, idempotency_keys, app_config
-- ============================================================
CREATE TABLE IF NOT EXISTS sessions (
  id_session INTEGER PRIMARY KEY AUTOINCREMENT,
  id_user INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  remember_me INTEGER NOT NULL DEFAULT 0 CHECK (remember_me IN (0, 1)),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (id_user) REFERENCES users(id_user) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (id_user);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id_warung INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (id_warung, idempotency_key),
  FOREIGN KEY (id_warung) REFERENCES warung(id_warung) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_config (
  config_key TEXT PRIMARY KEY,
  config_value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
