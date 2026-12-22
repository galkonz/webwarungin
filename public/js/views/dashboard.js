import { api } from '../api.js';
import { renderLineChart } from '../chart.js';
import { esc, formatDateWib, formatRp } from '../format.js';
import { HERO_GRID_DECOR, ICONS } from '../icons.js';
import { animateCurrency, dashboardSkeletonHtml } from '../motion.js';

export async function renderDashboardView(container, ctx) {
  let days = 7;
  let metric = 'penjualan';
  let latestData = null;
  let hasMounted = false;

  container.innerHTML = dashboardSkeletonHtml();

  async function load({ chartOnly = false } = {}) {
    try {
      latestData = await api.get(`/api/dashboard?days=${days}`);
      ctx.updateNotifBadge(latestData.notifikasi_belum_dibaca);
      ctx.updateWarungNameUi(latestData.warung.nama_warung);
      if (chartOnly && hasMounted) {
        container.querySelectorAll('[data-days]').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.days) === days);
        });
        renderLineChart(container.querySelector('#dash-chart'), latestData.grafik, metric);
      } else {
        paint();
        hasMounted = true;
      }
    } catch (err) {
      container.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
    }
  }

  function paint() {
    const d = latestData;
    const warnHtml = d.peringatan_akurasi?.hasWarning
      ? `<div class="alert alert-warning stagger" style="--i:0">${d.peringatan_akurasi.messages.map((m) => `<div>${esc(m)}</div>`).join('')}</div>`
      : '';

    const labaHariClass = d.hari_ini.laba_bersih < 0 ? 'neg' : d.hari_ini.laba_bersih > 0 ? 'pos' : '';
    const labaBulanClass = d.bulan_ini.laba_bersih < 0 ? 'neg' : d.bulan_ini.laba_bersih > 0 ? 'pos' : '';

    container.innerHTML = `
      <div class="bento-dash">
        ${warnHtml}

        <!-- Hero Saldo Kas -->
        <div class="card-hero stagger" style="--i:1">
          ${HERO_GRID_DECOR}
          <div class="hero-content">
            <div class="hero-label">
              <span class="hero-label-dot" aria-hidden="true"></span>
              Saldo Kas Usaha Saat Ini
            </div>
            <div class="hero-value tabular" id="dash-saldo">${esc(formatRp(d.saldo_kas))}</div>
            <div class="hero-meta">
              <span class="hero-chip">${ICONS.calendar} ${esc(formatDateWib(d.tanggal_wib))} (WIB)</span>
              <span class="hero-chip">Nilai Persediaan: <span class="tabular">${esc(formatRp(d.nilai_persediaan))}</span></span>
            </div>
          </div>
        </div>

        <!-- 4 KPI Bento Cards -->
        <div class="grid-4">
          <div class="stat-card spotlight-card stagger" style="--i:2">
            <div class="stat-top">
              <span class="stat-label">Penjualan Hari Ini</span>
              <span class="stat-icon emerald" aria-hidden="true">${ICONS.cart}</span>
            </div>
            <div class="stat-value pos tabular" id="dash-jual-hari">${esc(formatRp(d.hari_ini.penjualan))}</div>
          </div>

          <div class="stat-card spotlight-card stagger" style="--i:3">
            <div class="stat-top">
              <span class="stat-label">Laba Bersih Hari Ini</span>
              <span class="stat-icon teal" aria-hidden="true">${d.hari_ini.laba_bersih < 0 ? ICONS.trendDown : ICONS.trendUp}</span>
            </div>
            <div class="stat-value ${labaHariClass} tabular" id="dash-laba-hari">${esc(formatRp(d.hari_ini.laba_bersih))}</div>
          </div>

          <div class="stat-card spotlight-card stagger" style="--i:4">
            <div class="stat-top">
              <span class="stat-label">Kas Keluar Hari Ini</span>
              <span class="stat-icon rose" aria-hidden="true">${ICONS.outbox}</span>
            </div>
            <div class="stat-value ${d.hari_ini.kas_keluar > 0 ? 'neg' : ''} tabular" id="dash-keluar-hari">${esc(formatRp(d.hari_ini.kas_keluar))}</div>
          </div>

          <button type="button" class="stat-card spotlight-card hover-lift clickable stagger" id="card-stok-peringatan" style="--i:5">
            <div class="stat-top">
              <span class="stat-label">Stok Menipis / Habis</span>
              <span class="stat-icon ${d.stok_peringatan.total > 0 ? 'amber' : 'emerald'}" aria-hidden="true">${d.stok_peringatan.total > 0 ? ICONS.alertTriangle : ICONS.checkCircle}</span>
            </div>
            <div class="stat-value ${d.stok_peringatan.total > 0 ? 'warn' : 'pos'} tabular">${d.stok_peringatan.total} jenis</div>
            <div class="stat-hint">Pantau Stok ${ICONS.arrowRight}</div>
          </button>
        </div>

        <!-- Bento Mid: Laba Bulan Ini + Akses Cepat -->
        <div class="bento-mid">
          <div class="card spotlight-card stagger" style="--i:6; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;">
            <div>
              <div class="stat-label">Laba Bersih Bulan Ini (${esc(d.bulan_wib)})</div>
              <div class="stat-value ${labaBulanClass} tabular" id="dash-laba-bulan" style="font-size:24px; margin-top:4px;">${esc(formatRp(d.bulan_ini.laba_bersih))}</div>
              <div class="text-sm text-muted tabular mt-2">Penjualan bulan ini: <strong>${esc(formatRp(d.bulan_ini.penjualan))}</strong></div>
            </div>
            <span class="stat-icon ${d.bulan_ini.laba_bersih < 0 ? 'rose' : 'emerald'}" style="width:46px;height:46px;border-radius:15px;" aria-hidden="true">${d.bulan_ini.laba_bersih < 0 ? ICONS.trendDown : ICONS.trendUp}</span>
          </div>

          <div class="quick-actions stagger" style="--i:7; align-self:stretch;">
            <button type="button" class="qa-btn secondary magnetic-btn" id="qa-masuk">
              ${ICONS.inbox}
              <span>Barang Masuk</span>
            </button>
            <button type="button" class="qa-btn primary magnetic-btn" id="qa-keluar">
              ${ICONS.outbox}
              <span>Barang Keluar</span>
            </button>
          </div>
        </div>

        <!-- Grafik Perkembangan Usaha -->
        <div class="card spotlight-card stagger" style="--i:8">
          <div class="chart-header">
            <h2 class="card-title" style="margin:0">Grafik Perkembangan Usaha</h2>
            <div class="row-flex">
              <div class="seg-group">
                <button type="button" class="seg-btn ${metric === 'penjualan' ? 'active' : ''}" data-metric="penjualan">Penjualan</button>
                <button type="button" class="seg-btn ${metric === 'laba_bersih' ? 'active' : ''}" data-metric="laba_bersih">Laba Bersih</button>
              </div>
              <div class="seg-group">
                <button type="button" class="seg-btn ${days === 7 ? 'active' : ''}" data-days="7">7 Hari</button>
                <button type="button" class="seg-btn ${days === 14 ? 'active' : ''}" data-days="14">14 Hari</button>
                <button type="button" class="seg-btn ${days === 30 ? 'active' : ''}" data-days="30">30 Hari</button>
              </div>
            </div>
          </div>
          <div id="dash-chart"></div>
        </div>
      </div>
    `;

    // Animated counters bergerak halus dari nilai sebelumnya (saat transaksi berubah)
    animateCurrency(container.querySelector('#dash-saldo'), 'saldo_kas', d.saldo_kas, { duration: 600 });
    animateCurrency(container.querySelector('#dash-jual-hari'), 'jual_hari', d.hari_ini.penjualan, { duration: 500 });
    animateCurrency(container.querySelector('#dash-laba-hari'), 'laba_hari', d.hari_ini.laba_bersih, { duration: 520 });
    animateCurrency(container.querySelector('#dash-keluar-hari'), 'keluar_hari', d.hari_ini.kas_keluar, { duration: 500 });
    animateCurrency(container.querySelector('#dash-laba-bulan'), 'laba_bulan', d.bulan_ini.laba_bersih, { duration: 560 });

    container.querySelector('#card-stok-peringatan').addEventListener('click', () => ctx.navigate('pantau-stok'));
    container.querySelector('#qa-masuk').addEventListener('click', () => ctx.navigate('barang-masuk'));
    container.querySelector('#qa-keluar').addEventListener('click', () => ctx.navigate('barang-keluar'));

    // Switching metric only re-renders chart (no re-animating KPI numbers or cards)
    container.querySelectorAll('[data-metric]').forEach((btn) => {
      btn.addEventListener('click', () => {
        metric = btn.dataset.metric;
        container.querySelectorAll('[data-metric]').forEach((b) => {
          b.classList.toggle('active', b.dataset.metric === metric);
        });
        renderLineChart(container.querySelector('#dash-chart'), latestData.grafik, metric);
      });
    });

    container.querySelectorAll('[data-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        days = Number(btn.dataset.days);
        load({ chartOnly: true });
      });
    });

    renderLineChart(container.querySelector('#dash-chart'), d.grafik, metric);
  }

  await load();
}
