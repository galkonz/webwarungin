import { api } from '../api.js';
import {
  esc,
  formatDateTimeWib,
  formatQty,
  formatRp,
  JENIS_TRANSAKSI_LABEL,
  KATEGORI_PENYESUAIAN_LABEL,
} from '../format.js';
import { emptyStateHtml, ICONS } from '../icons.js';
import { listSkeletonHtml, setButtonLoading } from '../motion.js';

export async function renderRiwayatView(container, ctx) {
  const filters = { q: '', jenis: 'all', start: '', end: '', status: 'all' };
  let data = { ringkasan: { total_transaksi: 0, total_kas_masuk: 0, total_kas_keluar: 0 }, items: [] };

  async function load() {
    const el = container.querySelector('#rw-list');
    if (el && data.items.length === 0) el.innerHTML = listSkeletonHtml(4);
    try {
      const qs = new URLSearchParams();
      if (filters.q) qs.set('q', filters.q);
      if (filters.jenis !== 'all') qs.set('jenis', filters.jenis);
      if (filters.status !== 'all') qs.set('status', filters.status);
      if (filters.start) qs.set('start', filters.start);
      if (filters.end) qs.set('end', filters.end);
      data = await api.get(`/api/transaksi?${qs.toString()}`);
      paintSummary();
      paintList();
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  function paintShell() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Riwayat Transaksi</h1>
          <p class="page-subtitle">Seluruh transaksi tercatat lengkap dengan filter, detail, dan koreksi transaksi berjejak audit.</p>
        </div>
      </div>

      <div class="card spotlight-card">
        <div class="form-row form-row-2 mb-2">
          <input class="input" id="rw-q" placeholder="Cari nomor transaksi atau ringkasan..." value="${esc(filters.q)}">
          <select class="select" id="rw-jenis">
            <option value="all">Semua Jenis Transaksi</option>
            ${Object.entries(JENIS_TRANSAKSI_LABEL)
              .map(([k, v]) => `<option value="${k}" ${filters.jenis === k ? 'selected' : ''}>${esc(v)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-row form-row-3 mb-2">
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label" for="rw-start">Dari Tanggal</label>
            <input class="input" type="date" id="rw-start" value="${esc(filters.start)}">
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label" for="rw-end">Sampai Tanggal</label>
            <input class="input" type="date" id="rw-end" value="${esc(filters.end)}">
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label" for="rw-status">Status</label>
            <select class="select" id="rw-status">
              <option value="all">Semua Status</option>
              <option value="aktif" ${filters.status === 'aktif' ? 'selected' : ''}>Aktif</option>
              <option value="dibatalkan" ${filters.status === 'dibatalkan' ? 'selected' : ''}>Dibatalkan</option>
            </select>
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" id="rw-reset">Reset Filter</button>
      </div>

      <div class="grid-2 mb-3 mt-3" id="rw-summary"></div>

      <div class="card spotlight-card">
        <div id="rw-list"></div>
      </div>
    `;

    let t = null;
    container.querySelector('#rw-q').addEventListener('input', (e) => {
      filters.q = e.target.value;
      clearTimeout(t);
      t = setTimeout(load, 220);
    });
    ['#rw-jenis', '#rw-start', '#rw-end', '#rw-status'].forEach((sel) => {
      container.querySelector(sel).addEventListener('change', (e) => {
        if (sel === '#rw-jenis') filters.jenis = e.target.value;
        if (sel === '#rw-start') filters.start = e.target.value;
        if (sel === '#rw-end') filters.end = e.target.value;
        if (sel === '#rw-status') filters.status = e.target.value;
        load();
      });
    });
    container.querySelector('#rw-reset').addEventListener('click', () => {
      filters.q = '';
      filters.jenis = 'all';
      filters.start = '';
      filters.end = '';
      filters.status = 'all';
      paintShell();
      load();
    });
  }

  function paintSummary() {
    const el = container.querySelector('#rw-summary');
    if (!el) return;
    el.innerHTML = `
      <div class="stat-card spotlight-card">
        <div class="stat-top"><span class="stat-label">Total Kas Masuk (Sesuai Filter)</span><span class="stat-icon emerald">${ICONS.inbox}</span></div>
        <div class="stat-value pos tabular">${esc(formatRp(data.ringkasan.total_kas_masuk))}</div>
      </div>
      <div class="stat-card spotlight-card">
        <div class="stat-top"><span class="stat-label">Total Kas Keluar (Sesuai Filter)</span><span class="stat-icon rose">${ICONS.outbox}</span></div>
        <div class="stat-value neg tabular">${esc(formatRp(data.ringkasan.total_kas_keluar))}</div>
      </div>
    `;
  }

  function paintList() {
    const el = container.querySelector('#rw-list');
    if (!el) return;
    if (data.items.length === 0) {
      el.innerHTML = emptyStateHtml({
        icon: 'history',
        title: 'Belum ada transaksi ditemukan',
        desc: 'Ubah filter tanggal/jenis atau mulai catat transaksi melalui Barang Masuk, Barang Keluar, atau Keuangan.',
      });
      return;
    }

    el.innerHTML = `<div class="item-list">${data.items
      .map((it, i) => {
        const cashBadge =
          it.kas_masuk > 0
            ? `<strong class="text-green tabular">+${esc(formatRp(it.kas_masuk))}</strong>`
            : it.kas_keluar > 0
            ? `<strong class="text-danger tabular">-${esc(formatRp(it.kas_keluar))}</strong>`
            : `<span class="text-muted text-sm">Non-kas</span>`;
        return `
          <div class="item-row stagger ${it.status_transaksi === 'dibatalkan' ? 'inactive' : ''}" style="--i:${Math.min(i, 8)}">
            <div class="item-main">
              <div class="item-name">
                ${esc(JENIS_TRANSAKSI_LABEL[it.jenis_transaksi] || it.jenis_transaksi)}
                <span class="badge ${it.status_transaksi === 'aktif' ? 'badge-green' : 'badge-red'}">${it.status_transaksi === 'aktif' ? 'Aktif' : 'Dibatalkan'}</span>
              </div>
              <div class="item-meta">
                <span>${esc(it.nomor_transaksi)}</span>
                <span>${esc(formatDateTimeWib(it.tanggal_transaksi))}</span>
                <span>${esc(it.ringkasan)}</span>
              </div>
            </div>
            <div class="item-actions">
              ${cashBadge}
              <button type="button" class="btn btn-sm btn-secondary" data-detail="${it.id_ledger}">Detail</button>
            </div>
          </div>
        `;
      })
      .join('')}</div>`;

    el.querySelectorAll('[data-detail]').forEach((btn) => {
      btn.addEventListener('click', () => openDetailModal(Number(btn.dataset.detail)));
    });
  }

  async function openDetailModal(idLedger) {
    let detailRes;
    try {
      detailRes = await api.get(`/api/transaksi/${idLedger}`);
    } catch (err) {
      return ctx.toast(err.message, 'error');
    }

    const t = detailRes.transaksi;
    const koreksiList = detailRes.koreksi || [];

    let itemsHtml = '';
    if (t.items && t.items.length > 0) {
      if (t.jenis_transaksi === 'barang_keluar') {
        itemsHtml = `
          <div class="table-wrap mt-2">
            <table>
              <thead><tr><th>Barang</th><th class="num">Qty</th><th class="num">Jual</th><th class="num">HPP</th><th class="num">Laba</th></tr></thead>
              <tbody>
                ${t.items
                  .map(
                    (it) => `<tr><td>${esc(it.nama_barang)}</td><td class="num">${esc(formatQty(it.jumlah))} ${esc(it.satuan)}</td><td class="num">${esc(formatRp(it.subtotal_penjualan))}</td><td class="num">${esc(formatRp(it.subtotal_hpp))}</td><td class="num">${esc(formatRp(it.laba_kotor))}</td></tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      } else {
        itemsHtml = `
          <div class="table-wrap mt-2">
            <table>
              <thead><tr><th>Barang</th><th class="num">Qty</th><th class="num">Beli/Unit</th><th class="num">Subtotal</th><th class="num">Modal Baru</th></tr></thead>
              <tbody>
                ${t.items
                  .map(
                    (it) => `<tr><td>${esc(it.nama_barang)}</td><td class="num">${esc(formatQty(it.jumlah))} ${esc(it.satuan)}</td><td class="num">${esc(formatRp(it.harga_beli_satuan, { showDecimals: true }))}</td><td class="num">${esc(formatRp(it.subtotal))}</td><td class="num">${esc(formatRp(it.modal_rata_rata_sesudah, { showDecimals: true }))}</td></tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    }

    let extraHtml = '';
    if (t.jenis_transaksi === 'barang_keluar') {
      extraHtml = `
        <div class="calc-box mt-2">
          <div class="calc-line"><span>Total Penjualan</span><strong class="tabular">${esc(formatRp(t.nominal))}</strong></div>
          <div class="calc-line"><span>Total HPP</span><strong class="tabular">${esc(formatRp(t.total_hpp))}</strong></div>
          <div class="calc-line total"><span>Laba Kotor</span><strong class="tabular ${t.laba_kotor < 0 ? 'text-danger' : 'text-green'}">${esc(formatRp(t.laba_kotor))}</strong></div>
        </div>
      `;
    } else if (t.jenis_transaksi === 'penyesuaian_stok') {
      extraHtml = `
        <div class="calc-box mt-2">
          <div class="calc-line"><span>Barang</span><strong>${esc(t.nama_barang)}</strong></div>
          <div class="calc-line"><span>Perubahan Stok</span><strong>${esc(formatQty(t.stok_sebelum))} → ${esc(formatQty(t.stok_aktual))} ${esc(t.satuan)}</strong></div>
          <div class="calc-line"><span>Kategori</span><strong>${esc(KATEGORI_PENYESUAIAN_LABEL[t.kategori_penyesuaian] || t.kategori_penyesuaian)}</strong></div>
          <div class="calc-line total"><span>Nilai Selisih</span><strong class="tabular ${t.nilai_selisih < 0 ? 'text-danger' : 'text-green'}">${esc(formatRp(t.nilai_selisih))}</strong></div>
        </div>
      `;
    } else if (t.jenis_transaksi === 'koreksi_transaksi') {
      extraHtml = `
        <div class="mt-2">
          <div class="text-sm text-muted mb-2">Dikoreksi oleh: <strong>${esc(t.nama_user)}</strong></div>
          ${t.audit_hpp_changes?.length
            ? `<div class="alert alert-info"><strong>Perubahan HPP Historis (${t.audit_hpp_changes.length}):</strong><div>${t.audit_hpp_changes.map((c) => `${esc(c.nama_barang)}: ${esc(formatRp(c.hpp_sebelum))} → ${esc(formatRp(c.hpp_sesudah))}`).join('<br>')}</div></div>`
            : ''}
          <div class="text-sm font-bold">Data Sebelum Koreksi</div>
          <pre class="audit-pre">${esc(JSON.stringify(t.data_sebelum, null, 2))}</pre>
          <div class="text-sm font-bold mt-2">Data Sesudah Koreksi</div>
          <pre class="audit-pre">${esc(JSON.stringify(t.data_sesudah, null, 2))}</pre>
        </div>
      `;
    } else {
      extraHtml = `
        <div class="calc-box mt-2">
          <div class="calc-line total"><span>Nominal</span><strong class="tabular">${esc(formatRp(t.nominal))}</strong></div>
        </div>
      `;
    }

    const koreksiTrail = koreksiList.length
      ? `<div class="alert alert-warning mt-3"><strong>Jejak Koreksi:</strong><div>${koreksiList.map((k) => `${esc(formatDateTimeWib(k.tanggal_koreksi))} — ${esc(k.alasan_koreksi)} (${esc(k.nama_user)})`).join('<br>')}</div></div>`
      : '';

    const modal = ctx.openModal({
      title: `Detail ${t.nomor_transaksi}`,
      maxWidth: '640px',
      bodyHtml: `
        <div class="row-between mb-2">
          <span class="badge badge-blue">${esc(JENIS_TRANSAKSI_LABEL[t.jenis_transaksi] || t.jenis_transaksi)}</span>
          <span class="badge ${t.status_transaksi === 'aktif' ? 'badge-green' : 'badge-red'}">${t.status_transaksi === 'aktif' ? 'Aktif' : 'Dibatalkan'}</span>
        </div>
        <div class="text-sm text-muted">Waktu: ${esc(formatDateTimeWib(t.tanggal_transaksi))}</div>
        ${t.keterangan ? `<div class="text-sm mt-2">Keterangan: <strong>${esc(t.keterangan)}</strong></div>` : ''}
        ${itemsHtml}
        ${extraHtml}
        ${koreksiTrail}
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" id="dt-close">Tutup</button>
          ${t.can_correct ? `<button type="button" class="btn btn-warning-outline" id="dt-correct">Koreksi Transaksi</button>` : ''}
        </div>
      `,
    });

    modal.el.querySelector('#dt-close').addEventListener('click', modal.close);
    const btnCorrect = modal.el.querySelector('#dt-correct');
    if (btnCorrect) {
      btnCorrect.addEventListener('click', () => {
        modal.close();
        openKoreksiModal(t);
      });
    }
  }

  function openKoreksiModal(t) {
    let mode = 'batalkan';
    const modal = ctx.openModal({
      title: `Koreksi ${t.nomor_transaksi}`,
      maxWidth: '600px',
      bodyHtml: `
        <div class="alert alert-info">
          Transaksi asli tetap tersimpan sebagai riwayat dengan status <strong>Dibatalkan</strong>. Sistem menghitung ulang stok, saldo kas, harga modal rata-rata, dan HPP historis secara otomatis.
        </div>
        <div id="kr-err" class="alert alert-danger hidden"></div>
        <div class="seg-group mb-3" style="width:100%; display:grid; grid-template-columns:1fr 1fr;">
          <button type="button" class="seg-btn active" id="kr-mode-batal">Batalkan Saja</button>
          <button type="button" class="seg-btn" id="kr-mode-ganti">Ganti dengan Data Benar</button>
        </div>
        <form id="form-koreksi">
          <div id="kr-replace-fields" class="hidden"></div>
          <div class="form-group">
            <label class="form-label" for="kr-alasan">Alasan Koreksi *</label>
            <textarea class="textarea" id="kr-alasan" placeholder="Contoh: Salah input jumlah pembelian..." required></textarea>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="kr-cancel">Tutup</button>
            <button type="submit" class="btn btn-primary" id="kr-save">Proses Koreksi</button>
          </div>
        </form>
      `,
    });

    const repEl = modal.el.querySelector('#kr-replace-fields');

    function renderReplaceFields() {
      if (mode === 'batalkan') {
        repEl.classList.add('hidden');
        repEl.innerHTML = '';
        return;
      }
      repEl.classList.remove('hidden');
      repEl.classList.add('expand-in');

      if (t.jenis_transaksi === 'barang_masuk') {
        repEl.innerHTML = t.items
          .map(
            (it, i) => `
            <div class="card mb-2" style="background:var(--surface-alt); box-shadow:none;" data-bm-row="${i}" data-id-barang="${it.id_barang}">
              <strong class="text-sm">${esc(it.nama_barang)} (${esc(it.satuan)})</strong>
              <div class="form-row form-row-2 mt-2">
                <div><label class="form-label">Jumlah Baru</label><input class="input tabular" type="number" min="0.001" step="any" data-qty value="${esc(it.jumlah)}"></div>
                <div><label class="form-label">Total Harga Baru (Rp)</label><input class="input tabular" type="number" min="1" step="any" data-total value="${esc(it.subtotal)}"></div>
              </div>
            </div>
          `
          )
          .join('');
      } else if (t.jenis_transaksi === 'barang_keluar') {
        repEl.innerHTML = t.items
          .map(
            (it, i) => `
            <div class="card mb-2" style="background:var(--surface-alt); box-shadow:none;" data-bk-row="${i}" data-id-barang="${it.id_barang}">
              <strong class="text-sm">${esc(it.nama_barang)} (${esc(it.satuan)})</strong>
              <div class="form-row form-row-2 mt-2">
                <div><label class="form-label">Jumlah Baru</label><input class="input tabular" type="number" min="0.001" step="any" data-qty value="${esc(it.jumlah)}"></div>
                <div><label class="form-label">Harga Jual / Satuan</label><input class="input tabular" type="number" min="0" step="any" data-price value="${esc(it.harga_jual_satuan)}"></div>
              </div>
            </div>
          `
          )
          .join('');
      } else if (t.jenis_transaksi === 'penyesuaian_stok') {
        repEl.innerHTML = `
          <div class="form-group">
            <label class="form-label" for="kr-ps-aktual">Stok Sebenarnya yang Benar</label>
            <input class="input tabular" type="number" id="kr-ps-aktual" min="0" step="any" value="${esc(t.stok_aktual)}">
          </div>
        `;
      } else {
        repEl.innerHTML = `
          <div class="form-group">
            <label class="form-label" for="kr-keu-nom">Nominal yang Benar (Rp)</label>
            <input class="input tabular" type="number" id="kr-keu-nom" min="1" step="any" value="${esc(t.nominal)}">
          </div>
          <div class="form-group">
            <label class="form-label" for="kr-keu-ket">Keterangan</label>
            <input class="input" id="kr-keu-ket" value="${esc(t.keterangan)}">
          </div>
        `;
      }
    }

    modal.el.querySelector('#kr-mode-batal').addEventListener('click', () => {
      mode = 'batalkan';
      modal.el.querySelector('#kr-mode-batal').classList.add('active');
      modal.el.querySelector('#kr-mode-ganti').classList.remove('active');
      renderReplaceFields();
    });
    modal.el.querySelector('#kr-mode-ganti').addEventListener('click', () => {
      mode = 'ganti';
      modal.el.querySelector('#kr-mode-ganti').classList.add('active');
      modal.el.querySelector('#kr-mode-batal').classList.remove('active');
      renderReplaceFields();
    });
    modal.el.querySelector('#kr-cancel').addEventListener('click', modal.close);

    modal.el.querySelector('#form-koreksi').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = modal.el.querySelector('#kr-err');
      errEl.classList.add('hidden');
      const alasan_koreksi = modal.el.querySelector('#kr-alasan').value.trim();
      let data_baru = null;

      if (mode === 'ganti') {
        if (t.jenis_transaksi === 'barang_masuk') {
          data_baru = {
            keterangan: t.keterangan,
            items: [...repEl.querySelectorAll('[data-bm-row]')].map((row) => ({
              id_barang: Number(row.dataset.idBarang),
              jumlah: row.querySelector('[data-qty]').value,
              total_harga: row.querySelector('[data-total]').value,
            })),
          };
        } else if (t.jenis_transaksi === 'barang_keluar') {
          data_baru = {
            keterangan: t.keterangan,
            items: [...repEl.querySelectorAll('[data-bk-row]')].map((row) => ({
              id_barang: Number(row.dataset.idBarang),
              jumlah: row.querySelector('[data-qty]').value,
              harga_jual_satuan: row.querySelector('[data-price]').value,
            })),
          };
        } else if (t.jenis_transaksi === 'penyesuaian_stok') {
          data_baru = {
            stok_aktual: modal.el.querySelector('#kr-ps-aktual').value,
            kategori_penyesuaian: t.kategori_penyesuaian,
            alasan: alasan_koreksi,
          };
        } else {
          data_baru = {
            nominal: modal.el.querySelector('#kr-keu-nom').value,
            keterangan: modal.el.querySelector('#kr-keu-ket').value.trim(),
          };
        }
      }

      const saveBtn = modal.el.querySelector('#kr-save');
      setButtonLoading(saveBtn, true, 'Menghitung ulang...');
      try {
        const res = await api.post(`/api/transaksi/${t.id_ledger}/koreksi`, {
          mode,
          alasan_koreksi,
          data_baru,
        });
        modal.close();
        ctx.toast(res.message, 'success');
        ctx.refreshUnreadCount();
        load();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
        setButtonLoading(saveBtn, false);
      }
    });
  }

  paintShell();
  await load();
}
