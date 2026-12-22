# Panduan Deployment Online (HTTPS) — Warungin v1.0

Warungin v1.0 dirancang agar dapat dipublikasikan secara online melalui HTTPS dan dijalankan tanpa bergantung pada komputer pengembang maupun platform AI.

## 1. Persiapan Sebelum Deploy

1. Inisialisasi repository Git dan unggah source code ke GitHub/GitLab privat (pastikan `.env` dan `data/` ada di `.gitignore`).
2. Buat kunci VAPID khusus produksi:
   ```bash
   npm run generate:vapid
   ```
3. Siapkan environment variables produksi:
   - `NODE_ENV=production`
   - `TRUST_PROXY=true`
   - `COOKIE_SECURE=true`
   - `DATABASE_PATH=/data/warungin.sqlite`
   - `BACKUP_DIR=/data/backups`
   - `ALLOWED_ORIGINS=https://domain-warungin-anda.com`
   - `VAPID_PUBLIC_KEY=...`
   - `VAPID_PRIVATE_KEY=...`
   - `VAPID_SUBJECT=mailto:admin@domain-warungin-anda.com`

---

## 2. Opsi Hosting yang Disarankan

### Opsi A — Render (Docker + Persistent Disk)
File [`render.yaml`](../render.yaml) sudah disiapkan.
- Hubungkan repository Git ke Render → pilih Blueprint Deploy.
- Render otomatis membangun container dari `Dockerfile`, memasang volume 1 GB di `/data`, mengaktifkan HTTPS otomatis, dan memantau `/api/health`.
- **Perkiraan biaya**: Paket Starter (~US$7/bulan) + Persistent Disk 1 GB (~US$0,25/bulan). *Catatan: paket free Render tidak mendukung persistent disk untuk SQLite.*

### Opsi B — VPS Mandiri (Docker Compose + Caddy HTTPS)
Cocok untuk kontrol penuh dan biaya tetap rendah:
1. Sewa VPS Linux minimal (1 vCPU, 1 GB RAM, 20 GB SSD — umumnya Rp60.000–Rp120.000/bulan).
2. Pasang Docker & Docker Compose, lalu jalankan:
   ```bash
   docker compose up -d --build
   ```
3. Pasang reverse proxy (misalnya **Caddy**) agar sertifikat SSL/HTTPS otomatis diperbarui:
   ```caddy
   warungin.domain-anda.com {
     reverse_proxy localhost:3000
   }
   ```
4. Atur cron harian untuk backup database:
   ```bash
   0 2 * * * docker exec warungin-v1 npm run backup
   ```

### Opsi C — Migrasi ke PostgreSQL Terkelola (Skala Besar)
Jika di masa depan memakai hosting multi-instance atau tanpa persistent disk:
- Gunakan [`db/schema.postgres.sql`](../db/schema.postgres.sql) pada database PostgreSQL (misalnya Supabase, Neon, RDS, atau Railway Postgres).
- Ganti lapisan akses `server/db.js` dengan driver `pg` sambil mempertahankan seluruh logika `server/accounting/decimal.js` (`BIGINT` micro-units).

---

## 3. Verifikasi Pasca-Deployment

1. Pastikan `https://domain-anda.com/api/health` mengembalikan `{"status":"ok",...}`.
2. Pastikan halaman login tampil lewat HTTPS (ikon gembok aktif).
3. Uji registrasi akun, login, refresh halaman, logout, dan login dari HP berbeda (sinkronisasi data).
4. Uji pemasangan PWA (*Add to Home Screen* / *Install app*).
5. Uji aktivasi Web Push di browser yang mendukung (HTTPS wajib untuk PushManager).
6. Jalankan backup uji dan simpan salinan di luar server.
