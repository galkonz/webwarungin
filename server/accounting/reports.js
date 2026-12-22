import { idNum } from '../db.js';
import {
  getWibMonthRange,
  listDateKeys,
  toWibDateKey,
  wibDayEndUtcIso,
  wibDayStartUtcIso,
} from '../utils/time.js';
import {
  divMoneyByQty,
  milliToNumber,
  microToExactString,
  microToNumber,
  microToRupiahInt,
  toBig,
} from './decimal.js';
import { computeStockStatus, simulateWarungHistory } from './engine.js';

/**
 * Menghitung peringatan kelengkapan persediaan awal / estimasi harga modal.
 */
export function getInventoryAccuracyWarnings(db, warung) {
  const estRow = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM barang WHERE id_warung = ? AND status_estimasi_harga_modal = 'perkiraan' AND status_barang = 'aktif'"
    )
    .get(warung.id_warung);
  const estimatedCount = idNum(estRow?.cnt || 0);
  const isIncomplete = warung.status_kelengkapan_persediaan_awal === 'belum_lengkap';
  const warnings = [];
  if (isIncomplete) {
    warnings.push(
      'Persediaan awal belum lengkap. Laporan keuangan dan nilai persediaan belum sepenuhnya akurat.'
    );
  }
  if (estimatedCount > 0) {
    warnings.push(
      `Terdapat ${estimatedCount} barang dengan harga modal berupa perkiraan. Nilai HPP dan laba bersih belum sepenuhnya akurat.`
    );
  }
  return {
    isIncomplete,
    estimatedCount,
    hasWarning: warnings.length > 0,
    messages: warnings,
  };
}

/**
 * Menghitung seluruh metrik periode [startDateKey, endDateKey] (inklusif, WIB)
 * dari satu sumber kebenaran: replay kronologis engine.
 */
