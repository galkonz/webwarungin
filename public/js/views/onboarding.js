import { api } from '../api.js';
import { esc, formatQty, formatRp } from '../format.js';
import { setButtonLoading } from '../motion.js';

export function renderOnboardingView(container, { user, onCompleted, onLogout, toast }) {
  let jenisUsaha = 'sudah_berjalan';
  const items = [];
  let belumLengkap = false;

  function updateProgress() {
    const namaOk = Boolean(container.querySelector('#ob-nama')?.value.trim());
    const saldoRaw = container.querySelector('#ob-saldo')?.value;
    const saldoOk = saldoRaw !== '' && Number(saldoRaw) >= 0;
    const s1 = container.querySelector('#ob-prog-1');
    const s2 = container.querySelector('#ob-prog-2');
    const s3 = container.querySelector('#ob-prog-3');
    if (s1) s1.classList.toggle('done', namaOk);
    if (s2) s2.classList.add('done');
    if (s3) s3.classList.toggle('done', saldoOk);
  }

  function render() {
    container.innerHTML = `
      <div class="auth-page">
        <div class="auth-shapes" aria-hidden="true">
          <div class="auth-shape s1"></div>
          <div class="auth-shape s2"></div>
        </div>

        <div class="auth-card wide spotlight-card">
          <div class="row-between mb-3">
            <div style="display:flex; align-items:center; gap:12px;">
              <div class="boot-logo shimmer-logo" style="width:44px;height:44px;font-size:20px;border-radius:14px;">W</div>
              <div>
                <h1 style="margin:0; font-size:20px; font-weight:800; color:var(--dark-emerald)">Pengaturan Awal Warung</h1>
                <p class="text-muted text-sm" style="margin:2px 0 0">Halo, ${esc(user?.nama || '')}. Semua kebutuhan warung siap dalam satu langkah.</p>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-secondary" id="ob-logout">Keluar</button>
          </div>

          <div class="ob-progress" aria-label="Progres pengaturan awal">
            <div class="ob-step" id="ob-prog-1">
              <div class="ob-step-bar"><div class="ob-step-fill"></div></div>
              <span class="ob-step-label">1. Profil Warung</span>
            </div>
            <div class="ob-step done" id="ob-prog-2">
              <div class="ob-step-bar"><div class="ob-step-fill"></div></div>
              <span class="ob-step-label">2. Status Usaha</span>
            </div>
            <div class="ob-step" id="ob-prog-3">
              <div class="ob-step-bar"><div class="ob-step-fill"></div></div>
              <span class="ob-step-label">3. Saldo & Stok Awal</span>
            </div>
          </div>

          <div id="ob-error" class="alert alert-danger hidden"></div>

          <form id="form-onboarding" novalidate>
            <div class="card" style="background:var(--surface-alt); box-shadow:none; margin-bottom:14px;">
              <div class="card-title">1. Profil Warung</div>
              <div class="form-group">
                <label class="form-label" for="ob-nama">Nama Warung *</label>
                <input class="input" id="ob-nama" placeholder="Contoh: Warung Berkah" required>
              </div>
              <div class="form-row form-row-2">
                <div class="form-group">
                  <label class="form-label" for="ob-alamat">Alamat Warung (Opsional)</label>
                  <input class="input" id="ob-alamat" placeholder="Jl. ...">
                </div>
                <div class="form-group">
                  <label class="form-label" for="ob-telp">Nomor Telepon (Opsional)</label>
                  <input class="input" id="ob-telp" placeholder="08xxxxxxxxxx">
                </div>
              </div>
            </div>

            <div class="card" style="background:var(--surface-alt); box-shadow:none; margin-bottom:14px;">
              <div class="card-title">2. Status Usaha</div>
              <div class="choice-grid">
                <button type="button" class="choice-card ${jenisUsaha === 'sudah_berjalan' ? 'active' : ''}" data-choice="sudah_berjalan">
                  <strong>Saya sudah memiliki usaha warung</strong>
                  <span>Masukkan saldo kas saat ini dan persediaan awal (boleh bertahap).</span>
                </button>
                <button type="button" class="choice-card ${jenisUsaha === 'baru' ? 'active' : ''}" data-choice="baru">
                  <strong>Saya baru akan memulai usaha warung</strong>
                  <span>Masukkan modal awal kas. Persediaan dimulai dari nol.</span>
                </button>
              </div>
            </div>

            <div class="card expand-in" style="background:var(--surface-alt); box-shadow:none; margin-bottom:14px;">
              <div class="card-title">${jenisUsaha === 'sudah_berjalan' ? '3. Saldo Kas & Persediaan Awal' : '3. Modal Awal Usaha'}</div>
              <div class="form-group">
                <label class="form-label" for="ob-saldo">${jenisUsaha === 'sudah_berjalan' ? 'Saldo Kas Usaha Saat Ini (Rp) *' : 'Modal Awal / Saldo Kas Usaha (Rp) *'}</label>
                <input class="input tabular" type="number" id="ob-saldo" min="0" step="any" placeholder="Contoh: 500000" required>
                <div class="form-hint">Saldo awal tidak dianggap sebagai pendapatan atau keuntungan.</div>
              </div>

              ${
                jenisUsaha === 'sudah_berjalan'
                  ? `
                    <div class="form-group">
                      <label class="checkbox-row">
                        <input type="checkbox" id="ob-belum-lengkap" ${belumLengkap ? 'checked' : ''}>
                        <span>Persediaan awal belum lengkap (akan ditambahkan bertahap di menu Data Barang)</span>
                      </label>
                    </div>
                    <div id="ob-incomplete-warn" class="alert alert-warning ${belumLengkap ? '' : 'hidden'}">
                      Laporan keuangan dan nilai persediaan akan ditandai belum sepenuhnya akurat sampai persediaan awal dilengkapi.
                    </div>

                    <div class="card" style="background:var(--surface); box-shadow:none; margin-top:10px;">
                      <div class="row-between mb-2">
                        <strong class="text-sm">Persediaan Awal Barang (Opsional sekarang)</strong>
                        <span class="text-sm text-muted">Tidak mengurangi saldo kas</span>
                      </div>
                      <div class="form-row form-row-2">
                        <div class="form-group">
                          <label class="form-label" for="ob-it-nama">Nama Barang</label>
                          <input class="input" id="ob-it-nama" placeholder="Contoh: Kopi ABC Susu">
                        </div>
                        <div class="form-group">
                          <label class="form-label" for="ob-it-satuan">Satuan</label>
                          <input class="input" id="ob-it-satuan" placeholder="Pcs / Sachet / Bungkus">
                        </div>
                      </div>
                      <div class="form-row form-row-3">
                        <div class="form-group">
                          <label class="form-label" for="ob-it-stok">Stok Awal</label>
                          <input class="input tabular" type="number" id="ob-it-stok" min="0" step="any" placeholder="10">
                        </div>
                        <div class="form-group">
                          <label class="form-label" for="ob-it-modal">Modal / Satuan (Rp)</label>
                          <input class="input tabular" type="number" id="ob-it-modal" min="0" step="any" placeholder="1500">
                        </div>
                        <div class="form-group">
                          <label class="form-label" for="ob-it-jual">Harga Jual (Rp)</label>
                          <input class="input tabular" type="number" id="ob-it-jual" min="0" step="any" placeholder="2000">
                        </div>
                      </div>
                      <div class="form-row form-row-2" style="align-items:center;">
                        <div class="form-group" style="margin-bottom:0">
                          <label class="form-label" for="ob-it-min">Batas Minimum Stok</label>
                          <input class="input tabular" type="number" id="ob-it-min" min="0" step="any" value="5">
                        </div>
                        <label class="checkbox-row" style="margin-top:18px;">
                          <input type="checkbox" id="ob-it-est">
                          <span>Harga modal hanya perkiraan</span>
                        </label>
                      </div>
                      <button type="button" class="btn btn-soft btn-sm mt-3" id="ob-add-item">+ Tambahkan ke Daftar Awal</button>

                      <div id="ob-items-list" class="mt-3"></div>
                    </div>
                  `
                  : `<div class="alert alert-info" style="margin-bottom:0">Persediaan barang dimulai dari 0. Pembelian persediaan pertama dilakukan melalui menu <strong>Barang Masuk</strong> setelah selesai.</div>`
              }
            </div>

            <button type="submit" class="btn btn-primary btn-block magnetic-btn" id="ob-submit">Selesai & Masuk ke Dashboard</button>
          </form>
        </div>
      </div>
    `;

    const keepInputs = () => ({
      nama: container.querySelector('#ob-nama')?.value || '',
      alamat: container.querySelector('#ob-alamat')?.value || '',
      telp: container.querySelector('#ob-telp')?.value || '',
      saldo: container.querySelector('#ob-saldo')?.value || '',
    });

    const renderItemsList = () => {
      const box = container.querySelector('#ob-items-list');
      if (!box) return;
      if (items.length === 0) {
        box.innerHTML = '<div class="text-muted text-sm">Belum ada barang ditambahkan di tahap ini.</div>';
        return;
      }
      box.innerHTML = items
        .map(
          (it, idx) => `
          <div class="item-row mb-2 expand-in">
            <div class="item-main">
              <div class="item-name">${esc(it.nama_barang)} ${it.status_estimasi_harga_modal === 'perkiraan' ? '<span class="badge badge-orange">Perkiraan</span>' : ''}</div>
              <div class="item-meta">
                <span>Stok: ${esc(formatQty(it.stok_awal))} ${esc(it.satuan)}</span>
                <span>Modal: ${esc(formatRp(it.harga_modal_awal, { showDecimals: true }))}</span>
                <span>Jual: ${esc(formatRp(it.harga_jual))}</span>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-danger-outline" data-rm="${idx}">Hapus</button>
          </div>
        `
        )
        .join('');
      box.querySelectorAll('[data-rm]').forEach((b) => {
        b.addEventListener('click', () => {
          items.splice(Number(b.dataset.rm), 1);
          renderItemsList();
        });
      });
    };

    renderItemsList();
    updateProgress();

    container.querySelector('#ob-nama').addEventListener('input', updateProgress);
    container.querySelector('#ob-saldo').addEventListener('input', updateProgress);
    container.querySelector('#ob-logout').addEventListener('click', onLogout);

    container.querySelectorAll('[data-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const saved = keepInputs();
        jenisUsaha = btn.dataset.choice;
        render();
        container.querySelector('#ob-nama').value = saved.nama;
        container.querySelector('#ob-alamat').value = saved.alamat;
        container.querySelector('#ob-telp').value = saved.telp;
        container.querySelector('#ob-saldo').value = saved.saldo;
        updateProgress();
      });
    });

    const cbIncomplete = container.querySelector('#ob-belum-lengkap');
    if (cbIncomplete) {
      cbIncomplete.addEventListener('change', () => {
        belumLengkap = cbIncomplete.checked;
        container.querySelector('#ob-incomplete-warn').classList.toggle('hidden', !belumLengkap);
      });
    }

    const addBtn = container.querySelector('#ob-add-item');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        const errBox = container.querySelector('#ob-error');
        errBox.classList.add('hidden');
        const nama_barang = container.querySelector('#ob-it-nama').value.trim();
        const satuan = container.querySelector('#ob-it-satuan').value.trim();
        const stok_awal = container.querySelector('#ob-it-stok').value;
        const harga_modal_awal = container.querySelector('#ob-it-modal').value;
        const harga_jual = container.querySelector('#ob-it-jual').value;
        const stok_minimum = container.querySelector('#ob-it-min').value || '5';
        const status_estimasi_harga_modal = container.querySelector('#ob-it-est').checked ? 'perkiraan' : 'pasti';

        if (!nama_barang || !satuan || stok_awal === '' || harga_modal_awal === '' || harga_jual === '') {
          errBox.textContent = 'Lengkapi nama, satuan, stok awal, harga modal, dan harga jual barang.';
          errBox.classList.remove('hidden', 'shake');
          void errBox.offsetWidth;
          errBox.classList.add('shake');
          return;
        }
        if (items.some((x) => x.nama_barang.toLowerCase() === nama_barang.toLowerCase())) {
          errBox.textContent = `Barang "${nama_barang}" sudah ada di daftar persediaan awal.`;
          errBox.classList.remove('hidden');
          return;
        }
        items.push({
          nama_barang,
          satuan,
          stok_awal,
          harga_modal_awal,
          harga_jual,
          stok_minimum,
          status_estimasi_harga_modal,
        });
        container.querySelector('#ob-it-nama').value = '';
        container.querySelector('#ob-it-satuan').value = '';
        container.querySelector('#ob-it-stok').value = '';
        container.querySelector('#ob-it-modal').value = '';
        container.querySelector('#ob-it-jual').value = '';
        container.querySelector('#ob-it-min').value = '5';
        container.querySelector('#ob-it-est').checked = false;
        renderItemsList();
        toast(`${nama_barang} masuk ke daftar awal.`, 'success');
      });
    }

    container.querySelector('#form-onboarding').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = container.querySelector('#ob-error');
      errBox.classList.add('hidden');
      const nama_warung = container.querySelector('#ob-nama').value.trim();
      const alamat = container.querySelector('#ob-alamat').value.trim();
      const no_telepon = container.querySelector('#ob-telp').value.trim();
      const saldo_awal = container.querySelector('#ob-saldo').value;

      if (!nama_warung) {
        errBox.textContent = 'Nama warung wajib diisi.';
        errBox.classList.remove('hidden', 'shake');
        void errBox.offsetWidth;
        errBox.classList.add('shake');
        return;
      }
      if (saldo_awal === '' || Number(saldo_awal) < 0) {
        errBox.textContent = 'Saldo kas awal wajib diisi dan tidak boleh negatif.';
        errBox.classList.remove('hidden', 'shake');
        void errBox.offsetWidth;
        errBox.classList.add('shake');
        return;
      }

      const submitBtn = container.querySelector('#ob-submit');
      setButtonLoading(submitBtn, true, 'Menyiapkan warung...');
      try {
        const res = await api.post('/api/onboarding', {
          nama_warung,
          alamat,
          no_telepon,
          jenis_awal_usaha: jenisUsaha,
          saldo_awal,
          persediaan_belum_lengkap: belumLengkap,
          persediaan_awal: jenisUsaha === 'sudah_berjalan' ? items : [],
        });
        toast('Warung berhasil disiapkan!', 'success');
        onCompleted(res.warung);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        setButtonLoading(submitBtn, false);
      }
    });
  }

  render();
}
