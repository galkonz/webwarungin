import { api } from '../api.js';
import { isCrossOriginApi, isStaticPagesWithoutBackend, resolveApiUrl } from '../config.js';
import { esc, firstOfMonthWib, formatQty, formatRp, todayWibDateKey } from '../format.js';
import { emptyStateHtml, ICONS } from '../icons.js';
import { animateCurrency, listSkeletonHtml, setButtonLoading } from '../motion.js';

export async function renderLaporanView(container, ctx) {
  let activeTab = 'laba-rugi'; // 'laba-rugi' | 'arus-kas' | 'persediaan'
  let startDate = firstOfMonthWib();
  let endDate = todayWibDateKey();
  let report = null;

  async function load() {
    const bodyEl = container.querySelector('#lp-body');
    const btn = container.querySelector('#lp-apply');
    if (bodyEl && !report) bodyEl.innerHTML = listSkeletonHtml(4);
    if (btn) setButtonLoading(btn, true, 'Memuat...');
    try {
      const qs = new URLSearchParams({ start: startDate, end: endDate });
      report = await api.get(`/api/laporan?${qs.toString()}`);
      paintBody();
    } catch (err) {
      ctx.toast(err.message, 'error');
    } finally {
      if (btn) setButtonLoading(btn, false, 'Tampilkan Laporan');
    }
  }

  function paintShell() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Laporan Keuangan</h1>
          <p class="page-subtitle">Pilih rentang tanggal secara bebas untuk melihat dan mengekspor laporan dalam PDF atau Excel.</p>
        </div>
      </div>

      <div class="card spotlight-card">
        <div class="form-row form-row-3" style="align-items:end">
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label" for="lp-start">Tanggal Awal</label>
            <input class="input" type="date" id="lp-start" value="${esc(startDate)}">
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label" for="lp-end">Tanggal Akhir</label>
            <input class="input" type="date" id="lp-end" value="${esc(endDate)}">
          </div>
          <button type="button" class="btn btn-primary magnetic-btn" id="lp-apply">Tampilkan Laporan</button>
        </div>
      </div>

      <div class="tabs mt-3">
        <button type="button" class="tab-btn ${activeTab === 'laba-rugi' ? 'active' : ''}" data-tab="laba-rugi">Laba Rugi</button>
        <button type="button" class="tab-btn ${activeTab === 'arus-kas' ? 'active' : ''}" data-tab="arus-kas">Arus Kas</button>
        <button type="button" class="tab-btn ${activeTab === 'persediaan' ? 'active' : ''}" data-tab="persediaan">Persediaan</button>
      </div>

      <div id="lp-body"></div>
    `;

    container.querySelector('#lp-apply').addEventListener('click', () => {
      startDate = container.querySelector('#lp-start').value;
      endDate = container.querySelector('#lp-end').value;
      if (!startDate || !endDate) return ctx.toast('Pilih tanggal awal dan akhir.', 'error');
      if (startDate > endDate) return ctx.toast('Tanggal awal tidak boleh lebih besar dari tanggal akhir.', 'error');
      load();
    });

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        paintShell();
        paintBody();
      });
    });
  }

  async function downloadExport(format) {
    if (!navigator.onLine) {
      return ctx.toast('Tidak ada koneksi internet untuk mengunduh laporan.', 'error');
    }
    if (isStaticPagesWithoutBackend()) {
      return ctx.toast(
        'Backend API Warungin belum terhubung. Isi apiBaseUrl di public/js/config.js.',
        'error'
      );
    }
    const qs = new URLSearchParams({
      type: activeTab,
      format,
      start: startDate,
      end: endDate,
    });
    const url = resolveApiUrl(`/api/laporan/export?${qs.toString()}`);
    try {
      const res = await fetch(url, {
        credentials: isCrossOriginApi() ? 'include' : 'same-origin',
      });
      if (!res.ok) {
        let msg = `Gagal mengunduh laporan (${res.status}).`;
        try {
          const data = await res.json();
          if (data.error) msg = data.error;
        } catch { /* non-JSON error */ }
        return ctx.toast(msg, 'error');
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = `warungin-${activeTab}-${startDate}-${endDate}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
      ctx.toast(`Laporan ${format.toUpperCase()} berhasil diunduh.`, 'success');
    } catch {
      ctx.toast('Gagal terhubung ke server untuk mengunduh laporan.', 'error');
    }
  }

  function paintBody() {
    const el = container.querySelector('#lp-body');
    if (!el || !report) return;

    const warnHtml = report.peringatan_akurasi?.hasWarning
      ? `<div class="alert alert-warning">${report.peringatan_akurasi.messages.map((m) => `<div>${esc(m)}</div>`).join('')}</div>`
      : '';

    const exportBar = `
      <div class="row-between mb-3">
        <div class="text-sm text-muted">Periode: <strong>${esc(report.periode.start)}</strong> s.d. <strong>${esc(report.periode.end)}</strong></div>
        <div class="row-flex">
          <button type="button" class="btn btn-sm btn-secondary" id="lp-exp-pdf">${ICONS.download}<span>PDF</span></button>
          <button type="button" class="btn btn-sm btn-soft" id="lp-exp-xlsx">${ICONS.download}<span>Excel (.xlsx)</span></button>
        </div>
      </div>
    `;

    let summaryStrip = '';
    let tableHtml = '';

    if (activeTab === 'laba-rugi') {
      const lr = report.laba_rugi;
      summaryStrip = `
        <div class="grid-2 mb-3">
          <div class="stat-card spotlight-card stagger" style="--i:0">
            <div class="stat-top"><span class="stat-label">Total Penjualan</span><span class="stat-icon emerald">${ICONS.cart}</span></div>
            <div class="stat-value pos tabular" id="lp-sum-1">${esc(formatRp(lr.total_penjualan))}</div>
          </div>
          <div class="stat-card spotlight-card stagger" style="--i:1">
            <div class="stat-top"><span class="stat-label">Laba Bersih</span><span class="stat-icon ${lr.laba_bersih < 0 ? 'rose' : 'teal'}">${lr.laba_bersih < 0 ? ICONS.trendDown : ICONS.trendUp}</span></div>
            <div class="stat-value ${lr.laba_bersih < 0 ? 'neg' : 'pos'} tabular" id="lp-sum-2">${esc(formatRp(lr.laba_bersih))}</div>
          </div>
        </div>
      `;
      tableHtml = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Komponen</th><th class="num">Nominal</th></tr></thead>
            <tbody>
              <tr><td>Total Penjualan</td><td class="num">${esc(formatRp(lr.total_penjualan))}</td></tr>
              <tr><td>Harga Pokok Penjualan (HPP)</td><td class="num text-danger">${esc(formatRp(-lr.total_hpp))}</td></tr>
              <tr class="subtotal-row"><td>Laba Kotor</td><td class="num">${esc(formatRp(lr.laba_kotor))}</td></tr>
              <tr><td>Pemasukan Lainnya</td><td class="num text-green">${esc(formatRp(lr.pemasukan_lainnya))}</td></tr>
              <tr><td>Keuntungan Penyesuaian Persediaan</td><td class="num text-green">${esc(formatRp(lr.keuntungan_penyesuaian))}</td></tr>
              <tr><td>Pengeluaran Operasional</td><td class="num text-danger">${esc(formatRp(-lr.pengeluaran_operasional))}</td></tr>
              <tr><td>Kerugian Persediaan (Rusak / Hilang)</td><td class="num text-danger">${esc(formatRp(-lr.kerugian_persediaan))}</td></tr>
              <tr class="total-row"><td>Laba Bersih</td><td class="num ${lr.laba_bersih < 0 ? 'text-danger' : ''}">${esc(formatRp(lr.laba_bersih))}</td></tr>
            </tbody>
          </table>
        </div>
        <p class="form-hint mt-2">Pembelian persediaan, tambahan modal, dan pengambilan pribadi tidak dimasukkan ke Laporan Laba Rugi.</p>
      `;
    } else if (activeTab === 'arus-kas') {
      const ak = report.arus_kas;
      summaryStrip = `
        <div class="grid-2 mb-3">
          <div class="stat-card spotlight-card stagger" style="--i:0">
            <div class="stat-top"><span class="stat-label">Total Kas Masuk</span><span class="stat-icon emerald">${ICONS.inbox}</span></div>
            <div class="stat-value pos tabular" id="lp-sum-1">${esc(formatRp(ak.total_kas_masuk))}</div>
          </div>
          <div class="stat-card spotlight-card stagger" style="--i:1">
            <div class="stat-top"><span class="stat-label">Saldo Kas Akhir</span><span class="stat-icon teal">${ICONS.wallet}</span></div>
            <div class="stat-value tabular" id="lp-sum-2">${esc(formatRp(ak.saldo_kas_akhir))}</div>
          </div>
        </div>
      `;
      tableHtml = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Komponen Arus Kas</th><th class="num">Nominal</th></tr></thead>
            <tbody>
              <tr class="subtotal-row"><td>Saldo Kas Awal Periode</td><td class="num">${esc(formatRp(ak.saldo_kas_awal))}</td></tr>
              <tr><td>Penerimaan dari Penjualan</td><td class="num text-green">${esc(formatRp(ak.penerimaan_penjualan))}</td></tr>
              <tr><td>Pemasukan Lainnya</td><td class="num text-green">${esc(formatRp(ak.pemasukan_lainnya))}</td></tr>
              <tr><td>Tambahan Modal</td><td class="num text-green">${esc(formatRp(ak.tambahan_modal))}</td></tr>
              <tr class="subtotal-row"><td>Total Kas Masuk</td><td class="num text-green">${esc(formatRp(ak.total_kas_masuk))}</td></tr>
              <tr><td>Pengeluaran Pembelian Barang</td><td class="num text-danger">${esc(formatRp(-ak.pembelian_barang))}</td></tr>
              <tr><td>Pengeluaran Operasional</td><td class="num text-danger">${esc(formatRp(-ak.pengeluaran_operasional))}</td></tr>
              <tr><td>Pengambilan Pribadi</td><td class="num text-danger">${esc(formatRp(-ak.pengambilan_pribadi))}</td></tr>
              <tr class="subtotal-row"><td>Total Kas Keluar</td><td class="num text-danger">${esc(formatRp(-ak.total_kas_keluar))}</td></tr>
              <tr class="subtotal-row"><td>Perubahan Kas Bersih</td><td class="num">${esc(formatRp(ak.perubahan_kas_bersih))}</td></tr>
              <tr class="total-row"><td>Saldo Kas Akhir Periode</td><td class="num">${esc(formatRp(ak.saldo_kas_akhir))}</td></tr>
            </tbody>
          </table>
        </div>
      `;
    } else {
      const p = report.persediaan;
      summaryStrip = `
        <div class="grid-2 mb-3">
          <div class="stat-card spotlight-card stagger" style="--i:0">
            <div class="stat-top"><span class="stat-label">Jenis Barang</span><span class="stat-icon slate">${ICONS.box}</span></div>
            <div class="stat-value tabular">${p.items.length}</div>
          </div>
          <div class="stat-card spotlight-card stagger" style="--i:1">
            <div class="stat-top"><span class="stat-label">Nilai Persediaan Akhir</span><span class="stat-icon emerald">${ICONS.stock}</span></div>
            <div class="stat-value pos tabular" id="lp-sum-2">${esc(formatRp(p.total_nilai_persediaan))}</div>
          </div>
        </div>
      `;
      tableHtml = p.items.length === 0
        ? emptyStateHtml({
            icon: 'report',
            title: 'Belum ada laporan pada periode yang dipilih',
            desc: 'Tidak ditemukan data persediaan untuk rentang tanggal ini.',
          })
        : `
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nama Barang</th>
                  <th>Satuan</th>
                  <th class="num">Awal</th>
                  <th class="num">Masuk</th>
                  <th class="num">Keluar</th>
                  <th class="num">Penyesuaian</th>
                  <th class="num">Akhir</th>
                  <th class="num">Modal Rata²</th>
                  <th class="num">Nilai Akhir</th>
                </tr>
              </thead>
              <tbody>
                ${p.items
                  .map(
                    (it) => `
                    <tr>
                      <td><strong>${esc(it.nama_barang)}</strong></td>
                      <td>${esc(it.satuan)}</td>
                      <td class="num">${esc(formatQty(it.stok_awal))}</td>
                      <td class="num">${esc(formatQty(it.barang_masuk))}</td>
                      <td class="num">${esc(formatQty(it.barang_keluar))}</td>
                      <td class="num">${esc(formatQty(it.penyesuaian_stok))}</td>
                      <td class="num"><strong>${esc(formatQty(it.stok_akhir))}</strong></td>
                      <td class="num">${esc(formatRp(it.harga_modal_rata_rata, { showDecimals: true }))}</td>
                      <td class="num"><strong>${esc(formatRp(it.nilai_persediaan))}</strong></td>
                    </tr>
                  `
                  )
                  .join('')}
                <tr class="total-row">
                  <td colspan="8">Total Nilai Persediaan Akhir</td>
                  <td class="num">${esc(formatRp(p.total_nilai_persediaan))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="form-hint mt-2">Metode penilaian persediaan: Moving Average (Rata-Rata Bergerak).</p>
        `;
    }

    el.innerHTML = `${warnHtml}${summaryStrip}<div class="card spotlight-card expand-in">${exportBar}${tableHtml}</div>`;

    if (activeTab === 'laba-rugi') {
      animateCurrency(el.querySelector('#lp-sum-1'), 'lp_lr_jual', report.laba_rugi.total_penjualan, { duration: 480 });
      animateCurrency(el.querySelector('#lp-sum-2'), 'lp_lr_laba', report.laba_rugi.laba_bersih, { duration: 540 });
    } else if (activeTab === 'arus-kas') {
      animateCurrency(el.querySelector('#lp-sum-1'), 'lp_ak_in', report.arus_kas.total_kas_masuk, { duration: 480 });
      animateCurrency(el.querySelector('#lp-sum-2'), 'lp_ak_end', report.arus_kas.saldo_kas_akhir, { duration: 540 });
    } else {
      animateCurrency(el.querySelector('#lp-sum-2'), 'lp_ps_val', report.persediaan.total_nilai_persediaan, { duration: 540 });
    }

    el.querySelector('#lp-exp-pdf').addEventListener('click', () => downloadExport('pdf'));
    el.querySelector('#lp-exp-xlsx').addEventListener('click', () => downloadExport('xlsx'));
  }

  paintShell();
  await load();
}
