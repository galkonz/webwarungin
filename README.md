# Warungin v1.0

**Sistem Informasi Akuntansi Sederhana untuk Modernisasi Warung Kelontong Berbasis Web**

Warungin v1.0 adalah aplikasi **full-stack Progressive Web App (PWA)** untuk membantu pemilik warung kelontong mengelola persediaan barang, pembelian, penjualan, arus kas, penyesuaian stok, koreksi transaksi, dan laporan keuangan otomatis dengan prinsip **sedikit input, banyak informasi**.

> **Catatan Arsitektur**: Seluruh akun, persediaan, transaksi, dan keuangan disimpan permanen di database relasional **SQLite** (dengan mode WAL, Foreign Keys ON, transaksi atomik `BEGIN IMMEDIATE`, dan aritmetika `BigInt` presisi micro-Rupiah). Tidak ada `localStorage` sebagai database utama dan tidak ada data dummy pada akun produksi. Skema referensi **PostgreSQL** juga tersedia di [`db/schema.postgres.sql`](db/schema.postgres.sql) bagi tim yang ingin memigrasikan database produksi.

---

## Persyaratan Sistem

- **Node.js `>= 22.13.0`** (memakai modul bawaan `node:sqlite`, `node:crypto`, `node:http`, `node:zlib` — tanpa ketergantungan paket eksternal maupun layanan AI saat digunakan).
- Browser modern (Chrome, Edge, Firefox, Safari) untuk penggunaan web dan pemasangan PWA.

---

## Cara Menjalankan Lokal

1. Salin konfigurasi lingkungan (opsional untuk pengembangan lokal):
   ```bash
   cp .env.example .env
   ```
   (Di Windows PowerShell: `Copy-Item .env.example .env`)

2. Jalankan migrasi database:
   ```bash
   npm run migrate
   ```

3. Jalankan server Warungin:
   ```bash
   npm start
   ```
   Untuk mode pengembangan dengan auto-reload:
   ```bash
   npm run dev
   ```

4. Buka browser di: `http://localhost:3000`

---

## Perintah Penting

| Perintah | Fungsi |
|---|---|
| `npm start` | Menjalankan server produksi (`node server/index.js`) |
| `npm run dev` | Menjalankan server dengan `--watch` |
| `npm run migrate` | Menjalankan migrasi database SQLite yang belum diterapkan |
| `npm run backup` | Membuat backup database online yang konsisten |
| `npm run restore -- <file>` | Memverifikasi dan memulihkan database dari backup |
| `npm run generate:vapid` | Membuat pasangan kunci VAPID untuk Web Push produksi |
| `npm run generate:icons` | Membuat ulang ikon PWA PNG |
| `npm test` | Menjalankan seluruh pengujian (akuntansi, API, Web Push) |

---

## Struktur Proyek

```text
├── db/
│   ├── migrations/001_initial_schema.sql   # Migrasi SQLite v1.0
│   └── schema.postgres.sql                 # Skema referensi PostgreSQL
├── server/
│   ├── accounting/                         # BigInt decimal, replay engine Moving Average, laporan
│   ├── auth/                               # scrypt hash, DB sessions, CSRF, rate limit
│   ├── services/                           # Idempotency, stock alerts, Web Push RFC 8291, PDF/XLSX
│   ├── routes/                             # Seluruh endpoint REST API per modul
│   └── utils/                              # HTTP, security headers, validasi, zona waktu WIB
├── public/                                 # Frontend mobile-first PWA (tanpa CDN eksternal)
├── scripts/                                # Migrasi, backup, restore, VAPID, ikon PNG
├── tests/                                  # Pengujian akuntansi, API, keamanan, ekspor, Web Push
├── docs/                                   # Dokumentasi arsitektur, deployment, backup, panduan user
├── Dockerfile / docker-compose.yml / render.yaml
└── legacy-v0-static/                       # Arsip prototype statis lokal sebelumnya (tidak dipakai v1.0)
```

---

## Dokumentasi Lengkap

- [Arsitektur & Tambahan Database](docs/ARCHITECTURE.md)
- [Panduan Deployment Online HTTPS & Estimasi Biaya](docs/DEPLOYMENT.md)
- [Prosedur Backup, Pemulihan, Migrasi & Rollback](docs/BACKUP_RESTORE.md)
- [Panduan Penggunaan untuk Pemilik Warung](docs/USER_GUIDE.md)