export function computePeriodReports(db, idWarung, startDateKey, endDateKey, simOverride = null) {
  const sim = simOverride || simulateWarungHistory(db, idWarung);
  const startUtcMs = new Date(wibDayStartUtcIso(startDateKey)).getTime();
  const endUtcMs = new Date(wibDayEndUtcIso(endDateKey)).getTime();
  const warungStartDateKey = toWibDateKey(sim.warung.tanggal_mulai);

  // Saldo kas awal periode: jika periode dimulai <= tanggal mulai warung,
  // saldo_awal dimasukkan ke saldo_kas_awal_periode.
  let saldoKasAwalMicro = startDateKey >= warungStartDateKey ? toBig(sim.warung.saldo_awal_micro) : 0n;

  // Arus kas dalam periode
  let kasPenerimaanPenjualan = 0n;
  let kasPemasukanLainnya = 0n;
  let kasTambahanModal = 0n;
  let kasPembelianBarang = 0n;
  let kasPengeluaranOperasional = 0n;
  let kasPengambilanPribadi = 0n;

  // Laba rugi dalam periode
  let totalPenjualan = 0n;
  let totalHpp = 0n;
  let pemasukanLainnya = 0n;
  let pengeluaranOperasional = 0n;
  let kerugianPersediaan = 0n;
  let keuntunganPenyesuaian = 0n;

  // Persediaan per barang pada periode
  const invMap = new Map();
  for (const item of sim.items) {
    const id = idNum(item.id_barang);
    invMap.set(id, {
      id_barang: id,
      nama_barang: item.nama_barang,
      satuan: item.satuan,
      status_barang: item.status_barang,
      stok_awal_milli: 0n,
      nilai_awal_micro: 0n,
      masuk_milli: 0n,
      keluar_milli: 0n,
      penyesuaian_milli: 0n,
      stok_akhir_milli: 0n,
      nilai_akhir_micro: 0n,
      avg_akhir_micro: 0n,
    });
  }

  for (const ev of sim.computedEvents) {
    const inPeriod = ev.tsMs >= startUtcMs && ev.tsMs <= endUtcMs;
    const beforePeriod = ev.tsMs < startUtcMs;
    const evDateKey = toWibDateKey(ev.ts);

    if (ev.type === 'opening_inventory') {
      const inv = invMap.get(ev.id_barang);
      if (!inv) continue;
      // Persediaan awal efektif pada atau sebelum tanggal awal periode dianggap stok awal periode.
      if (beforePeriod || evDateKey === startDateKey) {
        inv.stok_awal_milli += ev.qtyMilli;
        inv.nilai_awal_micro += ev.nilaiMicro;
        inv.stok_akhir_milli += ev.qtyMilli;
        inv.nilai_akhir_micro += ev.nilaiMicro;
      } else if (ev.tsMs <= endUtcMs) {
        // Jika persediaan awal ditambahkan efektif di tengah periode, masuk ke kolom penyesuaian/awal tanpa kas.
        inv.stok_awal_milli += ev.qtyMilli;
        inv.nilai_awal_micro += ev.nilaiMicro;
        inv.stok_akhir_milli += ev.qtyMilli;
        inv.nilai_akhir_micro += ev.nilaiMicro;
      }
      continue;
    }

    if (ev.tsMs > endUtcMs) continue;

    if (beforePeriod) {
      if (ev.type === 'barang_masuk') {
        saldoKasAwalMicro -= ev.totalMicro;
        for (const l of ev.lines) {
          const inv = invMap.get(l.id_barang);
          if (!inv) continue;
          inv.stok_awal_milli = l.stokAfterMilli;
          inv.nilai_awal_micro = l.nilaiAfterMicro;
          inv.stok_akhir_milli = l.stokAfterMilli;
          inv.nilai_akhir_micro = l.nilaiAfterMicro;
        }
      } else if (ev.type === 'barang_keluar') {
        saldoKasAwalMicro += ev.totalPenjualanMicro;
        for (const l of ev.lines) {
          const inv = invMap.get(l.id_barang);
          if (!inv) continue;
          inv.stok_awal_milli = l.stokAfterMilli;
          inv.nilai_awal_micro = l.nilaiAfterMicro;
          inv.stok_akhir_milli = l.stokAfterMilli;
          inv.nilai_akhir_micro = l.nilaiAfterMicro;
        }
      } else if (ev.type === 'penyesuaian_stok') {
        const inv = invMap.get(ev.id_barang);
        if (inv) {
          inv.stok_awal_milli = ev.stokAfterMilli;
          inv.nilai_awal_micro = ev.nilaiAfterMicro;
          inv.stok_akhir_milli = ev.stokAfterMilli;
          inv.nilai_akhir_micro = ev.nilaiAfterMicro;
        }
      } else if (ev.type === 'keuangan') {
        if (ev.jenis === 'pemasukan_lainnya' || ev.jenis === 'tambahan_modal') {
          saldoKasAwalMicro += ev.nominalMicro;
        } else {
          saldoKasAwalMicro -= ev.nominalMicro;
        }
      }
      continue;
    }

    if (inPeriod) {
      if (ev.type === 'barang_masuk') {
        kasPembelianBarang += ev.totalMicro;
        for (const l of ev.lines) {
          const inv = invMap.get(l.id_barang);
          if (!inv) continue;
          inv.masuk_milli += l.qtyMilli;
          inv.stok_akhir_milli = l.stokAfterMilli;
          inv.nilai_akhir_micro = l.nilaiAfterMicro;
        }
      } else if (ev.type === 'barang_keluar') {
        kasPenerimaanPenjualan += ev.totalPenjualanMicro;
        totalPenjualan += ev.totalPenjualanMicro;
        totalHpp += ev.totalHppMicro;
        for (const l of ev.lines) {
          const inv = invMap.get(l.id_barang);
          if (!inv) continue;
          inv.keluar_milli += l.qtyMilli;
          inv.stok_akhir_milli = l.stokAfterMilli;
          inv.nilai_akhir_micro = l.nilaiAfterMicro;
        }
      } else if (ev.type === 'penyesuaian_stok') {
        kerugianPersediaan += ev.kerugianMicro;
        keuntunganPenyesuaian += ev.keuntunganMicro;
        const inv = invMap.get(ev.id_barang);
        if (inv) {
          inv.penyesuaian_milli += ev.deltaMilli;
          inv.stok_akhir_milli = ev.stokAfterMilli;
          inv.nilai_akhir_micro = ev.nilaiAfterMicro;
        }
      } else if (ev.type === 'keuangan') {
        if (ev.jenis === 'pemasukan_lainnya') {
          kasPemasukanLainnya += ev.nominalMicro;
          pemasukanLainnya += ev.nominalMicro;
        } else if (ev.jenis === 'tambahan_modal') {
          kasTambahanModal += ev.nominalMicro;
        } else if (ev.jenis === 'pengeluaran_operasional') {
          kasPengeluaranOperasional += ev.nominalMicro;
          pengeluaranOperasional += ev.nominalMicro;
        } else if (ev.jenis === 'pengambilan_pribadi') {
          kasPengambilanPribadi += ev.nominalMicro;
        }
      }
    }
  }

  const labaKotor = totalPenjualan - totalHpp;
  const labaBersih =
    labaKotor + pemasukanLainnya + keuntunganPenyesuaian - pengeluaranOperasional - kerugianPersediaan;

  const totalKasMasuk = kasPenerimaanPenjualan + kasPemasukanLainnya + kasTambahanModal;
  const totalKasKeluar = kasPembelianBarang + kasPengeluaranOperasional + kasPengambilanPribadi;
  const perubahanKasBersih = totalKasMasuk - totalKasKeluar;
  const saldoKasAkhirMicro = saldoKasAwalMicro + perubahanKasBersih;

  let totalNilaiPersediaanAkhirMicro = 0n;
  const persediaanItems = [];
  for (const inv of invMap.values()) {
    inv.avg_akhir_micro =
      inv.stok_akhir_milli > 0n ? divMoneyByQty(inv.nilai_akhir_micro, inv.stok_akhir_milli) : 0n;
    totalNilaiPersediaanAkhirMicro += inv.nilai_akhir_micro;
    // Tampilkan barang yang aktif atau memiliki pergerakan / saldo di periode ini
    if (
      inv.status_barang === 'aktif' ||
      inv.stok_awal_milli !== 0n ||
      inv.masuk_milli !== 0n ||
      inv.keluar_milli !== 0n ||
      inv.penyesuaian_milli !== 0n ||
      inv.stok_akhir_milli !== 0n
    ) {
      persediaanItems.push({
        id_barang: inv.id_barang,
        nama_barang: inv.nama_barang,
        satuan: inv.satuan,
        status_barang: inv.status_barang,
        stok_awal: milliToNumber(inv.stok_awal_milli),
        barang_masuk: milliToNumber(inv.masuk_milli),
        barang_keluar: milliToNumber(inv.keluar_milli),
        penyesuaian_stok: milliToNumber(inv.penyesuaian_milli),
        stok_akhir: milliToNumber(inv.stok_akhir_milli),
        harga_modal_rata_rata: microToNumber(inv.avg_akhir_micro, 2),
        harga_modal_rata_rata_micro: inv.avg_akhir_micro.toString(),
        nilai_persediaan: microToRupiahInt(inv.nilai_akhir_micro),
        nilai_persediaan_micro: inv.nilai_akhir_micro.toString(),
      });
    }
  }

  return {
    periode: { start: startDateKey, end: endDateKey },
    laba_rugi: {
      total_penjualan: microToRupiahInt(totalPenjualan),
      total_hpp: microToRupiahInt(totalHpp),
      laba_kotor: microToRupiahInt(labaKotor),
      pemasukan_lainnya: microToRupiahInt(pemasukanLainnya),
      keuntungan_penyesuaian: microToRupiahInt(keuntunganPenyesuaian),
      pengeluaran_operasional: microToRupiahInt(pengeluaranOperasional),
      kerugian_persediaan: microToRupiahInt(kerugianPersediaan),
      laba_bersih: microToRupiahInt(labaBersih),
      micro: {
        total_penjualan: totalPenjualan.toString(),
        total_hpp: totalHpp.toString(),
        laba_kotor: labaKotor.toString(),
        pemasukan_lainnya: pemasukanLainnya.toString(),
        keuntungan_penyesuaian: keuntunganPenyesuaian.toString(),
        pengeluaran_operasional: pengeluaranOperasional.toString(),
        kerugian_persediaan: kerugianPersediaan.toString(),
        laba_bersih: labaBersih.toString(),
      },
    },
    arus_kas: {
      saldo_kas_awal: microToRupiahInt(saldoKasAwalMicro),
      penerimaan_penjualan: microToRupiahInt(kasPenerimaanPenjualan),
      pemasukan_lainnya: microToRupiahInt(kasPemasukanLainnya),
      tambahan_modal: microToRupiahInt(kasTambahanModal),
      pembelian_barang: microToRupiahInt(kasPembelianBarang),
      pengeluaran_operasional: microToRupiahInt(kasPengeluaranOperasional),
      pengambilan_pribadi: microToRupiahInt(kasPengambilanPribadi),
      total_kas_masuk: microToRupiahInt(totalKasMasuk),
      total_kas_keluar: microToRupiahInt(totalKasKeluar),
      perubahan_kas_bersih: microToRupiahInt(perubahanKasBersih),
      saldo_kas_akhir: microToRupiahInt(saldoKasAkhirMicro),
      micro: {
        saldo_kas_awal: saldoKasAwalMicro.toString(),
        total_kas_masuk: totalKasMasuk.toString(),
        total_kas_keluar: totalKasKeluar.toString(),
        saldo_kas_akhir: saldoKasAkhirMicro.toString(),
      },
    },
    persediaan: {
      items: persediaanItems,
      total_nilai_persediaan: microToRupiahInt(totalNilaiPersediaanAkhirMicro),
      total_nilai_persediaan_micro: totalNilaiPersediaanAkhirMicro.toString(),
    },
  };
}

