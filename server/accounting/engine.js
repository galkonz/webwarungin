import { HttpError } from '../utils/validate.js';
import { idNum } from '../db.js';
import {
  divMoneyByQty,
  formatQty,
  formatRupiah,
  mulQtyMoney,
  roundDiv,
  toBig,
} from './decimal.js';

/** Mengalokasikan nomor urut kronologis dan kode transaksi atomik per warung. */
export function allocateTransactionNumber(db, idWarung, prefix) {
  const row = db
    .prepare('SELECT next_sequence FROM warung WHERE id_warung = ?')
    .get(idWarung);
  if (!row) throw new HttpError(404, 'Data warung tidak ditemukan.', 'NOT_FOUND');
  const seq = idNum(row.next_sequence);
  db.prepare('UPDATE warung SET next_sequence = next_sequence + 1 WHERE id_warung = ?').run(
    idWarung
  );
  const nomorTransaksi = `${prefix}-${String(seq).padStart(4, '0')}`;
  return { seq, nomorTransaksi };
}

/** Menghitung status stok: 'aman' | 'menipis' | 'habis'. */
export function computeStockStatus(stokMilli, stokMinimumMilli) {
  const s = toBig(stokMilli);
  const min = toBig(stokMinimumMilli);
  if (s <= 0n) return 'habis';
  if (s <= min) return 'menipis';
  return 'aman';
}

/**
 * Memuat seluruh data mentah akuntansi milik satu warung dan menjalankan
 * replay kronologis penuh (Moving Average exact BigInt + validasi kas & stok).
 */
