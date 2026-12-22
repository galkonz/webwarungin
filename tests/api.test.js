import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, createDatabaseBackup, initDb } from '../server/db.js';
import { createAppServer } from '../server/index.js';
import { resetAllRateLimits } from '../server/auth/rateLimit.js';
import { toWibDateKey } from '../server/utils/time.js';

function createClient(baseUrl) {
  let cookie = '';
  let csrfToken = '';
  return {
    get csrf() { return csrfToken; },
    async req(method, urlPath, body = undefined, extraHeaders = {}) {
      const headers = { ...extraHeaders };
      if (cookie) headers.Cookie = cookie;
      if (method !== 'GET' && method !== 'HEAD' && csrfToken && !headers['X-CSRF-Token']) {
        headers['X-CSRF-Token'] = csrfToken;
      }
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        const pair = setCookie.split(';')[0];
        if (pair.endsWith('=')) cookie = '';
        else cookie = pair;
      }
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = await res.json();
        if (data.csrfToken) csrfToken = data.csrfToken;
        return { status: res.status, data, headers: res.headers };
      }
      const buf = Buffer.from(await res.arrayBuffer());
      return { status: res.status, buffer: buf, headers: res.headers };
    },
  };
}

test('End-to-End API: Auth, Multi-Tenant Isolation, Akuntansi, Notifikasi, Koreksi, Ekspor & Backup', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'warungin-api-'));
  const dbPath = path.join(dir, 'app.sqlite');
  const backupPath = path.join(dir, 'backup.sqlite');
  initDb(dbPath);
  resetAllRateLimits();

  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const today = toWibDateKey();

  try {
    // 1. Health & PWA assets
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    const manifest = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(manifest.status, 200);
    const sw = await fetch(`${baseUrl}/sw.js`);
    assert.equal(sw.status, 200);
    const icon = await fetch(`${baseUrl}/icons/icon-192.png`);
    assert.equal(icon.status, 200);
    const iconBuf = Buffer.from(await icon.arrayBuffer());
    assert.equal(iconBuf.subarray(0, 4).toString('hex'), '89504e47'); // PNG signature

    // 2. Registrasi Akun A & Validasi
    const cA = createClient(baseUrl);
    let r = await cA.req('POST', '/api/auth/register', {
      nama: 'Pemilik A',
      email: 'a@warungin.test',
      password: 'password123',
      konfirmasi_password: 'beda',
    });
    assert.equal(r.status, 400);

    r = await cA.req('POST', '/api/auth/register', {
      nama: 'Pemilik A',
      email: 'a@warungin.test',
      password: 'password123',
      konfirmasi_password: 'password123',
    });
    assert.equal(r.status, 201);
    assert.ok(cA.csrf);

    // Email duplikat ditolak
    const dup = await createClient(baseUrl).req('POST', '/api/auth/register', {
      nama: 'Duplikat',
      email: 'A@WARUNGIN.TEST',
      password: 'password123',
      konfirmasi_password: 'password123',
    });
    assert.equal(dup.status, 409);

    // CSRF invalid ditolak
    r = await cA.req('POST', '/api/onboarding', { nama_warung: 'X' }, { 'X-CSRF-Token': 'salah' });
    assert.equal(r.status, 403);

    // Onboarding Warung A (sudah berjalan, belum lengkap)
    r = await cA.req('POST', '/api/onboarding', {
      nama_warung: 'Warung Madzz',
      jenis_awal_usaha: 'sudah_berjalan',
      saldo_awal: 500000,
      persediaan_belum_lengkap: true,
      persediaan_awal: [
        {
          nama_barang: 'Kopi ABC Susu',
          satuan: 'sachet',
          stok_awal: 10,
          harga_modal_awal: 1500,
          harga_jual: 2000,
          stok_minimum: 5,
          status_estimasi_harga_modal: 'pasti',
        },
      ],
    });
    assert.equal(r.status, 201);

    // Peringatan kelengkapan persediaan awal muncul di Dashboard
    let dash = await cA.req('GET', '/api/dashboard?days=7');
    assert.equal(dash.status, 200);
    assert.equal(dash.data.saldo_kas, 500000);
    assert.equal(dash.data.peringatan_akurasi.hasWarning, true);

    // Registrasi & Onboarding Akun B (warung baru) — uji isolasi data!
    const cB = createClient(baseUrl);
    r = await cB.req('POST', '/api/auth/register', {
      nama: 'Pemilik B',
      email: 'b@warungin.test',
      password: 'password123',
      konfirmasi_password: 'password123',
    });
    assert.equal(r.status, 201);
    r = await cB.req('POST', '/api/onboarding', {
      nama_warung: 'Warung Sebelah',
      jenis_awal_usaha: 'baru',
      saldo_awal: 100000,
    });
    assert.equal(r.status, 201);

    const listA = await cA.req('GET', '/api/barang');
    const idKopiA = listA.data.items[0].id_barang;
    const listB = await cB.req('GET', '/api/barang');
    assert.equal(listB.data.items.length, 0);

    // Akun B tidak boleh mengubah atau menjual barang milik Akun A
    r = await cB.req('PUT', `/api/barang/${idKopiA}`, { harga_jual: 9999 });
    assert.equal(r.status, 404);
    r = await cB.req('POST', '/api/barang-keluar', { items: [{ id_barang: idKopiA, jumlah: 1 }] });
    assert.equal(r.status, 404);

    // Data Barang: tolak edit stok langsung
    r = await cA.req('PUT', `/api/barang/${idKopiA}`, { stok_saat_ini: 999 });
    assert.equal(r.status, 400);

    // Barang Masuk: tolak jika melebihi saldo kas
    r = await cA.req('POST', '/api/barang-masuk', {
      items: [{ id_barang: idKopiA, jumlah: 1000, total_harga: 900000 }],
    });
    assert.equal(r.status, 400);

    // Barang Masuk: Idempotency mencegah transaksi ganda!
    const bmKey = 'idemp-bm-001';
    const bm1 = await cA.req(
      'POST',
      '/api/barang-masuk',
      { items: [{ id_barang: idKopiA, jumlah: 40, total_harga: 64000 }] },
      { 'Idempotency-Key': bmKey }
    );
    const bm2 = await cA.req(
      'POST',
      '/api/barang-masuk',
      { items: [{ id_barang: idKopiA, jumlah: 40, total_harga: 64000 }] },
      { 'Idempotency-Key': bmKey }
    );
    assert.equal(bm1.status, 201);
    assert.equal(bm2.status, 201);
    assert.equal(bm2.data.idempotentReplay, true);
    assert.equal(bm1.data.transaksi.saldo_kas_setelah, 436000);
    assert.equal(bm1.data.transaksi.items[0].modal_rata_rata_sesudah, 1580);

    // Barang Keluar: Jual 2 sachet
    const bk = await cA.req('POST', '/api/barang-keluar', {
      items: [{ id_barang: idKopiA, jumlah: 2 }],
    });
    assert.equal(bk.status, 201);
    assert.equal(bk.data.transaksi.total_penjualan, 4000);
    assert.equal(bk.data.transaksi.total_hpp, 3160);
    assert.equal(bk.data.transaksi.laba_kotor, 840);

    // Ubah harga jual barang tidak mengubah riwayat penjualan sebelumnya
    await cA.req('PUT', `/api/barang/${idKopiA}`, { harga_jual: 3000 });
    const trxList1 = await cA.req('GET', '/api/transaksi?jenis=barang_keluar');
    const bkLedgerId = trxList1.data.items[0].id_ledger;
    const bkDetail = await cA.req('GET', `/api/transaksi/${bkLedgerId}`);
    assert.equal(bkDetail.data.transaksi.nominal, 4000);

    // Nonaktifkan barang berriwayat (tidak boleh dihapus permanen)
    r = await cA.req('DELETE', `/api/barang/${idKopiA}`);
    assert.equal(r.status, 409);

    // Keuangan: operasional, prive, tambahan modal, dan tolak overdraft
    r = await cA.req('POST', '/api/keuangan', {
      jenis_transaksi: 'pengeluaran_operasional',
      nominal: 500,
      keterangan: 'Plastik',
    });
    assert.equal(r.status, 201);
    r = await cA.req('POST', '/api/keuangan', {
      jenis_transaksi: 'pengambilan_pribadi',
      nominal: 20000,
      keterangan: 'Keperluan rumah',
    });
    assert.equal(r.status, 201);
    r = await cA.req('POST', '/api/keuangan', {
      jenis_transaksi: 'tambahan_modal',
      nominal: 100000,
      keterangan: 'Modal tambahan',
    });
    assert.equal(r.status, 201);
    r = await cA.req('POST', '/api/keuangan', {
      jenis_transaksi: 'pengeluaran_operasional',
      nominal: 9999999,
      keterangan: 'Overdraft',
    });
    assert.equal(r.status, 400);

    // Penyesuaian stok: tolak kategori penjualan_belum_dicatat
    r = await cA.req('POST', '/api/stok/penyesuaian', {
      id_barang: idKopiA,
      stok_aktual: 47,
      kategori_penyesuaian: 'penjualan_belum_dicatat',
      alasan: 'Lupa catat',
    });
    assert.equal(r.status, 400);
    assert.equal(r.data.code, 'REDIRECT_BARANG_KELUAR');

    // Penyesuaian stok valid: rusak 48 -> 47
    r = await cA.req('POST', '/api/stok/penyesuaian', {
      id_barang: idKopiA,
      stok_aktual: 47,
      kategori_penyesuaian: 'rusak',
      alasan: 'Kemasan sobek',
    });
    assert.equal(r.status, 201);

    // Verifikasi Laporan Akhir = Skenario Warung Madzz
    const lap = await cA.req('GET', `/api/laporan?start=${today}&end=${today}`);
    assert.equal(lap.data.laba_rugi.laba_bersih, -1240);
    assert.equal(lap.data.arus_kas.saldo_kas_akhir, 519500);
    assert.equal(lap.data.persediaan.total_nilai_persediaan, 74260);

    // Uji Ekspor PDF & XLSX asli
    for (const type of ['laba-rugi', 'arus-kas', 'persediaan']) {
      const pdfRes = await cA.req('GET', `/api/laporan/export?type=${type}&format=pdf&start=${today}&end=${today}`);
      assert.equal(pdfRes.status, 200);
      assert.ok(pdfRes.headers.get('content-type').includes('application/pdf'));
      assert.ok(pdfRes.buffer.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
      assert.ok(pdfRes.buffer.toString('latin1').includes('%%EOF'));

      const xlsxRes = await cA.req('GET', `/api/laporan/export?type=${type}&format=xlsx&start=${today}&end=${today}`);
      assert.equal(xlsxRes.status, 200);
      assert.ok(xlsxRes.headers.get('content-type').includes('spreadsheetml.sheet'));
      assert.equal(xlsxRes.buffer.subarray(0, 2).toString('ascii'), 'PK');
      assert.ok(xlsxRes.buffer.includes(Buffer.from('xl/worksheets/sheet1.xml')));
    }

    // Uji state-machine Notifikasi Stok (tanpa spam!)
    // Stok sekarang 47 (min 5). Turunkan ke 5 -> 1 notif stok_menipis.
    await cA.req('POST', '/api/barang-keluar', { items: [{ id_barang: idKopiA, jumlah: 42 }] });
    let notifs = await cA.req('GET', '/api/notifikasi');
    assert.equal(notifs.data.items.filter((n) => n.jenis_notifikasi === 'stok_menipis').length, 1);

    // Turunkan 5 -> 3 -> TIDAK boleh kirim ulang!
    await cA.req('POST', '/api/barang-keluar', { items: [{ id_barang: idKopiA, jumlah: 2 }] });
    notifs = await cA.req('GET', '/api/notifikasi');
    assert.equal(notifs.data.items.filter((n) => n.jenis_notifikasi === 'stok_menipis').length, 1);

    // Turunkan 3 -> 0 -> kirim 1 notif stok_habis!
    await cA.req('POST', '/api/barang-keluar', { items: [{ id_barang: idKopiA, jumlah: 3 }] });
    notifs = await cA.req('GET', '/api/notifikasi');
    assert.equal(notifs.data.items.filter((n) => n.jenis_notifikasi === 'stok_habis').length, 1);

    // Uji Koreksi Transaksi Historis pada Barang Masuk (40@64000 -> 40@80000)
    // Ini harus menghitung ulang Moving Average & seluruh HPP penjualan hilir!
    const bmList = await cA.req('GET', '/api/transaksi?jenis=barang_masuk');
    const bmLedgerId = bmList.data.items[0].id_ledger;

    // Akun B tidak boleh mengoreksi transaksi milik Akun A
    const crossCorr = await cB.req('POST', `/api/transaksi/${bmLedgerId}/koreksi`, {
      mode: 'batalkan',
      alasan_koreksi: 'Coba akses lintas akun',
    });
    assert.equal(crossCorr.status, 404);

    const corr = await cA.req('POST', `/api/transaksi/${bmLedgerId}/koreksi`, {
      mode: 'ganti',
      alasan_koreksi: 'Salah input total harga pembelian',
      data_baru: { items: [{ id_barang: idKopiA, jumlah: 40, total_harga: 80000 }] },
    });
    assert.equal(corr.status, 200);
    assert.ok(corr.data.jumlah_hpp_terdampak > 0);

    // Modal rata-rata baru = (15.000 + 80.000) / 50 = 1.900; seluruh 47 stok yang terjual + 1 rusak habis -> total nilai 0,
    // dan total HPP (47 terjual) + kerugian rusak (1) = 95.000!
    // Kas turun Rp16.000 dari pembelian awal yang dikoreksi.
    const lapAfter = await cA.req('GET', `/api/laporan?start=${today}&end=${today}`);
    assert.equal(
      lapAfter.data.laba_rugi.total_hpp + lapAfter.data.laba_rugi.kerugian_persediaan,
      95000
    );

    // Uji Change Password mencabut sesi lain
    const cA2 = createClient(baseUrl);
    await cA2.req('POST', '/api/auth/login', {
      email: 'a@warungin.test',
      password: 'password123',
    });
    r = await cA.req('POST', '/api/auth/change-password', {
      password_lama: 'password123',
      password_baru: 'passwordBaru456',
      konfirmasi_password: 'passwordBaru456',
    });
    assert.equal(r.status, 200);
    const oldSess = await cA2.req('GET', '/api/dashboard');
    assert.equal(oldSess.status, 401);

    // Uji Logout & Persistensi saat Login Ulang
    await cA.req('POST', '/api/auth/logout', {});
    const loggedOut = await cA.req('GET', '/api/dashboard');
    assert.equal(loggedOut.status, 401);

    const cA3 = createClient(baseUrl);
    const reLogin = await cA3.req('POST', '/api/auth/login', {
      email: 'a@warungin.test',
      password: 'passwordBaru456',
    });
    assert.equal(reLogin.status, 200);
    assert.equal(reLogin.data.warung.status_onboarding, 'selesai');

    // Uji Konkurensi: 2 penjualan bersamaan saat stok hanya cukup untuk 1 -> salah satu harus ditolak
    await cA3.req('POST', '/api/barang-masuk', {
      items: [{ id_barang: idKopiA, jumlah: 2, total_harga: 4000 }],
    });
    const [sale1, sale2] = await Promise.all([
      cA3.req('POST', '/api/barang-keluar', { items: [{ id_barang: idKopiA, jumlah: 2 }] }),
      cA3.req('POST', '/api/barang-keluar', { items: [{ id_barang: idKopiA, jumlah: 2 }] }),
    ]);
    const statuses = [sale1.status, sale2.status].sort();
    assert.deepEqual(statuses, [201, 400]);

    // Uji Backup Online
    await createDatabaseBackup(backupPath);
    assert.ok(fs.existsSync(backupPath));
    assert.ok(fs.statSync(backupPath).size > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
