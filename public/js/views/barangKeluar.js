import { api } from '../api.js';
import { esc, formatQty, formatRp, generateIdempotencyKey, stockBadgeHtml } from '../format.js';
import { emptyStateHtml } from '../icons.js';
import { flashValue, listSkeletonHtml, setButtonLoading } from '../motion.js';

export async function renderBarangKeluarView(container, ctx) {
  let allBarang = [];
  let searchText = '';
  let selectedItem = null;
  const cart = [];
  let idempKey = generateIdempotencyKey();

  async function loadMaster() {
    const res = await api.get('/api/barang?status=aktif');
    allBarang = res.items || [];
  }

  function qtyInCart(idBarang) {
    return cart
      .filter((x) => x.id_barang === idBarang)
      .reduce((s, x) => s + Number(x.jumlah || 0), 0);
  }

  function paintSearchResults() {
    const box = container.querySelector('#bk-search-results');
    if (!box) return;
    const q = searchText.trim().toLowerCase();
    const matches = allBarang
      .filter((b) => !q || b.nama_barang.toLowerCase().includes(q))
      .slice(0, 10);

    if (matches.length === 0) {
      box.innerHTML = '<div class="search-option" style="justify-content:center;color:var(--text-secondary)">Barang tidak ditemukan.</div>';
      return;
    }

    box.innerHTML = matches
      .map((b) => {
        const sisa = Math.max(0, Number(b.stok_saat_ini) - qtyInCart(b.id_barang));
        return `
          <button type="button" class="search-option" data-pick="${b.id_barang}" ${sisa <= 0 ? 'disabled style="opacity:0.5;cursor:not-allowed"' : ''}>
            <div>
              <strong>${esc(b.nama_barang)}</strong>
              <div class="text-sm text-muted">Harga: <strong>${esc(formatRp(b.harga_jual))}</strong> • Stok: ${esc(formatQty(sisa))} ${esc(b.satuan)}</div>
            </div>
            ${sisa <= 0 ? stockBadgeHtml('habis') : stockBadgeHtml(b.status_stok)}
          </button>
        `;
      })
      .join('');

    box.querySelectorAll('[data-pick]').forEach((btn) => {
      if (btn.disabled) return;
      btn.addEventListener('click', () => {
        selectedItem = allBarang.find((x) => x.id_barang === Number(btn.dataset.pick));
        paintAll();
      });
    });
  }

  function paintSubtotal() {
    const subEl = container.querySelector('#bk-sub-preview');
    if (!subEl || !selectedItem) return;
    const qty = Number(container.querySelector('#bk-qty')?.value || 0);
    subEl.textContent = formatRp(qty * Number(selectedItem.harga_jual || 0));
    flashValue(subEl);
  }

  function paintCart() {
    const el = container.querySelector('#bk-cart-wrap');
    if (!el) return;
    if (cart.length === 0) {
      el.innerHTML = emptyStateHtml({
        icon: 'cart',
        title: 'Belum ada transaksi penjualan',
        desc: 'Cari dan pilih barang di bagian atas untuk mulai mencatat penjualan pelanggan.',
      });
      return;
    }

    const total = cart.reduce((s, it) => s + Number(it.jumlah) * Number(it.harga_jual), 0);

    el.innerHTML = `
      <div class="item-list mb-3">
        ${cart
          .map(
            (it, idx) => `
            <div class="item-row expand-in">
              <div class="item-main">
                <div class="item-name">${esc(it.nama_barang)}</div>
                <div class="item-meta">
                  <span>${esc(formatQty(it.jumlah))} ${esc(it.satuan)} × ${esc(formatRp(it.harga_jual))}</span>
                  <strong>Subtotal: ${esc(formatRp(Number(it.jumlah) * Number(it.harga_jual)))}</strong>
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-danger-outline" data-rm="${idx}">Hapus</button>
            </div>
          `
          )
          .join('')}
      </div>

      <div class="calc-box mb-3">
        <div class="calc-line total"><span>Total Penjualan</span><strong class="text-green tabular">${esc(formatRp(total))}</strong></div>
      </div>

      <div class="form-group">
        <label class="form-label" for="bk-ket">Catatan (Opsional)</label>
        <input class="input" id="bk-ket" placeholder="Catatan singkat jika diperlukan">
      </div>
      <button type="button" class="btn btn-primary btn-block magnetic-btn" id="bk-save-tx">Simpan Transaksi Penjualan</button>
    `;

    el.querySelectorAll('[data-rm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cart.splice(Number(btn.dataset.rm), 1);
        paintCart();
        paintSearchResults();
      });
    });

    el.querySelector('#bk-save-tx').addEventListener('click', async () => {
      const saveBtn = el.querySelector('#bk-save-tx');
      setButtonLoading(saveBtn, true, 'Menyimpan transaksi...');
      try {
        const res = await api.post(
          '/api/barang-keluar',
          {
            items: cart.map((c) => ({ id_barang: c.id_barang, jumlah: c.jumlah })),
            keterangan: el.querySelector('#bk-ket').value.trim(),
          },
          { idempotencyKey: idempKey }
        );
        cart.length = 0;
        selectedItem = null;
        searchText = '';
        idempKey = generateIdempotencyKey();
        ctx.toast(
          `${res.message} Total: ${formatRp(res.transaksi.total_penjualan)} | Laba kotor: ${formatRp(res.transaksi.laba_kotor)}`,
          'success'
        );
        await loadMaster();
        ctx.refreshUnreadCount();
        paintAll();
      } catch (err) {
        ctx.toast(err.message, 'error');
        setButtonLoading(saveBtn, false);
      }
    });
  }

  function paintAll() {
    const avail = selectedItem
      ? Math.max(0, Number(selectedItem.stok_saat_ini) - qtyInCart(selectedItem.id_barang))
      : 0;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Barang Keluar</h1>
          <p class="page-subtitle">Catat penjualan dengan cepat. Harga jual dan harga modal tersimpan otomatis saat transaksi.</p>
        </div>
      </div>

      <div class="card spotlight-card stagger" style="--i:0">
        <div class="card-title">Pilih Barang</div>
        <input class="input" id="bk-search" placeholder="Ketik nama barang yang terjual..." value="${esc(searchText)}">
        <div class="search-results" id="bk-search-results"></div>

        ${
          selectedItem
            ? `
              <div class="card mt-3 expand-in" style="background:var(--mint-50); border-color:var(--emerald); box-shadow:none;">
                <div class="row-between mb-2">
                  <div>
                    <strong style="font-size:16px">${esc(selectedItem.nama_barang)}</strong>
                    <div class="text-sm text-muted">
                      Stok tersedia: <strong>${esc(formatQty(avail))} ${esc(selectedItem.satuan)}</strong> •
                      Harga jual: <strong>${esc(formatRp(selectedItem.harga_jual))}</strong>
                    </div>
                  </div>
                  <button type="button" class="btn btn-sm btn-secondary" id="bk-clear">Ganti</button>
                </div>

                <div class="form-row form-row-2" style="align-items:end">
                  <div class="form-group" style="margin-bottom:0">
                    <label class="form-label" for="bk-qty">Jumlah Terjual</label>
                    <div class="stepper">
                      <button type="button" id="bk-dec">−</button>
                      <input type="number" id="bk-qty" min="0" step="any" value="1">
                      <button type="button" id="bk-inc">+</button>
                    </div>
                  </div>
                  <div class="calc-box">
                    <div class="calc-line"><span>Subtotal</span><strong id="bk-sub-preview" class="text-green tabular">${esc(formatRp(selectedItem.harga_jual))}</strong></div>
                  </div>
                </div>

                <button type="button" class="btn btn-soft mt-3" id="bk-add-cart">+ Tambah ke Daftar Penjualan</button>
              </div>
            `
            : ''
        }
      </div>

      <div class="card spotlight-card stagger" style="--i:1">
        <div class="card-title">Daftar Barang yang Dijual</div>
        <div id="bk-cart-wrap"></div>
      </div>
    `;

    container.querySelector('#bk-search').addEventListener('input', (e) => {
      searchText = e.target.value;
      paintSearchResults();
    });
    paintSearchResults();

    if (selectedItem) {
      const qtyEl = container.querySelector('#bk-qty');
      container.querySelector('#bk-clear').addEventListener('click', () => {
        selectedItem = null;
        paintAll();
      });
      container.querySelector('#bk-dec').addEventListener('click', () => {
        qtyEl.value = Math.max(0, Number(qtyEl.value || 0) - 1);
        paintSubtotal();
      });
      container.querySelector('#bk-inc').addEventListener('click', () => {
        const next = Number(qtyEl.value || 0) + 1;
        qtyEl.value = next > avail ? avail : next;
        paintSubtotal();
      });
      qtyEl.addEventListener('input', paintSubtotal);

      container.querySelector('#bk-add-cart').addEventListener('click', () => {
        const qty = Number(qtyEl.value || 0);
        if (qty <= 0) return ctx.toast('Jumlah harus lebih dari 0.', 'error');
        if (qty > avail) {
          return ctx.toast(
            `Stok ${selectedItem.nama_barang} tidak mencukupi. Maksimal ${formatQty(avail)} ${selectedItem.satuan}.`,
            'error'
          );
        }
        const existing = cart.find((c) => c.id_barang === selectedItem.id_barang);
        if (existing) {
          existing.jumlah = Number(existing.jumlah) + qty;
        } else {
          cart.push({
            id_barang: selectedItem.id_barang,
            nama_barang: selectedItem.nama_barang,
            satuan: selectedItem.satuan,
            harga_jual: selectedItem.harga_jual,
            jumlah: qty,
          });
        }
        selectedItem = null;
        searchText = '';
        paintAll();
      });
    }

    paintCart();
  }

  container.innerHTML = listSkeletonHtml(3);
  try {
    await loadMaster();
    paintAll();
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
  }
}