export function simulateWarungHistory(db, idWarung) {
  const warung = db.prepare('SELECT * FROM warung WHERE id_warung = ?').get(idWarung);
  if (!warung) throw new HttpError(404, 'Data warung tidak ditemukan.', 'NOT_FOUND');

  const items = db
    .prepare('SELECT * FROM barang WHERE id_warung = ? ORDER BY id_barang ASC')
    .all(idWarung);

  const bmHeaders = db
    .prepare("SELECT * FROM barang_masuk WHERE id_warung = ? AND status_transaksi = 'aktif'")
    .all(idWarung);
  const bmDetails = db
    .prepare(`
      SELECT d.*, bm.id_warung
      FROM detail_barang_masuk d
      JOIN barang_masuk bm ON bm.id_barang_masuk = d.id_barang_masuk
      WHERE bm.id_warung = ? AND bm.status_transaksi = 'aktif'
      ORDER BY d.id_detail_masuk ASC
    `)
    .all(idWarung);

  const bkHeaders = db
    .prepare("SELECT * FROM barang_keluar WHERE id_warung = ? AND status_transaksi = 'aktif'")
    .all(idWarung);
  const bkDetails = db
    .prepare(`
      SELECT d.*, bk.id_warung
      FROM detail_barang_keluar d
      JOIN barang_keluar bk ON bk.id_barang_keluar = d.id_barang_keluar
      WHERE bk.id_warung = ? AND bk.status_transaksi = 'aktif'
      ORDER BY d.id_detail_keluar ASC
    `)
    .all(idWarung);

  const keuRows = db
    .prepare("SELECT * FROM keuangan WHERE id_warung = ? AND status_transaksi = 'aktif'")
    .all(idWarung);

  const psRows = db
    .prepare("SELECT * FROM penyesuaian_stok WHERE id_warung = ? AND status_transaksi = 'aktif'")
    .all(idWarung);

  const bmDetailMap = new Map();
  for (const d of bmDetails) {
    const k = idNum(d.id_barang_masuk);
    if (!bmDetailMap.has(k)) bmDetailMap.set(k, []);
    bmDetailMap.get(k).push(d);
  }
  const bkDetailMap = new Map();
  for (const d of bkDetails) {
    const k = idNum(d.id_barang_keluar);
    if (!bkDetailMap.has(k)) bkDetailMap.set(k, []);
    bkDetailMap.get(k).push(d);
  }

  // State berjalan
  let cashMicro = toBig(warung.saldo_awal_micro);
  const itemState = new Map();
  const itemMeta = new Map();
  const events = [];

  for (const item of items) {
    const id = idNum(item.id_barang);
    itemMeta.set(id, item);
    itemState.set(id, {
      id_barang: id,
      stokMilli: 0n,
      nilaiMicro: 0n,
      avgMicro: 0n,
    });
    if (toBig(item.stok_awal_milli) > 0n) {
      events.push({
        type: 'opening_inventory',
        ts: item.tanggal_efektif_persediaan_awal,
        tsMs: new Date(item.tanggal_efektif_persediaan_awal).getTime(),
        priority: 0,
        seq: 0,
        idRef: id,
        item,
      });
    }
  }

  for (const h of bmHeaders) {
    events.push({
      type: 'barang_masuk',
      ts: h.tanggal_transaksi,
      tsMs: new Date(h.tanggal_transaksi).getTime(),
      priority: 1,
      seq: idNum(h.urutan_kronologis),
      idRef: idNum(h.id_barang_masuk),
      header: h,
      details: bmDetailMap.get(idNum(h.id_barang_masuk)) || [],
    });
  }

  for (const h of bkHeaders) {
    events.push({
      type: 'barang_keluar',
      ts: h.tanggal_transaksi,
      tsMs: new Date(h.tanggal_transaksi).getTime(),
      priority: 1,
      seq: idNum(h.urutan_kronologis),
      idRef: idNum(h.id_barang_keluar),
      header: h,
      details: bkDetailMap.get(idNum(h.id_barang_keluar)) || [],
    });
  }

  for (const k of keuRows) {
    events.push({
      type: 'keuangan',
      ts: k.tanggal_transaksi,
      tsMs: new Date(k.tanggal_transaksi).getTime(),
      priority: 1,
      seq: idNum(k.urutan_kronologis),
      idRef: idNum(k.id_keuangan),
      row: k,
    });
  }

  for (const p of psRows) {
    events.push({
      type: 'penyesuaian_stok',
      ts: p.tanggal_transaksi,
      tsMs: new Date(p.tanggal_transaksi).getTime(),
      priority: 1,
      seq: idNum(p.urutan_kronologis),
      idRef: idNum(p.id_penyesuaian),
      row: p,
    });
  }

  events.sort((a, b) => {
    if (a.tsMs !== b.tsMs) return a.tsMs - b.tsMs;
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.seq !== b.seq) return a.seq - b.seq;
    return a.idRef - b.idRef;
  });

  const bmDetailUpdates = [];
  const bkDetailUpdates = [];
  const bkHeaderUpdates = [];
  const psUpdates = [];
  const computedEvents = [];
  const hppChanges = [];

  for (const ev of events) {
    if (ev.type === 'opening_inventory') {
      const id = idNum(ev.item.id_barang);
      const st = itemState.get(id);
      const qty = toBig(ev.item.stok_awal_milli);
      const nilai = toBig(ev.item.nilai_awal_micro);
      st.stokMilli += qty;
      st.nilaiMicro += nilai;
      st.avgMicro = st.stokMilli > 0n ? divMoneyByQty(st.nilaiMicro, st.stokMilli) : 0n;
      computedEvents.push({
        type: 'opening_inventory',
        ts: ev.ts,
        tsMs: ev.tsMs,
        id_barang: id,
        qtyMilli: qty,
        nilaiMicro: nilai,
        avgAfterMicro: st.avgMicro,
        stokAfterMilli: st.stokMilli,
        nilaiAfterMicro: st.nilaiMicro,
      });
    } else if (ev.type === 'barang_masuk') {
      const total = toBig(ev.header.total_pembelian_micro);
      if (cashMicro - total < 0n) {
        throw new HttpError(
          400,
          `Saldo kas tidak mencukupi pada transaksi ${ev.header.nomor_transaksi}. Saldo tersedia ${formatRupiah(cashMicro)}, dibutuhkan ${formatRupiah(total)}.`,
          'INSUFFICIENT_CASH'
        );
      }
      cashMicro -= total;
      const lines = [];
      for (const d of ev.details) {
        const idBarang = idNum(d.id_barang);
        const st = itemState.get(idBarang);
        const qty = toBig(d.jumlah_masuk_milli);
        const subtotal = toBig(d.subtotal_micro);
        const avgBefore = st.avgMicro;
        st.stokMilli += qty;
        st.nilaiMicro += subtotal;
        const avgAfter = st.stokMilli > 0n ? divMoneyByQty(st.nilaiMicro, st.stokMilli) : 0n;
        st.avgMicro = avgAfter;
        const hargaBeliSatuan = divMoneyByQty(subtotal, qty);

        bmDetailUpdates.push({
          id_detail_masuk: idNum(d.id_detail_masuk),
          harga_beli_satuan_micro: hargaBeliSatuan,
          modal_rata_rata_sebelum_micro: avgBefore,
          modal_rata_rata_sesudah_micro: avgAfter,
        });
        lines.push({
          id_barang: idBarang,
          qtyMilli: qty,
          subtotalMicro: subtotal,
          avgBeforeMicro: avgBefore,
          avgAfterMicro: avgAfter,
          stokAfterMilli: st.stokMilli,
          nilaiAfterMicro: st.nilaiMicro,
        });
      }
      computedEvents.push({
        type: 'barang_masuk',
        ts: ev.ts,
        tsMs: ev.tsMs,
        idRef: ev.idRef,
        nomor_transaksi: ev.header.nomor_transaksi,
        totalMicro: total,
        kasAfterMicro: cashMicro,
        lines,
      });
    } else if (ev.type === 'barang_keluar') {
      let totalPenjualan = 0n;
      let totalHpp = 0n;
      const lines = [];
      for (const d of ev.details) {
        const idBarang = idNum(d.id_barang);
        const meta = itemMeta.get(idBarang);
        const st = itemState.get(idBarang);
        const qty = toBig(d.jumlah_keluar_milli);
        if (st.stokMilli - qty < 0n) {
          throw new HttpError(
            400,
            `Stok ${meta ? meta.nama_barang : 'barang'} tidak mencukupi pada transaksi ${ev.header.nomor_transaksi}. Tersedia ${formatQty(st.stokMilli)}, dibutuhkan ${formatQty(qty)}.`,
            'INSUFFICIENT_STOCK'
          );
        }
        const subtotalPenjualan = toBig(d.subtotal_penjualan_micro);
        const unitCost = st.avgMicro;
        // Jika stok menjadi tepat 0, keluarkan seluruh sisa nilai persediaan agar tidak ada residu pembulatan.
        const subtotalHpp =
          qty === st.stokMilli
            ? st.nilaiMicro
            : roundDiv(qty * st.nilaiMicro, st.stokMilli);
        const labaKotor = subtotalPenjualan - subtotalHpp;

        st.stokMilli -= qty;
        st.nilaiMicro -= subtotalHpp;
        if (st.nilaiMicro < 0n) st.nilaiMicro = 0n;
        st.avgMicro = st.stokMilli > 0n ? divMoneyByQty(st.nilaiMicro, st.stokMilli) : 0n;

        const oldHpp = toBig(d.subtotal_hpp_micro);
        if (oldHpp !== subtotalHpp) {
          hppChanges.push({
            jenis_transaksi_terdampak: 'barang_keluar',
            id_transaksi_terdampak: ev.idRef,
            id_barang: idBarang,
            hpp_sebelum_micro: oldHpp,
            hpp_sesudah_micro: subtotalHpp,
          });
        }

        bkDetailUpdates.push({
          id_detail_keluar: idNum(d.id_detail_keluar),
          harga_modal_satuan_micro: unitCost,
          subtotal_hpp_micro: subtotalHpp,
          laba_kotor_micro: labaKotor,
        });

        totalPenjualan += subtotalPenjualan;
        totalHpp += subtotalHpp;
        lines.push({
          id_barang: idBarang,
          qtyMilli: qty,
          subtotalPenjualanMicro: subtotalPenjualan,
          subtotalHppMicro: subtotalHpp,
          labaKotorMicro: labaKotor,
          unitCostMicro: unitCost,
          stokAfterMilli: st.stokMilli,
          nilaiAfterMicro: st.nilaiMicro,
          avgAfterMicro: st.avgMicro,
        });
      }
      const totalLabaKotor = totalPenjualan - totalHpp;
      cashMicro += totalPenjualan;
      bkHeaderUpdates.push({
        id_barang_keluar: ev.idRef,
        total_penjualan_micro: totalPenjualan,
        total_hpp_micro: totalHpp,
        laba_kotor_micro: totalLabaKotor,
      });
      computedEvents.push({
        type: 'barang_keluar',
        ts: ev.ts,
        tsMs: ev.tsMs,
        idRef: ev.idRef,
        nomor_transaksi: ev.header.nomor_transaksi,
        totalPenjualanMicro: totalPenjualan,
        totalHppMicro: totalHpp,
        labaKotorMicro: totalLabaKotor,
        kasAfterMicro: cashMicro,
        lines,
      });
    } else if (ev.type === 'penyesuaian_stok') {
      const p = ev.row;
      const idBarang = idNum(p.id_barang);
      const meta = itemMeta.get(idBarang);
      const st = itemState.get(idBarang);
      const delta = toBig(p.selisih_stok_milli);
      const stokSebelum = st.stokMilli;
      const stokAktual = stokSebelum + delta;
      if (stokAktual < 0n) {
        throw new HttpError(
          400,
          `Penyesuaian stok ${meta ? meta.nama_barang : ''} pada ${p.nomor_transaksi} menghasilkan stok negatif (${formatQty(stokAktual)}).`,
          'NEGATIVE_STOCK'
        );
      }

      let unitCost = st.avgMicro;
      let nilaiSelisih = 0n;
      let kerugianMicro = 0n;
      let keuntunganMicro = 0n;

      if (delta < 0n) {
        const lostQty = -delta;
        const lossMicro =
          stokAktual === 0n ? st.nilaiMicro : roundDiv(lostQty * st.nilaiMicro, stokSebelum);
        st.stokMilli = stokAktual;
        st.nilaiMicro -= lossMicro;
        if (st.nilaiMicro < 0n) st.nilaiMicro = 0n;
        st.avgMicro = st.stokMilli > 0n ? divMoneyByQty(st.nilaiMicro, st.stokMilli) : 0n;
        nilaiSelisih = -lossMicro;
        kerugianMicro = lossMicro;
      } else if (delta > 0n) {
        // Jika ada harga modal satuan tersimpan (mis. stok sebelumnya 0) gunakan itu; selain itu avg berjalan.
        if (unitCost === 0n && toBig(p.harga_modal_satuan_micro) > 0n) {
          unitCost = toBig(p.harga_modal_satuan_micro);
        }
        const gainMicro = mulQtyMoney(delta, unitCost);
        st.stokMilli = stokAktual;
        st.nilaiMicro += gainMicro;
        st.avgMicro = st.stokMilli > 0n ? divMoneyByQty(st.nilaiMicro, st.stokMilli) : 0n;
        nilaiSelisih = gainMicro;
        if (p.kategori_penyesuaian === 'keuntungan_penyesuaian') {
          keuntunganMicro = gainMicro;
        }
        // 'koreksi_persediaan_awal' menambah nilai persediaan tanpa mempengaruhi laba bersih.
      }

      const oldNilai = toBig(p.nilai_selisih_micro);
      if (oldNilai !== nilaiSelisih) {
        hppChanges.push({
          jenis_transaksi_terdampak: 'penyesuaian_stok',
          id_transaksi_terdampak: ev.idRef,
          id_barang: idBarang,
          hpp_sebelum_micro: oldNilai,
          hpp_sesudah_micro: nilaiSelisih,
        });
      }

      psUpdates.push({
        id_penyesuaian: ev.idRef,
        stok_sebelum_milli: stokSebelum,
        stok_aktual_milli: stokAktual,
        harga_modal_satuan_micro: unitCost,
        nilai_selisih_micro: nilaiSelisih,
      });

      computedEvents.push({
        type: 'penyesuaian_stok',
        ts: ev.ts,
        tsMs: ev.tsMs,
        idRef: ev.idRef,
        id_barang: idBarang,
        kategori: p.kategori_penyesuaian,
        deltaMilli: delta,
        nilaiSelisihMicro: nilaiSelisih,
        kerugianMicro,
        keuntunganMicro,
        stokAfterMilli: st.stokMilli,
        nilaiAfterMicro: st.nilaiMicro,
        avgAfterMicro: st.avgMicro,
      });
    } else if (ev.type === 'keuangan') {
      const k = ev.row;
      const nominal = toBig(k.nominal_micro);
      if (k.jenis_transaksi === 'pemasukan_lainnya' || k.jenis_transaksi === 'tambahan_modal') {
        cashMicro += nominal;
      } else {
        if (cashMicro - nominal < 0n) {
          throw new HttpError(
            400,
            `Saldo kas tidak mencukupi pada transaksi ${k.nomor_transaksi}. Saldo tersedia ${formatRupiah(cashMicro)}, dibutuhkan ${formatRupiah(nominal)}.`,
            'INSUFFICIENT_CASH'
          );
        }
        cashMicro -= nominal;
      }
      computedEvents.push({
        type: 'keuangan',
        ts: ev.ts,
        tsMs: ev.tsMs,
        idRef: ev.idRef,
        jenis: k.jenis_transaksi,
        nominalMicro: nominal,
        kasAfterMicro: cashMicro,
      });
    }
  }

  return {
    warung,
    items,
    itemState,
    cashMicro,
    bmDetailUpdates,
    bkDetailUpdates,
    bkHeaderUpdates,
    psUpdates,
    computedEvents,
    hppChanges,
  };
}

