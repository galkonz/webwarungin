import { api } from '../api.js';
import { esc, formatQty, formatRp, stockBadgeHtml } from '../format.js';
import { emptyStateHtml, ICONS } from '../icons.js';
import { flashValue, listSkeletonHtml, setButtonLoading } from '../motion.js';

export async function renderDataBarangView(container, ctx) {
  let items = [];
  let query = '';
  let statusFilter = 'aktif';
  let showAddForm = false;

  async function load() {
    const listEl = container.querySelector('#db-list');
    if (listEl && items.length === 0) listEl.innerHTML = listSkeletonHtml(3);
    try {
      const qs = new URLSearchParams({ status: statusFilter });
      if (query) qs.set('q', query);
      const data = await api.get(`/api/barang?${qs.toString()}`);
      items = data.items || [];
      paintList();
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  function paintShell() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Data Barang</h1>
          <p class="page-subtitle">Kelola identitas barang dan persediaan awal. Perubahan stok dilakukan lewat Barang Masuk, Barang Keluar, atau Penyesuaian Stok.</p>
        </div>
        <button type="button" class="btn btn-primary magnetic-btn" id="btn-toggle-add">
          ${showAddForm ? 'Tutup Form' : `${ICONS.plusCircle}<span>Tambah Barang</span>`}
        </button>
      </div>

      <div id="add-barang-wrap" class="card spotlight-card expand-in mb-3 ${showAddForm ? '' : 'hidden'}">
        <div class="card-title">Tambah Barang Baru & Persediaan Awal</div>
        <div class="alert alert-info">
          Persediaan awal hanya untuk barang yang <strong>sudah tersedia sebelum menggunakan sistem</strong> dan tidak mengurangi saldo kas. Untuk pembelian baru, gunakan menu <strong>Barang Masuk</strong>.
        </div>
        <div id="add-barang-err" class="alert alert-danger hidden"></div>
        <form id="form-add-barang">
          <div class="form-row form-row-2">
            <div class="form-group">
              <label class="form-label" for="ab-nama">Nama Barang *</label>
              <input class="input" id="ab-nama" placeholder="Contoh: Kopi ABC Susu" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="ab-satuan">Satuan *</label>
              <input class="input" id="ab-satuan" placeholder="Pcs / Sachet / Bungkus / Botol / Kg / Liter" required>
            </div>
          </div>
          <div class="form-row form-row-3">
            <div class="form-group">
              <label class="form-label" for="ab-stok">Jumlah Persediaan Awal *</label>
              <input class="input tabular" type="number" id="ab-stok" min="0" step="any" value="0" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="ab-modal">Harga Modal Awal / Satuan (Rp)</label>
              <input class="input tabular" type="number" id="ab-modal" min="0" step="any" value="0">
            </div>
            <div class="form-group">
              <label class="form-label" for="ab-jual">Harga Jual / Satuan (Rp) *</label>
              <input class="input tabular" type="number" id="ab-jual" min="0" step="any" placeholder="2000" required>
            </div>
          </div>
          <div class="form-row form-row-2" style="align-items:center">
            <div class="form-group">
              <label class="form-label" for="ab-min">Batas Minimum Stok</label>
              <input class="input tabular" type="number" id="ab-min" min="0" step="any" value="5">
            </div>
            <label class="checkbox-row">
              <input type="checkbox" id="ab-est">
              <span>Harga modal hanya perkiraan</span>
            </label>
          </div>
          <div class="calc-box mb-3" id="ab-preview">
            <div class="calc-line"><span>Nilai Persediaan Awal</span><strong id="ab-prev-nilai" class="tabular">Rp0</strong></div>
            <div class="calc-line"><span>Potensi Laba Kotor / Satuan</span><strong id="ab-prev-laba" class="tabular">Rp0</strong></div>
          </div>
          <div class="row-flex">
            <button type="submit" class="btn btn-primary" id="ab-submit">Simpan Barang</button>
            <button type="button" class="btn btn-secondary" id="ab-cancel">Batal</button>
          </div>
        </form>
      </div>

      <div class="card spotlight-card">
        <div class="form-row form-row-2 mb-3">
          <input class="input" id="db-search" placeholder="Cari nama barang..." value="${esc(query)}">
          <div class="seg-group" style="justify-self:start; height:45px; align-items:center;">
            <button type="button" class="seg-btn ${statusFilter === 'aktif' ? 'active' : ''}" data-sf="aktif">Aktif</button>
            <button type="button" class="seg-btn ${statusFilter === 'nonaktif' ? 'active' : ''}" data-sf="nonaktif">Nonaktif</button>
            <button type="button" class="seg-btn ${statusFilter === 'all' ? 'active' : ''}" data-sf="all">Semua</button>
          </div>
        </div>
        <div id="db-list"></div>
      </div>
    `;

    container.querySelector('#btn-toggle-add').addEventListener('click', () => {
      showAddForm = !showAddForm;
      paintShell();
      paintList();
    });
    container.querySelector('#ab-cancel').addEventListener('click', () => {
      showAddForm = false;
      paintShell();
      paintList();
    });

    const updatePreview = () => {
      const s = Number(container.querySelector('#ab-stok').value || 0);
      const m = Number(container.querySelector('#ab-modal').value || 0);
      const j = Number(container.querySelector('#ab-jual').value || 0);
      const nilaiEl = container.querySelector('#ab-prev-nilai');
      const labaEl = container.querySelector('#ab-prev-laba');
      nilaiEl.textContent = formatRp(s * m);
      const diff = j - m;
      labaEl.textContent = formatRp(diff, { showDecimals: true });
      labaEl.className = `tabular ${diff < 0 ? 'text-danger' : 'text-green'}`;
      flashValue(nilaiEl);
      flashValue(labaEl);
    };
    ['#ab-stok', '#ab-modal', '#ab-jual'].forEach((sel) => {
      container.querySelector(sel).addEventListener('input', updatePreview);
    });

    container.querySelector('#form-add-barang').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = container.querySelector('#add-barang-err');
      errEl.classList.add('hidden');
      const payload = {
        nama_barang: container.querySelector('#ab-nama').value.trim(),
        satuan: container.querySelector('#ab-satuan').value.trim(),
        stok_awal: container.querySelector('#ab-stok').value,
        harga_modal_awal: container.querySelector('#ab-modal').value || '0',
        harga_jual: container.querySelector('#ab-jual').value,
        stok_minimum: container.querySelector('#ab-min').value || '5',
        status_estimasi_harga_modal: container.querySelector('#ab-est').checked ? 'perkiraan' : 'pasti',
      };
      const submitBtn = container.querySelector('#ab-submit');
      setButtonLoading(submitBtn, true, 'Menyimpan...');
      try {
        await submitCreate(payload);
        showAddForm = false;
        ctx.toast('Barang berhasil ditambahkan.', 'success');
        paintShell();
        await load();
      } catch (err) {
        if (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden', 'shake');
          void errEl.offsetWidth;
          errEl.classList.add('shake');
        }
        setButtonLoading(submitBtn, false);
      }
    });

    async function submitCreate(payload) {
      try {
        return await api.post('/api/barang', payload);
      } catch (err) {
        if (err.status === 409 && err.code === 'BELOW_COST_WARNING') {
          const ok = await ctx.confirmDialog({
            title: 'Peringatan Harga Jual',
            message: err.message,
            confirmText: 'Tetap Simpan',
          });
          if (!ok) throw null;
          return await api.post('/api/barang', { ...payload, confirm_below_cost: true });
        }
        throw err;
      }
    }

    let searchTimer = null;
    container.querySelector('#db-search').addEventListener('input', (e) => {
      query = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(load, 200);
    });

    container.querySelectorAll('[data-sf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        statusFilter = btn.dataset.sf;
        paintShell();
        load();
      });
    });
  }

  function paintList() {
    const listEl = container.querySelector('#db-list');
    if (!listEl) return;
    if (items.length === 0) {
      listEl.innerHTML = emptyStateHtml({
        icon: 'box',
        title: query ? 'Barang tidak ditemukan' : 'Belum ada barang',
        desc: query
          ? 'Coba ubah kata kunci pencarian atau pilih filter status lain.'
          : 'Mulai tambahkan barang pertama untuk mengelola persediaan warung Anda.',
        actionId: !query && statusFilter === 'aktif' ? 'db-empty-add' : '',
        actionLabel: 'Tambah Barang Pertama',
      });
      const act = listEl.querySelector('#db-empty-add');
      if (act) {
        act.addEventListener('click', () => {
          showAddForm = true;
          paintShell();
          paintList();
        });
      }
      return;
    }

    listEl.innerHTML = `<div class="item-list">${items
      .map(
        (it, i) => `
          <div class="item-row stagger ${it.status_barang === 'nonaktif' ? 'inactive' : ''}" style="--i:${Math.min(i, 8)}">
            <div class="item-main">
              <div class="item-name">
                ${esc(it.nama_barang)}
                ${it.status_barang === 'nonaktif' ? '<span class="badge badge-gray">Nonaktif</span>' : stockBadgeHtml(it.status_stok, { pulse: it.status_stok !== 'aman' })}
                ${it.status_estimasi_harga_modal === 'perkiraan' ? '<span class="badge badge-orange">Modal Perkiraan</span>' : ''}
              </div>
              <div class="item-meta">
                <span>Stok: <strong>${esc(formatQty(it.stok_saat_ini))} ${esc(it.satuan)}</strong></span>
                <span>Modal rata-rata: <strong>${esc(formatRp(it.harga_modal_rata_rata, { showDecimals: true }))}</strong></span>
                <span>Harga jual: <strong>${esc(formatRp(it.harga_jual))}</strong></span>
              </div>
            </div>
            <div class="item-actions">
              <button type="button" class="btn btn-sm btn-secondary" data-edit="${it.id_barang}">Edit</button>
              <button type="button" class="btn btn-sm ${it.status_barang === 'aktif' ? 'btn-warning-outline' : 'btn-soft'}" data-toggle="${it.id_barang}" data-next="${it.status_barang === 'aktif' ? 'nonaktif' : 'aktif'}">
                ${it.status_barang === 'aktif' ? 'Nonaktifkan' : 'Aktifkan'}
              </button>
            </div>
          </div>
        `
      )
      .join('')}</div>`;

    listEl.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = items.find((x) => x.id_barang === Number(btn.dataset.edit));
        if (it) openEditModal(it);
      });
    });

    listEl.querySelectorAll('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.toggle);
        const next = btn.dataset.next;
        const ok = await ctx.confirmDialog({
          title: next === 'nonaktif' ? 'Nonaktifkan Barang' : 'Aktifkan Barang',
          message:
            next === 'nonaktif'
              ? 'Barang nonaktif tidak muncul di transaksi baru, namun seluruh riwayat transaksi tetap terjaga.'
              : 'Aktifkan kembali barang ini agar bisa digunakan dalam transaksi?',
          confirmText: next === 'nonaktif' ? 'Nonaktifkan' : 'Aktifkan',
        });
        if (!ok) return;
        try {
          await api.patch(`/api/barang/${id}/status`, { status_barang: next });
          ctx.toast('Status barang diperbarui.', 'success');
          load();
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      });
    });
  }

  function openEditModal(it) {
    const modal = ctx.openModal({
      title: `Edit Barang: ${it.nama_barang}`,
      bodyHtml: `
        <div class="alert alert-info">
          Stok saat ini (<strong>${esc(formatQty(it.stok_saat_ini))} ${esc(it.satuan)}</strong>) tidak dapat diedit langsung di sini. Perubahan harga jual tidak mengubah transaksi sebelumnya.
        </div>
        <div id="edit-err" class="alert alert-danger hidden"></div>
        <form id="form-edit-barang">
          <div class="form-group">
            <label class="form-label" for="eb-nama">Nama Barang *</label>
            <input class="input" id="eb-nama" value="${esc(it.nama_barang)}" required>
          </div>
          <div class="form-row form-row-2">
            <div class="form-group">
              <label class="form-label" for="eb-satuan">Satuan *</label>
              <input class="input" id="eb-satuan" value="${esc(it.satuan)}" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="eb-jual">Harga Jual / Satuan (Rp) *</label>
              <input class="input tabular" type="number" id="eb-jual" min="0" step="any" value="${esc(it.harga_jual)}" required>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="eb-min">Batas Minimum Stok</label>
            <input class="input tabular" type="number" id="eb-min" min="0" step="any" value="${esc(it.stok_minimum)}" required>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="eb-cancel">Batal</button>
            <button type="submit" class="btn btn-primary" id="eb-save">Simpan Perubahan</button>
          </div>
        </form>
      `,
    });

    modal.el.querySelector('#eb-cancel').addEventListener('click', modal.close);
    modal.el.querySelector('#form-edit-barang').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = modal.el.querySelector('#edit-err');
      const saveBtn = modal.el.querySelector('#eb-save');
      errEl.classList.add('hidden');
      const payload = {
        nama_barang: modal.el.querySelector('#eb-nama').value.trim(),
        satuan: modal.el.querySelector('#eb-satuan').value.trim(),
        harga_jual: modal.el.querySelector('#eb-jual').value,
        stok_minimum: modal.el.querySelector('#eb-min').value,
      };
      setButtonLoading(saveBtn, true, 'Menyimpan...');
      try {
        await api.put(`/api/barang/${it.id_barang}`, payload);
      } catch (err) {
        if (err.status === 409 && err.code === 'BELOW_COST_WARNING') {
          const ok = await ctx.confirmDialog({
            title: 'Peringatan Harga Jual',
            message: err.message,
            confirmText: 'Tetap Simpan',
          });
          if (!ok) return setButtonLoading(saveBtn, false);
          try {
            await api.put(`/api/barang/${it.id_barang}`, { ...payload, confirm_below_cost: true });
          } catch (err2) {
            errEl.textContent = err2.message;
            errEl.classList.remove('hidden');
            return setButtonLoading(saveBtn, false);
          }
        } else {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
          return setButtonLoading(saveBtn, false);
        }
      }
      modal.close();
      ctx.toast('Perubahan barang berhasil disimpan.', 'success');
      load();
    });
  }

  paintShell();
  await load();
}
