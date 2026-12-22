import { api } from '../api.js';
import { esc, formatQty, formatRp, generateIdempotencyKey } from '../format.js';
import { emptyStateHtml } from '../icons.js';
import { animateCurrency, flashValue, listSkeletonHtml, setButtonLoading } from '../motion.js';

export async function renderBarangMasukView(container, ctx) {
  let allBarang = [];
  let saldoKas = 0;
  let itemMode = 'existing'; // 'existing' | 'new'
  let searchText = '';
  let selectedItem = null;
  const cart = [];
  let editingIndex = null;
  let idempKey = generateIdempotencyKey();

  async function loadMaster() {
    const [bRes, dRes] = await Promise.all([
      api.get('/api/barang?status=aktif'),
      api.get('/api/dashboard?days=7'),
    ]);
    allBarang = bRes.items || [];
    saldoKas = Number(dRes.saldo_kas || 0);
  }

  function calcDraft() {
    const qty = Number(container.querySelector('#bm-qty')?.value || 0);
    const total = Number(container.querySelector('#bm-total')?.value || 0);
    const unitBuy = qty > 0 ? total / qty : 0;

    if (itemMode === 'existing' && selectedItem) {
      const oldStock = Number(selectedItem.stok_saat_ini || 0);
      const oldAvg = Number(selectedItem.harga_modal_rata_rata || 0);
      const newStock = oldStock + qty;
      const newAvg = newStock > 0 ? (oldStock * oldAvg + total) / newStock : 0;
      const sell = Number(selectedItem.harga_jual || 0);
      const profit = sell - newAvg;
      const costIncreased = oldAvg > 0 && newAvg > oldAvg;
      return { qty, total, unitBuy, oldStock, oldAvg, newStock, newAvg, sell, profit, costIncreased };
    }

    const sellNew = Number(container.querySelector('#bm-new-jual')?.value || 0);
    return {
      qty,
      total,
      unitBuy,
      oldStock: 0,
      oldAvg: 0,
      newStock: qty,
      newAvg: unitBuy,
      sell: sellNew,
      profit: sellNew - unitBuy,
      costIncreased: false,
    };
  }

  function paintCalcBox({ flash = false } = {}) {
    const box = container.querySelector('#bm-calc-box');
    if (!box) return;
    const c = calcDraft();
    const hasItem = (itemMode === 'existing' && selectedItem) || itemMode === 'new';
    if (!hasItem) {
      box.innerHTML = '<div class="text-muted text-sm">Pilih barang yang tersedia atau tambahkan barang baru terlebih dahulu.</div>';
      return;
    }

    const marginWarn = c.costIncreased
      ? `<div class="alert alert-warning" style="margin:10px 0 0">Harga modal rata-rata meningkat dari ${esc(formatRp(c.oldAvg, { showDecimals: true }))} menjadi ${esc(formatRp(c.newAvg, { showDecimals: true }))}. Margin keuntungan menurun.</div>`
      : c.qty > 0 && c.total > 0 && c.profit < 0
      ? `<div class="alert alert-danger" style="margin:10px 0 0">Perhatian: harga jual saat ini berada di bawah harga modal rata-rata baru.</div>`
      : '';

    box.innerHTML = `
      <div class="calc-box">
        <div class="calc-line"><span>Harga Beli per Satuan</span><strong class="tabular">${esc(formatRp(c.unitBuy, { showDecimals: true }))}</strong></div>
        <div class="calc-line"><span>Stok Setelah Pembelian</span><strong class="tabular">${esc(formatQty(c.newStock))}</strong></div>
        <div class="calc-line"><span>Harga Modal Rata-Rata Terbaru</span><strong class="tabular" id="bm-calc-avg">${esc(formatRp(c.newAvg, { showDecimals: true }))}</strong></div>
        <div class="calc-line"><span>Harga Jual Saat Ini</span><strong class="tabular">${esc(formatRp(c.sell))}</strong></div>
        <div class="calc-line total"><span>Potensi Laba Kotor / Satuan</span><strong class="tabular ${c.profit < 0 ? 'text-danger' : 'text-green'}">${esc(formatRp(c.profit, { showDecimals: true }))}</strong></div>
      </div>
      ${marginWarn}
    `;
    if (flash) flashValue(box.querySelector('#bm-calc-avg'));
  }

  function paintSearchResults() {
    const resBox = container.querySelector('#bm-search-results');
    if (!resBox) return;
    const q = searchText.trim().toLowerCase();
    const matches = allBarang
      .filter((b) => !q || b.nama_barang.toLowerCase().includes(q))
      .slice(0, 8);
    if (matches.length === 0) {
      resBox.innerHTML = '<div class="search-option" style="justify-content:center;color:var(--text-secondary)">Barang tidak ditemukan. Pilih "Barang Baru".</div>';
      return;
    }
    resBox.innerHTML = matches
      .map(
        (b) => `
        <button type="button" class="search-option" data-pick="${b.id_barang}">
          <div>
            <strong>${esc(b.nama_barang)}</strong>
            <div class="text-sm text-muted">Stok: ${esc(formatQty(b.stok_saat_ini))} ${esc(b.satuan)} • Modal: ${esc(formatRp(b.harga_modal_rata_rata, { showDecimals: true }))}</div>
          </div>
          <span class="badge badge-green">Pilih</span>
        </button>
      `
      )
      .join('');
    resBox.querySelectorAll('[data-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedItem = allBarang.find((x) => x.id_barang === Number(btn.dataset.pick));
        paintAll();
      });
    });
  }

  function paintCart() {
    const el = container.querySelector('#bm-cart-wrap');
    if (!el) return;
    const grandTotal = cart.reduce((s, it) => s + Number(it.total_harga || 0), 0);
    const overCash = grandTotal > saldoKas;

    if (cart.length === 0) {
      el.innerHTML = emptyStateHtml({
        icon: 'inbox',
        title: 'Daftar pembelian masih kosong',
        desc: 'Pilih barang dari bagian atas, isi jumlah serta total harga beli, lalu tambahkan ke daftar.',
      });
      return;
    }

    el.innerHTML = `
      <div class="item-list mb-3">
        ${cart
          .map(
            (it, idx) => `
            <div class="item-row expand-in">
              <div class="item-main">
                <div class="item-name">${esc(it.label_nama)} ${it.is_new ? '<span class="badge badge-blue">Baru</span>' : ''}</div>
                <div class="item-meta">
                  <span>${esc(formatQty(it.jumlah))} ${esc(it.satuan)}</span>
                  <span>Beli/unit: ${esc(formatRp(Number(it.total_harga) / Number(it.jumlah), { showDecimals: true }))}</span>
                  <strong>Subtotal: ${esc(formatRp(it.total_harga))}</strong>
                </div>
              </div>
              <div class="item-actions">
                <button type="button" class="btn btn-sm btn-secondary" data-edit-cart="${idx}">Ubah</button>
                <button type="button" class="btn btn-sm btn-danger-outline" data-del-cart="${idx}">Hapus</button>
              </div>
            </div>
          `
          )
          .join('')}
      </div>

      <div class="calc-box mb-3">
        <div class="calc-line"><span>Saldo Kas Tersedia</span><strong class="tabular">${esc(formatRp(saldoKas))}</strong></div>
        <div class="calc-line total"><span>Total Pembelian</span><strong class="tabular">${esc(formatRp(grandTotal))}</strong></div>
        <div class="calc-line"><span>Saldo Kas Setelah Pembelian</span><strong class="tabular ${overCash ? 'text-danger' : 'text-green'}">${esc(formatRp(saldoKas - grandTotal))}</strong></div>
      </div>

      ${overCash ? '<div class="alert alert-danger">Saldo kas tidak mencukupi untuk total pembelian ini.</div>' : ''}

      <div class="form-group">
        <label class="form-label" for="bm-ket">Keterangan (Opsional)</label>
        <input class="input" id="bm-ket" placeholder="Contoh: Belanja di grosir">
      </div>
      <button type="button" class="btn btn-primary btn-block magnetic-btn" id="bm-save-tx" ${overCash ? 'disabled' : ''}>Simpan Transaksi Pembelian</button>
    `;

    el.querySelectorAll('[data-del-cart]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cart.splice(Number(btn.dataset.delCart), 1);
        paintCart();
      });
    });

    el.querySelectorAll('[data-edit-cart]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.editCart);
        const it = cart[idx];
        editingIndex = idx;
        if (it.is_new) {
          itemMode = 'new';
          selectedItem = null;
        } else {
          itemMode = 'existing';
          selectedItem = allBarang.find((x) => x.id_barang === it.id_barang) || null;
        }
        paintAll();
        container.querySelector('#bm-qty').value = it.jumlah;
        container.querySelector('#bm-total').value = it.total_harga;
        if (it.is_new) {
          container.querySelector('#bm-new-nama').value = it.nama_barang;
          container.querySelector('#bm-new-satuan').value = it.satuan;
          container.querySelector('#bm-new-jual').value = it.harga_jual;
          container.querySelector('#bm-new-min').value = it.stok_minimum;
        }
        paintCalcBox({ flash: true });
      });
    });

    el.querySelector('#bm-save-tx').addEventListener('click', async () => {
      const saveBtn = el.querySelector('#bm-save-tx');
      setButtonLoading(saveBtn, true, 'Menyimpan transaksi...');
      const keterangan = el.querySelector('#bm-ket').value.trim();
      const payload = { items: cart, keterangan };

      try {
        const res = await submitPurchase(payload);
        cart.length = 0;
        selectedItem = null;
        editingIndex = null;
        idempKey = generateIdempotencyKey();
        ctx.toast(res.message || 'Barang masuk tersimpan.', 'success');
        if (res.warnings?.length) {
          res.warnings.forEach((w) => ctx.toast(w, 'warning'));
        }
        await loadMaster();
        ctx.refreshUnreadCount();
        paintAll();
      } catch (err) {
        if (err) ctx.toast(err.message, 'error');
        setButtonLoading(saveBtn, false);
      }
    });
  }

  async function submitPurchase(payload) {
    try {
      return await api.post('/api/barang-masuk', payload, { idempotencyKey: idempKey });
    } catch (err) {
      if (err.status === 409 && err.code === 'BELOW_COST_WARNING') {
        const ok = await ctx.confirmDialog({
          title: 'Peringatan Harga Jual di Bawah Modal',
          message: err.message,
          confirmText: 'Tetap Simpan',
        });
        if (!ok) throw null;
        return await api.post(
          '/api/barang-masuk',
          { ...payload, confirm_below_cost: true },
          { idempotencyKey: idempKey }
        );
      }
      throw err;
    }
  }

  function paintAll() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Barang Masuk</h1>
          <p class="page-subtitle">Catat pembelian persediaan barang dengan perhitungan modal rata-rata (Moving Average) otomatis.</p>
        </div>
        <span class="badge badge-green tabular" style="font-size:13px; padding:7px 13px;">Kas: <span id="bm-kas-badge">${esc(formatRp(saldoKas))}</span></span>
      </div>

      <!-- 1. Informasi Barang -->
      <div class="card spotlight-card stagger" style="--i:0">
        <div class="row-between mb-2">
          <div class="card-title" style="margin:0">1. Informasi Barang</div>
          <div class="seg-group">
            <button type="button" class="seg-btn ${itemMode === 'existing' ? 'active' : ''}" id="bm-mode-existing">Barang Tersedia</button>
            <button type="button" class="seg-btn ${itemMode === 'new' ? 'active' : ''}" id="bm-mode-new">Barang Baru</button>
          </div>
        </div>

        ${
          itemMode === 'existing'
            ? `
              <input class="input" id="bm-search" placeholder="Ketik nama barang untuk mencari..." value="${esc(searchText)}">
              <div class="search-results" id="bm-search-results"></div>
              ${
                selectedItem
                  ? `
                    <div class="calc-box mt-3 expand-in" style="background:var(--mint-50); border-color:var(--emerald);">
                      <div class="row-between">
                        <strong>${esc(selectedItem.nama_barang)}</strong>
                        <button type="button" class="btn btn-sm btn-secondary" id="bm-clear-pick">Ganti</button>
                      </div>
                      <div class="text-sm text-muted">
                        Satuan: <strong>${esc(selectedItem.satuan)}</strong> •
                        Stok saat ini: <strong>${esc(formatQty(selectedItem.stok_saat_ini))}</strong> •
                        Modal rata-rata: <strong>${esc(formatRp(selectedItem.harga_modal_rata_rata, { showDecimals: true }))}</strong> •
                        Harga jual: <strong>${esc(formatRp(selectedItem.harga_jual))}</strong>
                      </div>
                    </div>
                  `
                  : ''
              }
            `
            : `
              <div class="expand-in">
                <div class="form-row form-row-2">
                  <div class="form-group">
                    <label class="form-label" for="bm-new-nama">Nama Barang Baru *</label>
                    <input class="input" id="bm-new-nama" placeholder="Contoh: Teh Celup">
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="bm-new-satuan">Satuan *</label>
                    <input class="input" id="bm-new-satuan" placeholder="Pcs / Kotak / Bungkus">
                  </div>
                </div>
                <div class="form-row form-row-2">
                  <div class="form-group">
                    <label class="form-label" for="bm-new-jual">Harga Jual / Satuan (Rp) *</label>
                    <input class="input tabular" type="number" id="bm-new-jual" min="0" step="any" placeholder="5000">
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="bm-new-min">Batas Minimum Stok</label>
                    <input class="input tabular" type="number" id="bm-new-min" min="0" step="any" value="5">
                  </div>
                </div>
              </div>
            `
        }
      </div>

      <!-- 2. Informasi Pembelian -->
      <div class="card spotlight-card stagger" style="--i:1">
        <div class="card-title">2. Informasi Pembelian</div>
        <div class="form-row form-row-2">
          <div class="form-group">
            <label class="form-label" for="bm-qty">Jumlah Barang yang Dibeli *</label>
            <div class="stepper">
              <button type="button" id="bm-qty-dec">−</button>
              <input type="number" id="bm-qty" min="0" step="any" value="1">
              <button type="button" id="bm-qty-inc">+</button>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="bm-total">Total Harga Pembelian Barang Ini (Rp) *</label>
            <input class="input tabular" type="number" id="bm-total" min="0" step="any" placeholder="Contoh: 64000">
          </div>
        </div>
        <button type="button" class="btn btn-soft" id="bm-add-to-cart">
          ${editingIndex !== null ? 'Perbarui Item di Daftar' : '+ Tambah ke Daftar Pembelian'}
        </button>
      </div>

      <!-- 3. Perhitungan Otomatis -->
      <div class="card spotlight-card stagger" style="--i:2">
        <div class="card-title">3. Perhitungan Otomatis (Moving Average)</div>
        <div id="bm-calc-box"></div>
      </div>

      <!-- 4. Daftar Pembelian -->
      <div class="card spotlight-card stagger" style="--i:3">
        <div class="card-title">4. Daftar Pembelian</div>
        <div id="bm-cart-wrap"></div>
      </div>
    `;

    animateCurrency(container.querySelector('#bm-kas-badge'), 'saldo_kas', saldoKas, { duration: 480 });

    container.querySelector('#bm-mode-existing').addEventListener('click', () => {
      itemMode = 'existing';
      paintAll();
    });
    container.querySelector('#bm-mode-new').addEventListener('click', () => {
      itemMode = 'new';
      selectedItem = null;
      paintAll();
    });

    if (itemMode === 'existing') {
      const searchEl = container.querySelector('#bm-search');
      searchEl.addEventListener('input', (e) => {
        searchText = e.target.value;
        paintSearchResults();
      });
      paintSearchResults();
      const clearBtn = container.querySelector('#bm-clear-pick');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          selectedItem = null;
          paintAll();
        });
      }
    } else {
      container.querySelector('#bm-new-jual').addEventListener('input', () => paintCalcBox({ flash: true }));
    }

    const qtyEl = container.querySelector('#bm-qty');
    const totalEl = container.querySelector('#bm-total');
    container.querySelector('#bm-qty-dec').addEventListener('click', () => {
      const next = Math.max(0, Number(qtyEl.value || 0) - 1);
      qtyEl.value = next;
      paintCalcBox({ flash: true });
    });
    container.querySelector('#bm-qty-inc').addEventListener('click', () => {
      qtyEl.value = Number(qtyEl.value || 0) + 1;
      paintCalcBox({ flash: true });
    });
    qtyEl.addEventListener('input', () => paintCalcBox({ flash: true }));
    totalEl.addEventListener('input', () => paintCalcBox({ flash: true }));

    container.querySelector('#bm-add-to-cart').addEventListener('click', () => {
      const qty = Number(qtyEl.value || 0);
      const total = Number(totalEl.value || 0);
      if (qty <= 0 || total <= 0) {
        ctx.toast('Jumlah dan total harga pembelian harus lebih dari 0.', 'error');
        return;
      }

      let entry;
      if (itemMode === 'existing') {
        if (!selectedItem) {
          ctx.toast('Pilih barang dari hasil pencarian terlebih dahulu.', 'error');
          return;
        }
        entry = {
          is_new: false,
          id_barang: selectedItem.id_barang,
          label_nama: selectedItem.nama_barang,
          satuan: selectedItem.satuan,
          jumlah: qty,
          total_harga: total,
        };
      } else {
        const nama = container.querySelector('#bm-new-nama').value.trim();
        const satuan = container.querySelector('#bm-new-satuan').value.trim();
        const hargaJual = container.querySelector('#bm-new-jual').value;
        const stokMin = container.querySelector('#bm-new-min').value || '5';
        if (!nama || !satuan || hargaJual === '') {
          ctx.toast('Lengkapi nama barang baru, satuan, dan harga jual.', 'error');
          return;
        }
        if (allBarang.some((b) => b.nama_barang.toLowerCase() === nama.toLowerCase())) {
          ctx.toast(`"${nama}" sudah ada di Data Barang. Gunakan tab Barang Tersedia.`, 'warning');
          return;
        }
        entry = {
          is_new: true,
          nama_barang: nama,
          label_nama: nama,
          satuan,
          harga_jual: hargaJual,
          stok_minimum: stokMin,
          jumlah: qty,
          total_harga: total,
        };
      }

      if (editingIndex !== null) {
        cart[editingIndex] = entry;
        editingIndex = null;
      } else {
        cart.push(entry);
      }
      selectedItem = null;
      searchText = '';
      paintAll();
    });

    paintCalcBox();
    paintCart();
  }

  container.innerHTML = listSkeletonHtml(4);
  try {
    await loadMaster();
    paintAll();
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
  }
}