/**
 * Menjalankan replay penuh dan menyimpan ulang cache konsistensi di database
 * (stok, nilai persediaan, moving average, saldo kas, HPP transaksi).
 * Harus dipanggil di dalam `runInTransaction`.
 */
export function recalculateAndPersistWarung(db, idWarung, { recordAuditIdKoreksi = null } = {}) {
  const sim = simulateWarungHistory(db, idWarung);

  db.prepare('UPDATE warung SET saldo_kas_saat_ini_micro = ? WHERE id_warung = ?').run(
    sim.cashMicro,
    idWarung
  );

  const updBarang = db.prepare(`
    UPDATE barang
    SET stok_saat_ini_milli = ?,
        nilai_persediaan_micro = ?,
        harga_modal_rata_rata_micro = ?
    WHERE id_barang = ? AND id_warung = ?
  `);
  for (const [idBarang, st] of sim.itemState.entries()) {
    updBarang.run(st.stokMilli, st.nilaiMicro, st.avgMicro, idBarang, idWarung);
  }

  const updBmDetail = db.prepare(`
    UPDATE detail_barang_masuk
    SET harga_beli_satuan_micro = ?,
        modal_rata_rata_sebelum_micro = ?,
        modal_rata_rata_sesudah_micro = ?
    WHERE id_detail_masuk = ?
  `);
  for (const u of sim.bmDetailUpdates) {
    updBmDetail.run(
      u.harga_beli_satuan_micro,
      u.modal_rata_rata_sebelum_micro,
      u.modal_rata_rata_sesudah_micro,
      u.id_detail_masuk
    );
  }

  const updBkDetail = db.prepare(`
    UPDATE detail_barang_keluar
    SET harga_modal_satuan_micro = ?,
        subtotal_hpp_micro = ?,
        laba_kotor_micro = ?
    WHERE id_detail_keluar = ?
  `);
  for (const u of sim.bkDetailUpdates) {
    updBkDetail.run(
      u.harga_modal_satuan_micro,
      u.subtotal_hpp_micro,
      u.laba_kotor_micro,
      u.id_detail_keluar
    );
  }

  const updBkHeader = db.prepare(`
    UPDATE barang_keluar
    SET total_penjualan_micro = ?,
        total_hpp_micro = ?,
        laba_kotor_micro = ?
    WHERE id_barang_keluar = ? AND id_warung = ?
  `);
  for (const u of sim.bkHeaderUpdates) {
    updBkHeader.run(
      u.total_penjualan_micro,
      u.total_hpp_micro,
      u.laba_kotor_micro,
      u.id_barang_keluar,
      idWarung
    );
  }

  const updPs = db.prepare(`
    UPDATE penyesuaian_stok
    SET stok_sebelum_milli = ?,
        stok_aktual_milli = ?,
        harga_modal_satuan_micro = ?,
        nilai_selisih_micro = ?
    WHERE id_penyesuaian = ? AND id_warung = ?
  `);
  for (const u of sim.psUpdates) {
    updPs.run(
      u.stok_sebelum_milli,
      u.stok_aktual_milli,
      u.harga_modal_satuan_micro,
      u.nilai_selisih_micro,
      u.id_penyesuaian,
      idWarung
    );
  }

  if (recordAuditIdKoreksi && sim.hppChanges.length > 0) {
    const insAudit = db.prepare(`
      INSERT INTO audit_hpp_changes (
        id_warung, id_koreksi, jenis_transaksi_terdampak, id_transaksi_terdampak,
        id_barang, hpp_sebelum_micro, hpp_sesudah_micro, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const now = new Date().toISOString();
    for (const c of sim.hppChanges) {
      insAudit.run(
        idWarung,
        recordAuditIdKoreksi,
        c.jenis_transaksi_terdampak,
        c.id_transaksi_terdampak,
        c.id_barang,
        c.hpp_sebelum_micro,
        c.hpp_sesudah_micro,
        now
      );
    }
  }

  return sim;
}
