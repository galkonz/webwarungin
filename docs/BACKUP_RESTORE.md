# Prosedur Migrasi, Backup, Pemulihan & Rollback — Warungin v1.0

## 1. Aturan Wajib Sebelum Perubahan Produksi

Jangan pernah menghapus atau membuat ulang database produksi saat melakukan pembaruan aplikasi. Ikuti urutan ini:

1. **Buat backup** database produksi.
2. **Uji migration** pada lingkungan pengujian (*staging*) dengan salinan backup tersebut.
3. **Pastikan data lama tetap utuh** dan dapat diakses.
4. **Uji fitur lama & fitur baru** (`npm test` + uji manual).
5. **Terapkan migration & versi baru** ke produksi.
6. **Verifikasi** endpoint `/api/health`, login akun lama, dan laporan keuangan.

---

## 2. Backup Database

Skrip backup menggunakan API online `node:sqlite` (`backup()`) sehingga aman dijalankan bahkan ketika aplikasi sedang aktif:

```bash
npm run backup
```

File backup disimpan di `./data/backups/warungin-backup-<timestamp>.sqlite` (atau ke lokasi kustom: `npm run backup -- /lokasi/khusus/backup.sqlite`).

> **Disarankan**: Salin file backup secara berkala ke penyimpanan eksternal (cloud object storage atau perangkat berbeda).

---

## 3. Pemulihan Database (Restore)

1. Hentikan server aplikasi agar tidak ada penulisan bersamaan.
2. Jalankan perintah restore (skrip otomatis memeriksa `PRAGMA integrity_check` dan menyimpan salinan pengaman `pre-restore-*.sqlite` terlebih dahulu):
   ```bash
   npm run restore -- ./data/backups/warungin-backup-xxxx.sqlite
   ```
3. Jalankan kembali server aplikasi (`npm start`) dan periksa `/api/health` serta data transaksi terakhir.

---

## 4. Database Migration

Tambahkan file SQL bernomor urut baru di `db/migrations/` (mis. `002_nama_perubahan.sql`), lalu jalankan:

```bash
npm run migrate
```

Migrasi dicatat di tabel `schema_migrations` sehingga tidak pernah dijalankan dua kali. Server juga menjalankan migrasi tertunda secara otomatis saat startup.

---

## 5. Rollback Versi Aplikasi

1. Jika rilis baru bermasalah tanpa perubahan skema: kembalikan tag/commit aplikasi ke versi sebelumnya lalu restart server.
2. Jika rilis baru menyertakan perubahan skema yang merusak kompatibilitas: hentikan server, kembalikan aplikasi ke tag versi sebelumnya, jalankan `npm run restore` dengan backup pra-rilis, lalu restart server.
