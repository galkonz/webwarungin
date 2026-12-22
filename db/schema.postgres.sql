-- ============================================================
-- Warungin v1.0 — PostgreSQL Reference Schema
-- Untuk tim pengembang yang memigrasikan database produksi dari SQLite ke PostgreSQL.
-- Presisi numerik memakai BIGINT micro-units (1 Rp = 1.000.000 micro-Rp, 1 satuan = 1.000 milli-unit)
-- sehingga identik secara matematis dengan implementasi SQLite/BigInt backend.
-- ============================================================

CREATE TABLE schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE users (
  id_user BIGSERIAL PRIMARY KEY,
  nama TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX idx_users_email_unique ON users (LOWER(email));

CREATE TABLE warung (
  id_warung BIGSERIAL PRIMARY KEY,
  id_user BIGINT NOT NULL UNIQUE REFERENCES users(id_user) ON DELETE RESTRICT,
  nama_warung TEXT NOT NULL,
  alamat TEXT NOT NULL DEFAULT '',
  no_telepon TEXT NOT NULL DEFAULT '',
  jenis_awal_usaha TEXT NOT NULL CHECK (jenis_awal_usaha IN ('baru', 'sudah_berjalan')),
  saldo_awal_micro BIGINT NOT NULL DEFAULT 0 CHECK (saldo_awal_micro >= 0),
  saldo_kas_saat_ini_micro BIGINT NOT NULL DEFAULT 0 CHECK (saldo_kas_saat_ini_micro >= 0),
  tanggal_mulai TIMESTAMPTZ NOT NULL,
  status_onboarding TEXT NOT NULL DEFAULT 'belum_selesai' CHECK (status_onboarding IN ('belum_selesai', 'selesai')),
  status_kelengkapan_persediaan_awal TEXT NOT NULL DEFAULT 'lengkap' CHECK (status_kelengkapan_persediaan_awal IN ('lengkap', 'belum_lengkap')),
  next_sequence BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE barang (
  id_barang BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  nama_barang TEXT NOT NULL,
  satuan TEXT NOT NULL,
  stok_awal_milli BIGINT NOT NULL DEFAULT 0 CHECK (stok_awal_milli >= 0),
  harga_modal_awal_micro BIGINT NOT NULL DEFAULT 0 CHECK (harga_modal_awal_micro >= 0),
  nilai_awal_micro BIGINT NOT NULL DEFAULT 0 CHECK (nilai_awal_micro >= 0),
  tanggal_efektif_persediaan_awal TIMESTAMPTZ NOT NULL,
  status_estimasi_harga_modal TEXT NOT NULL DEFAULT 'pasti' CHECK (status_estimasi_harga_modal IN ('pasti', 'perkiraan')),
  stok_saat_ini_milli BIGINT NOT NULL DEFAULT 0 CHECK (stok_saat_ini_milli >= 0),
  nilai_persediaan_micro BIGINT NOT NULL DEFAULT 0 CHECK (nilai_persediaan_micro >= 0),
  harga_modal_rata_rata_micro BIGINT NOT NULL DEFAULT 0 CHECK (harga_modal_rata_rata_micro >= 0),
  harga_jual_micro BIGINT NOT NULL DEFAULT 0 CHECK (harga_jual_micro >= 0),
  stok_minimum_milli BIGINT NOT NULL DEFAULT 5000 CHECK (stok_minimum_milli >= 0),
  status_barang TEXT NOT NULL DEFAULT 'aktif' CHECK (status_barang IN ('aktif', 'nonaktif')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX idx_barang_unique_name ON barang (id_warung, LOWER(BTRIM(nama_barang)));

CREATE TABLE barang_masuk (
  id_barang_masuk BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  nomor_transaksi TEXT NOT NULL,
  tanggal_transaksi TIMESTAMPTZ NOT NULL,
  total_pembelian_micro BIGINT NOT NULL CHECK (total_pembelian_micro > 0),
  keterangan TEXT NOT NULL DEFAULT '',
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE detail_barang_masuk (
  id_detail_masuk BIGSERIAL PRIMARY KEY,
  id_barang_masuk BIGINT NOT NULL REFERENCES barang_masuk(id_barang_masuk) ON DELETE RESTRICT,
  id_barang BIGINT NOT NULL REFERENCES barang(id_barang) ON DELETE RESTRICT,
  jumlah_masuk_milli BIGINT NOT NULL CHECK (jumlah_masuk_milli > 0),
  harga_beli_satuan_micro BIGINT NOT NULL CHECK (harga_beli_satuan_micro >= 0),
  subtotal_micro BIGINT NOT NULL CHECK (subtotal_micro > 0),
  modal_rata_rata_sebelum_micro BIGINT NOT NULL DEFAULT 0,
  modal_rata_rata_sesudah_micro BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE barang_keluar (
  id_barang_keluar BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  nomor_transaksi TEXT NOT NULL,
  tanggal_transaksi TIMESTAMPTZ NOT NULL,
  total_penjualan_micro BIGINT NOT NULL CHECK (total_penjualan_micro >= 0),
  total_hpp_micro BIGINT NOT NULL DEFAULT 0,
  laba_kotor_micro BIGINT NOT NULL DEFAULT 0,
  keterangan TEXT NOT NULL DEFAULT '',
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE detail_barang_keluar (
  id_detail_keluar BIGSERIAL PRIMARY KEY,
  id_barang_keluar BIGINT NOT NULL REFERENCES barang_keluar(id_barang_keluar) ON DELETE RESTRICT,
  id_barang BIGINT NOT NULL REFERENCES barang(id_barang) ON DELETE RESTRICT,
  jumlah_keluar_milli BIGINT NOT NULL CHECK (jumlah_keluar_milli > 0),
  harga_jual_satuan_micro BIGINT NOT NULL CHECK (harga_jual_satuan_micro >= 0),
  harga_modal_satuan_micro BIGINT NOT NULL DEFAULT 0,
  subtotal_penjualan_micro BIGINT NOT NULL CHECK (subtotal_penjualan_micro >= 0),
  subtotal_hpp_micro BIGINT NOT NULL DEFAULT 0,
  laba_kotor_micro BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE keuangan (
  id_keuangan BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  nomor_transaksi TEXT NOT NULL,
  jenis_transaksi TEXT NOT NULL CHECK (jenis_transaksi IN (
    'pemasukan_lainnya', 'pengeluaran_operasional', 'pengambilan_pribadi', 'tambahan_modal'
  )),
  nominal_micro BIGINT NOT NULL CHECK (nominal_micro > 0),
  keterangan TEXT NOT NULL,
  tanggal_transaksi TIMESTAMPTZ NOT NULL,
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE penyesuaian_stok (
  id_penyesuaian BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  id_barang BIGINT NOT NULL REFERENCES barang(id_barang) ON DELETE RESTRICT,
  nomor_transaksi TEXT NOT NULL,
  stok_sebelum_milli BIGINT NOT NULL CHECK (stok_sebelum_milli >= 0),
  stok_aktual_milli BIGINT NOT NULL CHECK (stok_aktual_milli >= 0),
  selisih_stok_milli BIGINT NOT NULL,
  harga_modal_satuan_micro BIGINT NOT NULL DEFAULT 0 CHECK (harga_modal_satuan_micro >= 0),
  nilai_selisih_micro BIGINT NOT NULL DEFAULT 0,
  kategori_penyesuaian TEXT NOT NULL CHECK (kategori_penyesuaian IN (
    'rusak', 'hilang', 'koreksi_persediaan_awal', 'keuntungan_penyesuaian'
  )),
  alasan TEXT NOT NULL,
  tanggal_transaksi TIMESTAMPTZ NOT NULL,
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  urutan_kronologis BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE transaksi_ledger (
  id_ledger BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  nomor_transaksi TEXT NOT NULL,
  jenis_transaksi TEXT NOT NULL CHECK (jenis_transaksi IN (
    'barang_masuk', 'barang_keluar', 'pemasukan_lainnya', 'pengeluaran_operasional',
    'pengambilan_pribadi', 'tambahan_modal', 'penyesuaian_stok', 'koreksi_transaksi'
  )),
  id_ref BIGINT NOT NULL,
  urutan_kronologis BIGINT NOT NULL,
  tanggal_transaksi TIMESTAMPTZ NOT NULL,
  kas_masuk_micro BIGINT NOT NULL DEFAULT 0,
  kas_keluar_micro BIGINT NOT NULL DEFAULT 0,
  ringkasan TEXT NOT NULL DEFAULT '',
  status_transaksi TEXT NOT NULL DEFAULT 'aktif' CHECK (status_transaksi IN ('aktif', 'dibatalkan')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id_warung, id_ledger)
);

CREATE TABLE koreksi_transaksi (
  id_koreksi BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  id_user BIGINT NOT NULL REFERENCES users(id_user) ON DELETE RESTRICT,
  jenis_transaksi TEXT NOT NULL,
  id_transaksi_asal BIGINT NOT NULL,
  id_transaksi_pengganti BIGINT,
  data_sebelum JSONB NOT NULL,
  data_sesudah JSONB NOT NULL,
  alasan_koreksi TEXT NOT NULL,
  tanggal_koreksi TIMESTAMPTZ NOT NULL,
  FOREIGN KEY (id_warung, id_transaksi_asal) REFERENCES transaksi_ledger(id_warung, id_ledger),
  FOREIGN KEY (id_warung, id_transaksi_pengganti) REFERENCES transaksi_ledger(id_warung, id_ledger)
);

CREATE TABLE audit_hpp_changes (
  id_audit BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  id_koreksi BIGINT NOT NULL REFERENCES koreksi_transaksi(id_koreksi) ON DELETE RESTRICT,
  jenis_transaksi_terdampak TEXT NOT NULL,
  id_transaksi_terdampak BIGINT NOT NULL,
  id_barang BIGINT NOT NULL REFERENCES barang(id_barang) ON DELETE RESTRICT,
  hpp_sebelum_micro BIGINT NOT NULL,
  hpp_sesudah_micro BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notifikasi (
  id_notifikasi BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  id_barang BIGINT REFERENCES barang(id_barang) ON DELETE RESTRICT,
  jenis_notifikasi TEXT NOT NULL CHECK (jenis_notifikasi IN ('stok_menipis', 'stok_habis', 'sistem')),
  judul TEXT NOT NULL,
  pesan TEXT NOT NULL,
  status_baca BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);

CREATE TABLE inventory_state_alerts (
  id_barang BIGINT PRIMARY KEY REFERENCES barang(id_barang) ON DELETE RESTRICT,
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE RESTRICT,
  last_state TEXT NOT NULL CHECK (last_state IN ('aman', 'menipis', 'habis')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE pengaturan (
  id_pengaturan BIGSERIAL PRIMARY KEY,
  id_warung BIGINT NOT NULL UNIQUE REFERENCES warung(id_warung) ON DELETE RESTRICT,
  notifikasi_aplikasi BOOLEAN NOT NULL DEFAULT TRUE,
  notifikasi_perangkat BOOLEAN NOT NULL DEFAULT TRUE,
  notifikasi_stok_menipis BOOLEAN NOT NULL DEFAULT TRUE,
  notifikasi_stok_habis BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE push_subscriptions (
  id_subscription BIGSERIAL PRIMARY KEY,
  id_user BIGINT NOT NULL REFERENCES users(id_user) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  status_aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
  id_session BIGSERIAL PRIMARY KEY,
  id_user BIGINT NOT NULL REFERENCES users(id_user) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  remember_me BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE idempotency_keys (
  id_warung BIGINT NOT NULL REFERENCES warung(id_warung) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  status_code INT NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (id_warung, idempotency_key)
);

CREATE TABLE app_config (
  config_key TEXT PRIMARY KEY,
  config_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
