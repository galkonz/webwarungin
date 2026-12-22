import { api } from '../api.js';
import {
  esc,
  formatDateTimeWib,
  formatRp,
  generateIdempotencyKey,
  JENIS_TRANSAKSI_LABEL,
} from '../format.js';
import { emptyStateHtml, HERO_GRID_DECOR, ICONS } from '../icons.js';
import { animateCurrency, flashValue, listSkeletonHtml, setButtonLoading } from '../motion.js';

const ACTIONS = [
  {
    id: 'pemasukan_lainnya',
    label: 'Pemasukan Lainnya',
    desc: 'Pendapatan di luar penjualan barang',
    icon: ICONS.trendUp,
    tone: 'emerald',
    cashSign: 1,
    profitSign: 1,
    out: false,
  },
  {
    id: 'pengeluaran_operasional',
    label: 'Pengeluaran Operasional',
    desc: 'Listrik, transport, kebersihan, perlengkapan',
    icon: ICONS.wallet,
    tone: 'rose',
    cashSign: -1,
    profitSign: -1,
    out: true,
  },
  {
    id: 'pengambilan_pribadi',
    label: 'Pengambilan Pribadi',
    desc: 'Ambil uang usaha untuk pribadi (bukan biaya)',
    icon: ICONS.userMinus,
    tone: 'amber',
    cashSign: -1,
    profitSign: 0,
    out: true,
  },
  {
    id: 'tambahan_modal',
    label: 'Tambahan Modal',
    desc: 'Setor uang pribadi ke kas (bukan pendapatan)',
    icon: ICONS.plusCircle,
    tone: 'teal',
    cashSign: 1,
    profitSign: 0,
    out: false,
  },
];

