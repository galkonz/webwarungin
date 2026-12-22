import { api } from '../api.js';
import {
  esc,
  formatDateTimeWib,
  formatQty,
  formatRp,
  generateIdempotencyKey,
  KATEGORI_PENYESUAIAN_LABEL,
  stockBadgeHtml,
} from '../format.js';
import { emptyStateHtml, ICONS } from '../icons.js';
import { listSkeletonHtml, setButtonLoading } from '../motion.js';

export async function renderPantauStokView(container, ctx) {
  let query = '';
  let statusFilter = 'all';
  let data = { ringkasan: { total_jenis: 0, aman: 0, menipis: 0, habis: 0 }, items: [], riwayat_penyesuaian: [] };

  async function load() {
    const el = container.querySelector('#stok-list');
    if (el && data.items.length === 0) el.innerHTML = listSkeletonHtml(3);
    try {
      const qs = new URLSearchParams({ status: statusFilter });
      if (query) qs.set('q', query);
      data = await api.get(`/api/stok?${qs.toString()}`);
      paintSummary();
      paintList();
      paintHistory();
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  function paintShell() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Pantau Stok</h1>
          <p class="page-subtitle">Pantau kondisi persediaan, atur batas minimum, dan lakukan penyesuaian stok fisik.</p>
        </div>
        <button type="button" class="btn btn-primary magnetic-btn" id="btn-open-adjust">Penyesuaian Stok</button>
      </div>

      <div class="grid-4 mb-3" id="stok-summary"></div>

      <div class="card spotlight-card">
        <div class="form-row form-row-2 mb-3">
          <input class="input" id="ps-search" placeholder="Cari barang..." value="${esc(query)}">
          <div class="seg-group" style="justify-self:start; height:45px; align-items:center; flex-wrap:wrap;">
            <button type="button" class="seg-btn ${statusFilter === 'all' ? 'active' : ''}" data-sf="all">Semua</button>
            <button type="button" class="seg-btn ${statusFilter === 'aman' ? 'active' : ''}" data-sf="aman">Aman</button>
            <button type="button" class="seg-btn ${statusFilter === 'menipis' ? 'active' : ''}" data-sf="menipis">Menipis</button>
            <button type="button" class="seg-btn ${statusFilter === 'habis' ? 'active' : ''}" data-sf="habis">Habis</button>
          </div>
        </div>
        <div id="stok-list"></div>
      </div>

      <div class="card spotlight-card">
        <div class="card-title">Riwayat Penyesuaian Stok</div>
        <div id="stok-history"></div>
      </div>
    `;

    container.querySelector('#btn-open-adjust').addEventListener('click', () => openAdjustmentModal());

    let t = null;
    container.querySelector('#ps-search').addEventListener('input', (e) => {
      query = e.target.value;
      clearTimeout(t);
      t = setTimeout(load, 200);
    });

    container.querySelectorAll('[data-sf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        statusFilter = btn.dataset.sf;
        paintShell();
        load();
      });
    });
  }

  function paintSummary() {
    const r = data.ringkasan;
    const el = container.querySelector('#stok-summary');
    if (!el) return;
    el.innerHTML = `
      <div class="stat-card spotlight-card stagger" style="--i:0">
        <div class="stat-top"><span class="stat-label">Jenis Barang</span><span class="stat-icon slate">${ICONS.box}</span></div>
        <div class="stat-value tabular">${r.total_jenis}</div>
      </div>
      <div class="stat-card spotlight-card stagger" style="--i:1">
        <div class="stat-top"><span class="stat-label">Stok Aman</span><span class="stat-icon emerald">${ICONS.checkCircle}</span></div>
        <div class="stat-value pos tabular">${r.aman}</div>
      </div>
      <div class="stat-card spotlight-card stagger" style="--i:2">
        <div class="stat-top"><span class="stat-label">Stok Menipis</span><span class="stat-icon amber">${ICONS.alertTriangle}</span></div>
        <div class="stat-value warn tabular">${r.menipis}</div>
      </div>
      <div class="stat-card spotlight-card stagger" style="--i:3">
        <div class="stat-top"><span class="stat-label">Stok Habis</span><span class="stat-icon rose">${ICONS.xCircle}</span></div>
        <div class="stat-value neg tabular">${r.habis}</div>
      </div>
    `;
  }

  function paintList() {
    const el = container.querySelector('#stok-list');
    if (!el) return;
    if (data.items.length === 0) {
      el.innerHTML = emptyStateHtml({
        icon: 'stock',
        title: 'Tidak ada barang pada kategori ini',
        desc: 'Ubah filter kondisi stok atau tambahkan barang baru melalui menu Data Barang.',
        actionId: 'ps-empty-add',
        actionLabel: 'Buka Data Barang',
      });
      el.querySelector('#ps-empty-add')?.addEventListener('click', () => ctx.navigate('data-barang'));
      return;
    }

    el.innerHTML = `<div class="item-list">${data.items
      .map(
        (it, i) => `
        <div class="item-row stagger" style="--i:${Math.min(i, 8)}">
          <div class="item-main">
            <div class="item-name">${esc(it.nama_barang)} ${stockBadgeHtml(it.status_stok, { pulse: it.status_stok !== 'aman' })}</div>
            <div class="item-meta">
              <span>Stok: <strong>${esc(formatQty(it.stok_saat_ini))} ${esc(it.satuan)}</strong></span>
              <span>Batas minimum: <strong>${esc(formatQty(it.stok_minimum))}</strong></span>
              <span>Nilai: <strong>${esc(formatRp(it.nilai_persediaan))}</strong></span>
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn btn-sm btn-secondary" data-min="${it.id_barang}">Batas Min</button>
            <button type="button" class="btn btn-sm btn-soft" data-adj="${it.id_barang}">Sesuaikan</button>
          </div>
        </div>
      `
      )
      .join('')}</div>`;

    el.querySelectorAll('[data-min]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = data.items.find((x) => x.id_barang === Number(btn.dataset.min));
        if (it) openMinStockModal(it);
      });
    });

    el.querySelectorAll('[data-adj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openAdjustmentModal(Number(btn.dataset.adj));
      });
    });
  }

  function paintHistory() {
    const el = container.querySelector('#stok-history');
    if (!el) return;
    const rows = data.riwayat_penyesuaian || [];
    if (rows.length === 0) {
      el.innerHTML = emptyStateHtml({
        icon: 'history',
        title: 'Belum ada penyesuaian stok',
        desc: 'Jika suatu saat terdapat barang rusak, hilang, atau koreksi fisik, riwayatnya tampil di sini.',
      });
      return;
    }
    el.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Barang</th>
              <th>Perubahan</th>
              <th>Kategori & Alasan</th>
              <th class="num">Nilai Selisih</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
                <tr style="${r.status_transaksi === 'dibatalkan' ? 'opacity:0.55;text-decoration:line-through;' : ''}">
                  <td>${esc(formatDateTimeWib(r.tanggal_transaksi))}</td>
                  <td><strong>${esc(r.nama_barang)}</strong><div class="text-sm text-muted">${esc(r.nomor_transaksi)}</div></td>
                  <td>${esc(formatQty(r.stok_sebelum))} → <strong>${esc(formatQty(r.stok_aktual))}</strong> ${esc(r.satuan)}</td>
                  <td><span class="badge ${r.selisih_stok < 0 ? 'badge-red' : 'badge-blue'}">${esc(KATEGORI_PENYESUAIAN_LABEL[r.kategori_penyesuaian] || r.kategori_penyesuaian)}</span><div class="text-sm text-muted mt-2">${esc(r.alasan)}</div></td>
                  <td class="num ${r.nilai_selisih < 0 ? 'text-danger' : 'text-green'}"><strong>${esc(formatRp(r.nilai_selisih))}</strong></td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function openMinStockModal(it) {
    const modal = ctx.openModal({
      title: `Batas Minimum Stok — ${it.nama_barang}`,
      bodyHtml: `
        <form id="form-min-stock">
          <div class="form-group">
            <label class="form-label" for="ms-val">Batas Minimum (${esc(it.satuan)})</label>
            <input class="input tabular" type="number" id="ms-val" min="0" step="any" value="${esc(it.stok_minimum)}" required>
            <div class="form-hint">Notifikasi "Stok Menipis" aktif saat stok ≤ batas ini dan &gt; 0.</div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="ms-cancel">Batal</button>
            <button type="submit" class="btn btn-primary" id="ms-save">Simpan</button>
          </div>
        </form>
      `,
    });
    modal.el.querySelector('#ms-cancel').addEventListener('click', modal.close);
    modal.el.querySelector('#form-min-stock').addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = modal.el.querySelector('#ms-save');
      setButtonLoading(saveBtn, true, 'Menyimpan...');
      try {
        await api.put(`/api/barang/${it.id_barang}`, {
          stok_minimum: modal.el.querySelector('#ms-val').value,
        });
        modal.close();
        ctx.toast('Batas minimum stok diperbarui.', 'success');
        load();
      } catch (err) {
        ctx.toast(err.message, 'error');
        setButtonLoading(saveBtn, false);
      }
    });
  }

  async function openAdjustmentModal(preselectId = null) {
    let allItems = data.items;
    try {
      const full = await api.get('/api/stok?status=all');
      allItems = full.items || [];
    } catch { /* fallback */ }

    if (allItems.length === 0) {
      return ctx.toast('Belum ada barang aktif untuk disesuaikan.', 'warning');
    }

    const idempKey = generateIdempotencyKey();
    const modal = ctx.openModal({
      title: 'Penyesuaian Stok Fisik',
      bodyHtml: `
        <div id="adj-err" class="alert alert-danger hidden"></div>
        <div id="adj-redirect" class="alert alert-warning hidden">
          Jika selisih disebabkan oleh <strong>penjualan yang belum dicatat</strong>, silakan catat transaksi tersebut melalui menu <strong>Barang Keluar</strong> agar pendapatan dan kas tercatat dengan benar.
          <div class="mt-2"><button type="button" class="btn btn-sm btn-primary" id="adj-go-bk">Buka Barang Keluar</button></div>
        </div>
        <form id="form-adj">
          <div class="form-group">
            <label class="form-label" for="adj-barang">Pilih Barang *</label>
            <select class="select" id="adj-barang" required>
              ${allItems
                .map(
                  (it) => `<option value="${it.id_barang}" ${it.id_barang === preselectId ? 'selected' : ''}>${esc(it.nama_barang)} (Sistem: ${esc(formatQty(it.stok_saat_ini))} ${esc(it.satuan)})</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-row form-row-2">
            <div class="form-group">
              <label class="form-label">Stok dalam Sistem</label>
              <input class="input tabular" id="adj-sistem" readonly style="background:var(--surface-alt)">
            </div>
            <div class="form-group">
              <label class="form-label" for="adj-aktual">Jumlah Stok Sebenarnya *</label>
              <input class="input tabular" type="number" id="adj-aktual" min="0" step="any" required>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="adj-kat">Penyebab / Kategori *</label>
            <select class="select" id="adj-kat" required>
              <option value="rusak">Barang Rusak (mengurangi laba bersih)</option>
              <option value="hilang">Barang Hilang (mengurangi laba bersih)</option>
              <option value="koreksi_persediaan_awal">Koreksi Persediaan Awal (tidak mengubah laba)</option>
              <option value="keuntungan_penyesuaian">Keuntungan Penyesuaian Terverifikasi (bukan penjualan)</option>
              <option value="penjualan_belum_dicatat">Penjualan yang Belum Dicatat</option>
            </select>
          </div>
          <div class="form-group hidden" id="adj-cost-group">
            <label class="form-label" for="adj-cost">Harga Modal Satuan (Rp)</label>
            <input class="input tabular" type="number" id="adj-cost" min="0" step="any" placeholder="Diperlukan bila modal saat ini Rp0">
          </div>
          <div class="form-group">
            <label class="form-label" for="adj-alasan">Alasan Penyesuaian *</label>
            <textarea class="textarea" id="adj-alasan" placeholder="Jelaskan penyebab selisih stok secara jelas..." required></textarea>
          </div>
          <div class="calc-box mb-3" id="adj-preview"></div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="adj-cancel">Batal</button>
            <button type="submit" class="btn btn-primary" id="adj-save">Simpan Penyesuaian</button>
          </div>
        </form>
      `,
    });

    const selBarang = modal.el.querySelector('#adj-barang');
    const sysInput = modal.el.querySelector('#adj-sistem');
    const actInput = modal.el.querySelector('#adj-aktual');
    const katSel = modal.el.querySelector('#adj-kat');
    const costGrp = modal.el.querySelector('#adj-cost-group');
    const costInput = modal.el.querySelector('#adj-cost');
    const prevBox = modal.el.querySelector('#adj-preview');
    const redirBox = modal.el.querySelector('#adj-redirect');
    const saveBtn = modal.el.querySelector('#adj-save');

    const getPicked = () => allItems.find((x) => x.id_barang === Number(selBarang.value));

    const updatePreview = () => {
      const it = getPicked();
      if (!it) return;
      sysInput.value = `${formatQty(it.stok_saat_ini)} ${it.satuan}`;
      const isSaleUnrec = katSel.value === 'penjualan_belum_dicatat';
      redirBox.classList.toggle('hidden', !isSaleUnrec);
      saveBtn.disabled = isSaleUnrec;

      const aktual = actInput.value === '' ? Number(it.stok_saat_ini) : Number(actInput.value);
      const selisih = aktual - Number(it.stok_saat_ini);
      const needCost = selisih > 0 && Number(it.harga_modal_rata_rata) === 0;
      costGrp.classList.toggle('hidden', !needCost);

      const unitCost = needCost ? Number(costInput.value || 0) : Number(it.harga_modal_rata_rata || 0);
      const nilaiSelisih = selisih * unitCost;
      prevBox.innerHTML = `
        <div class="calc-line"><span>Selisih Stok</span><strong class="tabular ${selisih < 0 ? 'text-danger' : selisih > 0 ? 'text-green' : ''}">${selisih > 0 ? '+' : ''}${esc(formatQty(selisih))} ${esc(it.satuan)}</strong></div>
        <div class="calc-line"><span>Perubahan Nilai Persediaan</span><strong class="tabular ${nilaiSelisih < 0 ? 'text-danger' : 'text-green'}">${esc(formatRp(nilaiSelisih))}</strong></div>
        <div class="calc-line"><span>Dampak Saldo Kas</span><strong>Tetap (Rp0)</strong></div>
      `;
    };

    selBarang.addEventListener('change', () => {
      const it = getPicked();
      if (it) actInput.value = it.stok_saat_ini;
      updatePreview();
    });
    [actInput, katSel, costInput].forEach((el) => el.addEventListener('input', updatePreview));
    modal.el.querySelector('#adj-cancel').addEventListener('click', modal.close);
    modal.el.querySelector('#adj-go-bk').addEventListener('click', () => {
      modal.close();
      ctx.navigate('barang-keluar');
    });

    const firstIt = getPicked();
    if (firstIt) actInput.value = firstIt.stok_saat_ini;
    updatePreview();

    modal.el.querySelector('#form-adj').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = modal.el.querySelector('#adj-err');
      errEl.classList.add('hidden');
      setButtonLoading(saveBtn, true, 'Menyimpan...');
      try {
        const res = await api.post(
          '/api/stok/penyesuaian',
          {
            id_barang: Number(selBarang.value),
            stok_aktual: actInput.value,
            kategori_penyesuaian: katSel.value,
            harga_modal_satuan: costInput.value || undefined,
            alasan: modal.el.querySelector('#adj-alasan').value.trim(),
          },
          { idempotencyKey: idempKey }
        );
        modal.close();
        ctx.toast(res.message || 'Penyesuaian stok tersimpan.', 'success');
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
