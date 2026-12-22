import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, idNum, initDb, runInTransaction } from '../server/db.js';
import {
  allocateTransactionNumber,
  recalculateAndPersistWarung,
  simulateWarungHistory,
} from '../server/accounting/engine.js';
import { computeDashboardData, computePeriodReports } from '../server/accounting/reports.js';
import {
  microToNumber,
  microToRupiahInt,
  mulQtyMoney,
  parseMoneyToMicro,
  parseQtyToMilli,
} from '../server/accounting/decimal.js';
import { toWibDateKey, wibDayEndUtcIso, wibDayStartUtcIso } from '../server/utils/time.js';

function createTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'warungin-acc-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const db = initDb(dbPath);
  return {
    db,
    cleanup: () => {
      closeDb();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function seedWarungMadzz(db, tanggalMulai) {
  const u = db
    .prepare(
      "INSERT INTO users (nama, email, password_hash, created_at, updated_at) VALUES ('Madzz', 'madzz@test.local', 'scrypt$test', ?, ?)"
    )
    .run(tanggalMulai, tanggalMulai);
  const idUser = idNum(u.lastInsertRowid);

  const saldoAwal = parseMoneyToMicro('500000');
  const w = db
    .prepare(`
      INSERT INTO warung (
        id_user, nama_warung, jenis_awal_usaha, saldo_awal_micro, saldo_kas_saat_ini_micro,
        tanggal_mulai, status_onboarding, status_kelengkapan_persediaan_awal, next_sequence,
        created_at, updated_at
      ) VALUES (?, 'Warung Madzz', 'sudah_berjalan', ?, ?, ?, 'selesai', 'lengkap', 1, ?, ?)
    `)
    .run(idUser, saldoAwal, saldoAwal, tanggalMulai, tanggalMulai, tanggalMulai);
  const idWarung = idNum(w.lastInsertRowid);

  const stokAwal = parseQtyToMilli('10');
  const modalAwal = parseMoneyToMicro('1500');
  const nilaiAwal = mulQtyMoney(stokAwal, modalAwal);
  const hargaJual = parseMoneyToMicro('2000');
  const stokMin = parseQtyToMilli('5');

  const b = db
    .prepare(`
      INSERT INTO barang (
        id_warung, nama_barang, satuan, stok_awal_milli, harga_modal_awal_micro, nilai_awal_micro,
        tanggal_efektif_persediaan_awal, status_estimasi_harga_modal,
        stok_saat_ini_milli, nilai_persediaan_micro, harga_modal_rata_rata_micro,
        harga_jual_micro, stok_minimum_milli, status_barang, created_at, updated_at
      ) VALUES (?, 'Kopi ABC Susu', 'sachet', ?, ?, ?, ?, 'pasti', ?, ?, ?, ?, ?, 'aktif', ?, ?)
    `)
    .run(
      idWarung,
      stokAwal,
      modalAwal,
      nilaiAwal,
      tanggalMulai,
      stokAwal,
      nilaiAwal,
      modalAwal,
      hargaJual,
      stokMin,
      tanggalMulai,
      tanggalMulai
    );
  const idBarang = idNum(b.lastInsertRowid);
  return { idUser, idWarung, idBarang };
}

test('Skenario Akuntansi Lengkap Warung Madzz (Bagian 27)', () => {
  const { db, cleanup } = createTempDb();
  try {
    const todayKey = toWibDateKey();
    const startTs = new Date(new Date(wibDayStartUtcIso(todayKey)).getTime() + 60_000).toISOString();
    const { idWarung, idBarang } = seedWarungMadzz(db, startTs);

    // Kondisi Awal
    let dash = computeDashboardData(db, idWarung, { days: 7 });
    let rep = computePeriodReports(db, idWarung, todayKey, todayKey);
    assert.equal(dash.saldo_kas, 500000);
    assert.equal(dash.nilai_persediaan, 15000);
    assert.equal(rep.laba_rugi.total_penjualan, 0);
    assert.equal(rep.laba_rugi.laba_bersih, 0);

    // Pengujian 1 — Barang Masuk: beli 40 sachet total Rp64.000
    runInTransaction((tx) => {
      const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'BM');
      const ts = new Date(new Date(startTs).getTime() + 1000).toISOString();
      const total = parseMoneyToMicro('64000');
      const qty = parseQtyToMilli('40');
      const bm = tx
        .prepare(
          "INSERT INTO barang_masuk (id_warung, nomor_transaksi, tanggal_transaksi, total_pembelian_micro, status_transaksi, urutan_kronologis, created_at) VALUES (?, ?, ?, ?, 'aktif', ?, ?)"
        )
        .run(idWarung, nomorTransaksi, ts, total, seq, ts);
      tx.prepare(
        'INSERT INTO detail_barang_masuk (id_barang_masuk, id_barang, jumlah_masuk_milli, harga_beli_satuan_micro, subtotal_micro) VALUES (?, ?, ?, ?, ?)'
      ).run(idNum(bm.lastInsertRowid), idBarang, qty, parseMoneyToMicro('1600'), total);
      recalculateAndPersistWarung(tx, idWarung);
    }, db);

    let sim = simulateWarungHistory(db, idWarung);
    assert.equal(Number(sim.itemState.get(idBarang).stokMilli) / 1000, 50);
    assert.equal(microToNumber(sim.itemState.get(idBarang).avgMicro, 2), 1580);
    assert.equal(microToRupiahInt(sim.itemState.get(idBarang).nilaiMicro), 79000);
    assert.equal(microToRupiahInt(sim.cashMicro), 436000);
    assert.equal(computePeriodReports(db, idWarung, todayKey, todayKey).laba_rugi.laba_bersih, 0);

    // Pengujian 2 — Barang Keluar: jual 2 sachet @ Rp2.000
    runInTransaction((tx) => {
      const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'BK');
      const ts = new Date(new Date(startTs).getTime() + 2000).toISOString();
      const qty = parseQtyToMilli('2');
      const price = parseMoneyToMicro('2000');
      const sub = mulQtyMoney(qty, price);
      const bk = tx
        .prepare(
          "INSERT INTO barang_keluar (id_warung, nomor_transaksi, tanggal_transaksi, total_penjualan_micro, status_transaksi, urutan_kronologis, created_at) VALUES (?, ?, ?, ?, 'aktif', ?, ?)"
        )
        .run(idWarung, nomorTransaksi, ts, sub, seq, ts);
      tx.prepare(
        'INSERT INTO detail_barang_keluar (id_barang_keluar, id_barang, jumlah_keluar_milli, harga_jual_satuan_micro, subtotal_penjualan_micro) VALUES (?, ?, ?, ?, ?)'
      ).run(idNum(bk.lastInsertRowid), idBarang, qty, price, sub);
      recalculateAndPersistWarung(tx, idWarung);
    }, db);

    sim = simulateWarungHistory(db, idWarung);
    rep = computePeriodReports(db, idWarung, todayKey, todayKey);
    assert.equal(Number(sim.itemState.get(idBarang).stokMilli) / 1000, 48);
    assert.equal(rep.laba_rugi.total_penjualan, 4000);
    assert.equal(rep.laba_rugi.total_hpp, 3160);
    assert.equal(rep.laba_rugi.laba_kotor, 840);
    assert.equal(microToRupiahInt(sim.cashMicro), 440000);
    assert.equal(microToRupiahInt(sim.itemState.get(idBarang).nilaiMicro), 75840);

    // Pengujian 3 — Pengeluaran Operasional Rp500
    runInTransaction((tx) => {
      const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'OP');
      const ts = new Date(new Date(startTs).getTime() + 3000).toISOString();
      tx.prepare(
        "INSERT INTO keuangan (id_warung, nomor_transaksi, jenis_transaksi, nominal_micro, keterangan, tanggal_transaksi, status_transaksi, urutan_kronologis, created_at) VALUES (?, ?, 'pengeluaran_operasional', ?, 'Kresek', ?, 'aktif', ?, ?)"
      ).run(idWarung, nomorTransaksi, parseMoneyToMicro('500'), ts, seq, ts);
      recalculateAndPersistWarung(tx, idWarung);
    }, db);
    rep = computePeriodReports(db, idWarung, todayKey, todayKey);
    assert.equal(rep.arus_kas.saldo_kas_akhir, 439500);
    assert.equal(rep.laba_rugi.laba_bersih, 340);

    // Pengujian 4 — Pengambilan Pribadi Rp20.000
    runInTransaction((tx) => {
      const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'PR');
      const ts = new Date(new Date(startTs).getTime() + 4000).toISOString();
      tx.prepare(
        "INSERT INTO keuangan (id_warung, nomor_transaksi, jenis_transaksi, nominal_micro, keterangan, tanggal_transaksi, status_transaksi, urutan_kronologis, created_at) VALUES (?, ?, 'pengambilan_pribadi', ?, 'Prive', ?, 'aktif', ?, ?)"
      ).run(idWarung, nomorTransaksi, parseMoneyToMicro('20000'), ts, seq, ts);
      recalculateAndPersistWarung(tx, idWarung);
    }, db);
    rep = computePeriodReports(db, idWarung, todayKey, todayKey);
    assert.equal(rep.arus_kas.saldo_kas_akhir, 419500);
    assert.equal(rep.laba_rugi.laba_bersih, 340);

    // Pengujian 5 — Tambahan Modal Rp100.000
    runInTransaction((tx) => {
      const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'TM');
      const ts = new Date(new Date(startTs).getTime() + 5000).toISOString();
      tx.prepare(
        "INSERT INTO keuangan (id_warung, nomor_transaksi, jenis_transaksi, nominal_micro, keterangan, tanggal_transaksi, status_transaksi, urutan_kronologis, created_at) VALUES (?, ?, 'tambahan_modal', ?, 'Setor modal', ?, 'aktif', ?, ?)"
      ).run(idWarung, nomorTransaksi, parseMoneyToMicro('100000'), ts, seq, ts);
      recalculateAndPersistWarung(tx, idWarung);
    }, db);
    rep = computePeriodReports(db, idWarung, todayKey, todayKey);
    assert.equal(rep.arus_kas.saldo_kas_akhir, 519500);
    assert.equal(rep.laba_rugi.laba_bersih, 340);

    // Pengujian 6 — Penyesuaian Stok: 48 -> 47 (rusak -1)
    runInTransaction((tx) => {
      const { seq, nomorTransaksi } = allocateTransactionNumber(tx, idWarung, 'PS');
      const ts = new Date(new Date(startTs).getTime() + 6000).toISOString();
      tx.prepare(`
        INSERT INTO penyesuaian_stok (
          id_warung, id_barang, nomor_transaksi, stok_sebelum_milli, stok_aktual_milli,
          selisih_stok_milli, harga_modal_satuan_micro, nilai_selisih_micro,
          kategori_penyesuaian, alasan, tanggal_transaksi, status_transaksi,
          urutan_kronologis, created_at
        ) VALUES (?, ?, ?, 48000, 47000, -1000, 0, 0, 'rusak', 'Kemasan sobek', ?, 'aktif', ?, ?)
      `).run(idWarung, idBarang, nomorTransaksi, ts, seq, ts);
      recalculateAndPersistWarung(tx, idWarung);
    }, db);

    dash = computeDashboardData(db, idWarung, { days: 7 });
    rep = computePeriodReports(db, idWarung, todayKey, todayKey);

    assert.equal(dash.saldo_kas, 519500);
    assert.equal(dash.hari_ini.laba_bersih, -1240);
    assert.equal(dash.bulan_ini.laba_bersih, -1240);
    assert.equal(dash.nilai_persediaan, 74260);
    assert.equal(rep.laba_rugi.kerugian_persediaan, 1580);
    assert.equal(rep.laba_rugi.laba_bersih, -1240);
    assert.equal(rep.arus_kas.saldo_kas_awal, 500000);
    assert.equal(rep.arus_kas.saldo_kas_akhir, 519500);
    assert.equal(rep.persediaan.items[0].stok_awal, 10);
    assert.equal(rep.persediaan.items[0].barang_masuk, 40);
    assert.equal(rep.persediaan.items[0].barang_keluar, 2);
    assert.equal(rep.persediaan.items[0].penyesuaian_stok, -1);
    assert.equal(rep.persediaan.items[0].stok_akhir, 47);
    assert.equal(rep.persediaan.items[0].harga_modal_rata_rata, 1580);
    assert.equal(rep.persediaan.items[0].nilai_persediaan, 74260);

    // Grafik hari ini mendukung nilai negatif dan hari kosong bernilai 0
    assert.equal(dash.grafik.length, 7);
    assert.equal(dash.grafik[6].penjualan, 4000);
    assert.equal(dash.grafik[6].laba_bersih, -1240);
    assert.equal(dash.grafik[0].penjualan, 0);
    assert.equal(dash.grafik[0].laba_bersih, 0);
  } finally {
    cleanup();
  }
});