export async function renderKeuanganView(container, ctx) {
  let info = { saldo_kas: 0, kas_masuk_hari_ini: 0, kas_keluar_hari_ini: 0, transaksi_hari_ini: [] };
  let selectedType = null;
  let idempKey = generateIdempotencyKey();

  async function load() {
    info = await api.get('/api/keuangan');
    paint();
  }

  function paint() {
    const activeAction = ACTIONS.find((a) => a.id === selectedType) || null;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Keuangan</h1>
          <p class="page-subtitle">Catat transaksi kas di luar pembelian dan penjualan barang.</p>
        </div>
      </div>

      <div class="card-hero mb-3 stagger" style="--i:0">
        ${HERO_GRID_DECOR}
        <div class="hero-content">
          <div class="hero-label"><span class="hero-label-dot" aria-hidden="true"></span>Saldo Kas Saat Ini</div>
          <div class="hero-value tabular" id="keu-saldo">${esc(formatRp(info.saldo_kas))}</div>
        </div>
      </div>

      <div class="grid-2 mb-3">
        <div class="stat-card spotlight-card stagger" style="--i:1">
          <div class="stat-top"><span class="stat-label">Kas Masuk Hari Ini</span><span class="stat-icon emerald">${ICONS.inbox}</span></div>
          <div class="stat-value pos tabular" id="keu-masuk">${esc(formatRp(info.kas_masuk_hari_ini))}</div>
        </div>
        <div class="stat-card spotlight-card stagger" style="--i:2">
          <div class="stat-top"><span class="stat-label">Kas Keluar Hari Ini</span><span class="stat-icon rose">${ICONS.outbox}</span></div>
          <div class="stat-value ${info.kas_keluar_hari_ini > 0 ? 'neg' : ''} tabular" id="keu-keluar">${esc(formatRp(info.kas_keluar_hari_ini))}</div>
        </div>
      </div>

      <div class="card spotlight-card stagger" style="--i:3">
        <div class="card-title">Pilih Jenis Transaksi Keuangan</div>
        <div class="grid-2">
          ${ACTIONS.map(
            (a) => `
            <button type="button" class="keu-action-btn ${a.out ? 'out' : ''} ${selectedType === a.id ? 'active' : ''}" data-type="${a.id}">
              <span class="stat-icon ${a.tone}" aria-hidden="true">${a.icon}</span>
              <strong>${esc(a.label)}</strong>
              <span>${esc(a.desc)}</span>
            </button>
          `
          ).join('')}
        </div>

        ${
          activeAction
            ? `
              <form id="form-keuangan" class="card mt-3 expand-in" style="background:var(--surface-alt); box-shadow:none;">
                <div class="row-between mb-2">
                  <strong>Form ${esc(activeAction.label)}</strong>
                  <button type="button" class="btn btn-sm btn-secondary" id="keu-close">Tutup</button>
                </div>
                <div id="keu-err" class="alert alert-danger hidden"></div>
                <div class="form-group">
                  <label class="form-label" for="keu-nom">Nominal Transaksi (Rp) *</label>
                  <input class="input tabular" type="number" id="keu-nom" min="1" step="any" placeholder="Contoh: 20000" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="keu-ket">Keterangan *</label>
                  <input class="input" id="keu-ket" placeholder="Jelaskan transaksi ini..." required>
                </div>
                <div class="calc-box mb-3" id="keu-preview"></div>
                <button type="submit" class="btn btn-primary btn-block magnetic-btn" id="keu-save">Simpan ${esc(activeAction.label)}</button>
              </form>
            `
            : ''
        }
      </div>

      <div class="card spotlight-card stagger" style="--i:4">
        <div class="card-title">Transaksi Keuangan Hari Ini</div>
        ${
          info.transaksi_hari_ini.length === 0
            ? emptyStateHtml({
                icon: 'wallet',
                title: 'Belum ada transaksi hari ini',
                desc: 'Pilih salah satu dari 4 tombol di atas untuk mencatat pemasukan, biaya, prive, atau tambahan modal.',
              })
            : `<div class="item-list">${info.transaksi_hari_ini
                .map((t) => {
                  const isOut = t.jenis_transaksi === 'pengeluaran_operasional' || t.jenis_transaksi === 'pengambilan_pribadi';
                  return `
                    <div class="item-row ${t.status_transaksi === 'dibatalkan' ? 'inactive' : ''}">
                      <div class="item-main">
                        <div class="item-name">${esc(JENIS_TRANSAKSI_LABEL[t.jenis_transaksi] || t.jenis_transaksi)} ${t.status_transaksi === 'dibatalkan' ? '<span class="badge badge-red">Dibatalkan</span>' : ''}</div>
                        <div class="item-meta">
                          <span>${esc(t.keterangan)}</span>
                          <span>${esc(formatDateTimeWib(t.tanggal_transaksi))}</span>
                        </div>
                      </div>
                      <strong class="tabular ${isOut ? 'text-danger' : 'text-green'}">${isOut ? '-' : '+'}${esc(formatRp(t.nominal))}</strong>
                    </div>
                  `;
                })
                .join('')}</div>`
        }
      </div>
    `;

    animateCurrency(container.querySelector('#keu-saldo'), 'saldo_kas', info.saldo_kas, { duration: 560 });
    animateCurrency(container.querySelector('#keu-masuk'), 'keu_masuk', info.kas_masuk_hari_ini, { duration: 480 });
    animateCurrency(container.querySelector('#keu-keluar'), 'keu_keluar', info.kas_keluar_hari_ini, { duration: 480 });

    container.querySelectorAll('[data-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedType = selectedType === btn.dataset.type ? null : btn.dataset.type;
        idempKey = generateIdempotencyKey();
        paint();
      });
    });

    if (activeAction) {
      const nomEl = container.querySelector('#keu-nom');
      const prevEl = container.querySelector('#keu-preview');
      const saveBtn = container.querySelector('#keu-save');

      const updatePrev = ({ flash = false } = {}) => {
        const nom = Number(nomEl.value || 0);
        const cashDelta = nom * activeAction.cashSign;
        const profitDelta = nom * activeAction.profitSign;
        const cashAfter = Number(info.saldo_kas) + cashDelta;
        const over = cashAfter < 0;
        prevEl.innerHTML = `
          <div class="calc-line"><span>Perubahan Saldo Kas</span><strong class="tabular ${cashDelta < 0 ? 'text-danger' : 'text-green'}">${cashDelta >= 0 ? '+' : ''}${esc(formatRp(cashDelta))}</strong></div>
          <div class="calc-line"><span>Perubahan Laba Bersih</span><strong class="tabular ${profitDelta < 0 ? 'text-danger' : profitDelta > 0 ? 'text-green' : ''}">${profitDelta === 0 ? 'Tidak berubah (Rp0)' : `${profitDelta > 0 ? '+' : ''}${esc(formatRp(profitDelta))}`}</strong></div>
          <div class="calc-line total"><span>Saldo Kas Setelah Transaksi</span><strong class="tabular ${over ? 'text-danger' : 'text-green'}" id="keu-prev-after">${esc(formatRp(cashAfter))}</strong></div>
        `;
        if (flash) flashValue(prevEl.querySelector('#keu-prev-after'));
        saveBtn.disabled = over;
      };
      nomEl.addEventListener('input', () => updatePrev({ flash: true }));
      updatePrev();

      container.querySelector('#keu-close').addEventListener('click', () => {
        selectedType = null;
        paint();
      });

      container.querySelector('#form-keuangan').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = container.querySelector('#keu-err');
        errEl.classList.add('hidden');
        setButtonLoading(saveBtn, true, 'Menyimpan transaksi...');
        try {
          const res = await api.post(
            '/api/keuangan',
            {
              jenis_transaksi: activeAction.id,
              nominal: nomEl.value,
              keterangan: container.querySelector('#keu-ket').value.trim(),
            },
            { idempotencyKey: idempKey }
          );
          ctx.toast(res.message, 'success');
          selectedType = null;
          idempKey = generateIdempotencyKey();
          await load();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden', 'shake');
          void errEl.offsetWidth;
          errEl.classList.add('shake');
          setButtonLoading(saveBtn, false);
        }
      });
    }
  }

  container.innerHTML = listSkeletonHtml(4);
  try {
    await load();
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
  }
}