/** Menghitung ringkasan Dashboard & grafik harian (7 / 14 / 30 hari WIB). */
export function computeDashboardData(db, idWarung, { days = 7 } = {}) {
  const validDays = [7, 14, 30].includes(Number(days)) ? Number(days) : 7;
  const todayKey = toWibDateKey();
  const monthRange = getWibMonthRange(todayKey);
  const sim = simulateWarungHistory(db, idWarung);

  const todayReport = computePeriodReports(db, idWarung, todayKey, todayKey, sim);
  const monthReport = computePeriodReports(db, idWarung, monthRange.start, todayKey, sim);

  // Hitung jenis barang aktif dengan stok menipis atau habis
  let stokMenipis = 0;
  let stokHabis = 0;
  let totalNilaiPersediaanMicro = 0n;
  for (const item of sim.items) {
    const st = sim.itemState.get(idNum(item.id_barang));
    if (!st) continue;
    totalNilaiPersediaanMicro += st.nilaiMicro;
    if (item.status_barang !== 'aktif') continue;
    const status = computeStockStatus(st.stokMilli, item.stok_minimum_milli);
    if (status === 'menipis') stokMenipis += 1;
    else if (status === 'habis') stokHabis += 1;
  }

  // Notifikasi belum dibaca
  const unreadRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM notifikasi WHERE id_warung = ? AND status_baca = 0')
    .get(idWarung);

  // Seri grafik harian WIB (tanpa data palsu; hari tanpa transaksi = 0)
  const dateKeys = listDateKeys(validDays, todayKey);
  const dailyMap = new Map();
  for (const dk of dateKeys) {
    dailyMap.set(dk, {
      tanggal: dk,
      penjualanMicro: 0n,
      hppMicro: 0n,
      pemasukanLainMicro: 0n,
      pengeluaranOpMicro: 0n,
      kerugianMicro: 0n,
      keuntunganPenyesuaianMicro: 0n,
    });
  }

  for (const ev of sim.computedEvents) {
    if (ev.type === 'opening_inventory') continue;
    const dk = toWibDateKey(ev.ts);
    const bucket = dailyMap.get(dk);
    if (!bucket) continue;
    if (ev.type === 'barang_keluar') {
      bucket.penjualanMicro += ev.totalPenjualanMicro;
      bucket.hppMicro += ev.totalHppMicro;
    } else if (ev.type === 'keuangan') {
      if (ev.jenis === 'pemasukan_lainnya') bucket.pemasukanLainMicro += ev.nominalMicro;
      if (ev.jenis === 'pengeluaran_operasional') bucket.pengeluaranOpMicro += ev.nominalMicro;
    } else if (ev.type === 'penyesuaian_stok') {
      bucket.kerugianMicro += ev.kerugianMicro;
      bucket.keuntunganPenyesuaianMicro += ev.keuntunganMicro;
    }
  }

  const grafik = dateKeys.map((dk) => {
    const b = dailyMap.get(dk);
    const labaBersihMicro =
      b.penjualanMicro -
      b.hppMicro +
      b.pemasukanLainMicro +
      b.keuntunganPenyesuaianMicro -
      b.pengeluaranOpMicro -
      b.kerugianMicro;
    return {
      tanggal: dk,
      penjualan: microToRupiahInt(b.penjualanMicro),
      laba_bersih: microToRupiahInt(labaBersihMicro),
    };
  });

  const warnings = getInventoryAccuracyWarnings(db, sim.warung);

  return {
    tanggal_wib: todayKey,
    bulan_wib: todayKey.slice(0, 7),
    warung: {
      id_warung: idNum(sim.warung.id_warung),
      nama_warung: sim.warung.nama_warung,
      alamat: sim.warung.alamat || '',
      no_telepon: sim.warung.no_telepon || '',
      status_kelengkapan_persediaan_awal: sim.warung.status_kelengkapan_persediaan_awal,
    },
    saldo_kas: microToRupiahInt(sim.cashMicro),
    saldo_kas_exact: microToExactString(sim.cashMicro),
    nilai_persediaan: microToRupiahInt(totalNilaiPersediaanMicro),
    hari_ini: {
      penjualan: todayReport.laba_rugi.total_penjualan,
      laba_bersih: todayReport.laba_rugi.laba_bersih,
      kas_keluar: todayReport.arus_kas.total_kas_keluar,
    },
    bulan_ini: {
      laba_bersih: monthReport.laba_rugi.laba_bersih,
      penjualan: monthReport.laba_rugi.total_penjualan,
    },
    stok_peringatan: {
      menipis: stokMenipis,
      habis: stokHabis,
      total: stokMenipis + stokHabis,
    },
    notifikasi_belum_dibaca: idNum(unreadRow?.cnt || 0),
    peringatan_akurasi: warnings,
    grafik_hari: validDays,
    grafik,
  };
}