test('Moving Average pecahan berulang tidak menyisakan residu saat stok menjadi 0', () => {
  const { db, cleanup } = createTempDb();
  try {
    const startTs = '2026-12-01T01:00:00.000Z';
    const u = db
      .prepare("INSERT INTO users (nama, email, password_hash, created_at, updated_at) VALUES ('A', 'a@t.local', 'x', ?, ?)")
      .run(startTs, startTs);
    const w = db
      .prepare("INSERT INTO warung (id_user, nama_warung, jenis_awal_usaha, saldo_awal_micro, saldo_kas_saat_ini_micro, tanggal_mulai, status_onboarding, next_sequence, created_at, updated_at) VALUES (?, 'Warung A', 'baru', 100000000000, 100000000000, ?, 'selesai', 1, ?, ?)")
      .run(idNum(u.lastInsertRowid), startTs, startTs, startTs);
    const idWarung = idNum(w.lastInsertRowid);
    const b = db
      .prepare("INSERT INTO barang (id_warung, nama_barang, satuan, stok_awal_milli, harga_modal_awal_micro, nilai_awal_micro, tanggal_efektif_persediaan_awal, status_estimasi_harga_modal, stok_saat_ini_milli, nilai_persediaan_micro, harga_modal_rata_rata_micro, harga_jual_micro, stok_minimum_milli, status_barang, created_at, updated_at) VALUES (?, 'Telur', 'butir', 0, 0, 0, ?, 'pasti', 0, 0, 0, 5000000000, 2000, 'aktif', ?, ?)")
      .run(idWarung, startTs, startTs, startTs);
    const idBarang = idNum(b.lastInsertRowid);

    // Beli 3 butir total Rp10.000 (modal satuan 3.333,333333...)
    runInTransaction((tx) => {
      const bm = tx
        .prepare("INSERT INTO barang_masuk (id_warung, nomor_transaksi, tanggal_transaksi, total_pembelian_micro, status_transaksi, urutan_kronologis, created_at) VALUES (?, 'BM-1', '2026-12-01T02:00:00.000Z', 10000000000, 'aktif', 1, '2026-12-01T02:00:00.000Z')")
        .run(idWarung);
      tx.prepare('INSERT INTO detail_barang_masuk (id_barang_masuk, id_barang, jumlah_masuk_milli, harga_beli_satuan_micro, subtotal_micro) VALUES (?, ?, 3000, 0, 10000000000)').run(idNum(bm.lastInsertRowid), idBarang);
      // Jual 1, lalu jual 1, lalu jual 1
      for (let i = 1; i <= 3; i++) {
        const ts = `2026-12-01T0${2 + i}:00:00.000Z`;
        const bk = tx
          .prepare("INSERT INTO barang_keluar (id_warung, nomor_transaksi, tanggal_transaksi, total_penjualan_micro, status_transaksi, urutan_kronologis, created_at) VALUES (?, ?, ?, 5000000000, 'aktif', ?, ?)")
          .run(idWarung, `BK-${i}`, ts, i + 1, ts);
        tx.prepare('INSERT INTO detail_barang_keluar (id_barang_keluar, id_barang, jumlah_keluar_milli, harga_jual_satuan_micro, subtotal_penjualan_micro) VALUES (?, ?, 1000, 5000000000, 5000000000)').run(idNum(bk.lastInsertRowid), idBarang);
      }
      recalculateAndPersistWarung(tx, idWarung);
    }, db);

    const rep = computePeriodReports(db, idWarung, '2026-12-01', '2026-12-01');
    assert.equal(rep.persediaan.items[0].stok_akhir, 0);
    assert.equal(rep.persediaan.items[0].nilai_persediaan, 0);
    assert.equal(rep.laba_rugi.total_hpp, 10000);
    assert.equal(rep.laba_rugi.total_penjualan, 15000);
    assert.equal(rep.laba_rugi.laba_kotor, 5000);
  } finally {
    cleanup();
  }
});

test('Batas hari mengikuti zona waktu WIB (00.00 WIB = 17.00 UTC hari sebelumnya)', () => {
  const beforeMidnightWib = '2026-12-21T16:59:59.000Z'; // 23:59:59 WIB 21 Des
  const afterMidnightWib = '2026-12-21T17:00:00.000Z';  // 00:00:00 WIB 22 Des
  assert.equal(toWibDateKey(beforeMidnightWib), '2026-12-21');
  assert.equal(toWibDateKey(afterMidnightWib), '2026-12-22');
  assert.equal(wibDayStartUtcIso('2026-12-22'), '2026-12-21T17:00:00.000Z');
  assert.equal(wibDayEndUtcIso('2026-12-22'), '2026-12-22T16:59:59.999Z');
});
