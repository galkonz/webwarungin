# Arsitektur Teknis & Database — Warungin v1.0

## 1. Gambaran Umum

- **Backend**: Node.js `>=22.13` HTTP server modular (`server/`), tanpa dependensi eksternal agar ringan, mudah diaudit, dan stabil lintas platform.
- **Database**: SQLite 3 via `node:sqlite` (`WAL` mode, `foreign_keys = ON`, `synchronous = FULL`, `busy_timeout = 5000`). Seluruh penulisan transaksi dibungkus `BEGIN IMMEDIATE` untuk mencegah *race condition* antarperangkat.
- **Frontend**: Single-Page Application (SPA) mobile-first dengan CSS modern & SVG chart murni (`public/`), terhubung penuh ke REST API backend.
- **Zona Waktu**: Semua timestamp disimpan sebagai ISO-8601 UTC; seluruh perhitungan batas hari (00.00 WIB), bulan berjalan, grafik harian, dan tampilan menggunakan `Asia/Jakarta` (UTC+7).

---

## 2. Presisi Numerik & Mesin Akuntansi (`server/accounting/`)

- Uang disimpan sebagai `INTEGER` dalam satuan **micro-Rupiah** (`1 Rp = 1.000.000 micro-Rp`).
- Kuantitas disimpan sebagai `INTEGER` dalam satuan **milli-unit** (`1 satuan = 1.000 milli-unit`, mendukung hingga 3 desimal seperti `0,25 kg`).
- Seluruh kalkulasi dilakukan memakai **`BigInt`** dengan pembulatan *half-away-from-zero*.
- **Moving Average**: Setiap barang melacak `stok_saat_ini_milli` dan `nilai_persediaan_micro` sekaligus. Ketika stok mencapai tepat `0`, seluruh sisa nilai persediaan dikeluarkan sebagai HPP/kerugian sehingga tidak pernah meninggalkan residu pembulatan.
- **Satu Sumber Kebenaran (`simulateWarungHistory`)**: Dashboard, Riwayat Transaksi, Laporan Laba Rugi, Laporan Arus Kas, dan Laporan Persediaan dihitung dari *chronological replay engine* yang sama.
- **Koreksi Transaksi Historis**: Transaksi asli tidak pernah dihapus (`status_transaksi = 'dibatalkan'`). Jika diganti, transaksi baru mewarisi posisi kronologis transaksi asal, seluruh riwayat dihitung ulang di memori untuk memastikan tidak ada stok/kas negatif, dan setiap perubahan HPP hilir dicatat di `audit_hpp_changes`.

---

## 3. Penambahan Tabel Teknis di Luar Skema Konseptual

Selain 13 tabel konseptual utama (`users`, `warung`, `barang`, `barang_masuk`, `detail_barang_masuk`, `barang_keluar`, `detail_barang_keluar`, `keuangan`, `penyesuaian_stok`, `koreksi_transaksi`, `notifikasi`, `pengaturan`, `push_subscriptions`), ditambahkan tabel teknis berikut untuk menjaga integritas transaksi:

| Tabel Teknis | Fungsi |
|---|---|
| `schema_migrations` | Mencatat migrasi SQL yang telah diterapkan agar update database aman dan idempoten. |
| `transaksi_ledger` | Indeks induk terpadu untuk semua transaksi milik satu warung. Menjamin urutan kronologis global, mempermudah filter Riwayat Transaksi, dan memungkinkan *composite foreign key* `(id_warung, id_ledger)` pada `koreksi_transaksi` sehingga mustahil mengoreksi transaksi milik warung lain. |
| `audit_hpp_changes` | Menyimpan jejak audit setiap perubahan HPP atau nilai penyesuaian stok yang terdampak oleh koreksi transaksi historis. |
| `inventory_state_alerts` | Menyimpan status stok terakhir yang pernah dinotifikasi (`aman` / `menipis` / `habis`) per barang agar peringatan hanya terkirim pada transisi status (tidak spam). |
| `sessions` | Menyimpan sesi autentikasi persisten di database (hanya hash SHA-256 token sesi yang disimpan) beserta token CSRF per sesi dan status *remember-me*. |
| `idempotency_keys` | Menyimpan respons transaksi berdasarkan header `Idempotency-Key` per warung untuk mencegah transaksi ganda akibat klik tombol Simpan berulang atau retry jaringan. |
| `app_config` | Menyimpan pasangan kunci VAPID yang di-generate otomatis jika environment variables belum disediakan (kunci privat tidak pernah dikirim ke frontend). |

---

## 4. Keamanan

- **Password**: `crypto.scrypt` (N=16384, r=8, p=1, salt acak 16 byte per akun) diverifikasi dengan `timingSafeEqual`.
- **Sesi**: Cookie `HttpOnly; SameSite=Lax; Path=/` (+ `Secure` pada HTTPS/produksi).
- **CSRF**: Validasi `Origin` header dan token CSRF (`X-CSRF-Token`) pada seluruh endpoint mutasi terautentikasi.
- **Isolasi Multi-Tenant**: Setiap query membaca/menulis data bisnis selalu difilter `WHERE id_warung = ?` yang berasal dari sesi server, bukan dari input client.
- **Rate Limiting**: Pembatasan percobaan gagal pada endpoint registrasi, login, dan ubah password (HTTP 429).
- **XSS & SQL Injection**: Query SQL seluruhnya parameterized; frontend melakukan HTML escaping pada semua data dinamis; header `Content-Security-Policy` aktif.

---

## 5. Progressive Web App (PWA) & Web Push

- Service worker (`public/sw.js`) **hanya** men-cache aset statis app shell; seluruh request `/api/*` selalu menuju server online (tidak ada transaksi offline).
- Web Push diimplementasikan sesuai standar **RFC 8292 (VAPID ES256)** dan **RFC 8291 (`aes128gcm`)** menggunakan modul bawaan `node:crypto`.

---

## 6. Keterbatasan Teknis Saat Ini

1. **Deployment Online & Git**: Pada lingkungan pengembangan ini tidak tersedia akun cloud hosting, CLI Docker/Vercel/Render/Supabase, maupun Git yang terhubung sehingga publikasi online HTTPS tidak dilakukan otomatis dari sesi ini. Seluruh konfigurasi deployment (`Dockerfile`, `docker-compose.yml`, `render.yaml`) telah disiapkan.
2. **Skalabilitas Database**: SQLite optimal untuk skala warung kecil–menengah pada satu instance server dengan persistent volume. Jika aplikasi berkembang ke ratusan/ribuan warung dengan banyak replika server, migrasikan adapter database ke PostgreSQL menggunakan [`db/schema.postgres.sql`](../db/schema.postgres.sql).
3. **Rate Limiter**: Disimpan di memori proses; untuk deployment multi-instance, pindahkan ke Redis/shared store.
4. **Dukungan Web Push**: Membutuhkan konteks HTTPS (atau `localhost`) dan browser yang mendukung Push API. Pada perangkat iOS Safari, Web Push mensyaratkan iOS 16.4+ dan aplikasi dipasang ke Layar Utama (*Add to Home Screen*).
