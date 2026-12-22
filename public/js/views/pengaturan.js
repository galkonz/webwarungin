import { api } from '../api.js';
import { esc, formatDateWib } from '../format.js';
import { ICONS } from '../icons.js';
import { listSkeletonHtml, setButtonLoading } from '../motion.js';
import {
  canInstallPwa,
  getCurrentPushSubscription,
  isPushSupported,
  promptInstallPwa,
  subscribeDevicePush,
  unsubscribeDevicePush,
} from '../pwa.js';

export async function renderPengaturanView(container, ctx) {
  let selectedCat = null; // null | 'profil' | 'akun' | 'notifikasi' | 'tentang'
  let data = null;
  let hasDeviceSub = false;

  async function load() {
    data = await api.get('/api/pengaturan');
    try {
      const sub = await getCurrentPushSubscription();
      hasDeviceSub = Boolean(sub);
    } catch {
      hasDeviceSub = false;
    }
    paint();
  }

  function paint() {
    const backBtn = selectedCat
      ? `<button type="button" class="btn btn-sm btn-secondary mb-3" id="pg-back">← Kembali ke Daftar Pengaturan</button>`
      : '';

    let content = '';
    if (!selectedCat) {
      content = `
        <button type="button" class="setting-cat spotlight-card hover-lift stagger" style="--i:0" data-cat="profil">
          <div class="setting-cat-left">
            <span class="stat-icon emerald">${ICONS.store}</span>
            <div><strong>Profil Warung</strong><span>Ubah nama warung, alamat, nomor telepon, dan status persediaan awal</span></div>
          </div>
          <span style="color:var(--text-light); font-size:20px;">›</span>
        </button>
        <button type="button" class="setting-cat spotlight-card hover-lift stagger" style="--i:1" data-cat="akun">
          <div class="setting-cat-left">
            <span class="stat-icon teal">${ICONS.shield}</span>
            <div><strong>Akun dan Keamanan</strong><span>Informasi akun & perubahan password</span></div>
          </div>
          <span style="color:var(--text-light); font-size:20px;">›</span>
        </button>
        <button type="button" class="setting-cat spotlight-card hover-lift stagger" style="--i:2" data-cat="notifikasi">
          <div class="setting-cat-left">
            <span class="stat-icon amber">${ICONS.bell}</span>
            <div><strong>Pengaturan Notifikasi</strong><span>Notifikasi dalam aplikasi, push perangkat, stok menipis & habis</span></div>
          </div>
          <span style="color:var(--text-light); font-size:20px;">›</span>
        </button>
        <button type="button" class="setting-cat spotlight-card hover-lift stagger" style="--i:3" data-cat="tentang">
          <div class="setting-cat-left">
            <span class="stat-icon slate">${ICONS.info}</span>
            <div><strong>Tentang Aplikasi</strong><span>Identitas Warungin v1.0 & pemasangan PWA</span></div>
          </div>
          <span style="color:var(--text-light); font-size:20px;">›</span>
        </button>
      `;
    } else if (selectedCat === 'profil') {
      const p = data.profil;
      content = `
        <div class="card spotlight-card expand-in">
          <div class="card-title">Profil Warung</div>
          <form id="form-profil">
            <div class="form-group">
              <label class="form-label" for="pf-nama">Nama Warung *</label>
              <input class="input" id="pf-nama" value="${esc(p.nama_warung)}" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="pf-alamat">Alamat Warung</label>
              <input class="input" id="pf-alamat" value="${esc(p.alamat)}">
            </div>
            <div class="form-group">
              <label class="form-label" for="pf-telp">Nomor Telepon</label>
              <input class="input" id="pf-telp" value="${esc(p.no_telepon)}">
            </div>
            ${
              p.jenis_awal_usaha === 'sudah_berjalan'
                ? `
                  <div class="form-group">
                    <label class="checkbox-row">
                      <input type="checkbox" id="pf-lengkap" ${p.status_kelengkapan_persediaan_awal === 'lengkap' ? 'checked' : ''}>
                      <span>Persediaan awal sudah lengkap seluruhnya</span>
                    </label>
                  </div>
                `
                : ''
            }
            <button type="submit" class="btn btn-primary magnetic-btn" id="pf-save">Simpan Profil</button>
          </form>
        </div>
      `;
    } else if (selectedCat === 'akun') {
      const a = data.akun;
      content = `
        <div class="card spotlight-card expand-in mb-3">
          <div class="card-title">Informasi Akun</div>
          <div class="calc-box">
            <div class="calc-line"><span>Nama</span><strong>${esc(a.nama)}</strong></div>
            <div class="calc-line"><span>Email</span><strong>${esc(a.email)}</strong></div>
            <div class="calc-line"><span>Terdaftar</span><strong>${esc(formatDateWib(a.created_at))}</strong></div>
          </div>
        </div>
        <div class="card spotlight-card expand-in">
          <div class="card-title">Ubah Password</div>
          <div id="pwd-err" class="alert alert-danger hidden"></div>
          <form id="form-pwd">
            <div class="form-group">
              <label class="form-label" for="pw-old">Password Saat Ini *</label>
              <input class="input" type="password" id="pw-old" autocomplete="current-password" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="pw-new">Password Baru (min. 8 karakter) *</label>
              <input class="input" type="password" id="pw-new" autocomplete="new-password" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="pw-conf">Konfirmasi Password Baru *</label>
              <input class="input" type="password" id="pw-conf" autocomplete="new-password" required>
            </div>
            <button type="submit" class="btn btn-primary magnetic-btn" id="pw-save">Perbarui Password</button>
          </form>
        </div>
      `;
    } else if (selectedCat === 'notifikasi') {
      const n = data.notifikasi;
      const pushCap = isPushSupported();
      content = `
        <div class="card spotlight-card expand-in">
          <div class="card-title">Preferensi Notifikasi</div>
          <div class="switch-row">
            <div><strong>Notifikasi dalam aplikasi</strong><span>Tampilkan pemberitahuan pada ikon lonceng di header.</span></div>
            <label class="switch"><input type="checkbox" id="nt-app" ${n.notifikasi_aplikasi ? 'checked' : ''}><span class="switch-slider"></span></label>
          </div>
          <div class="switch-row">
            <div><strong>Notifikasi perangkat (Web Push)</strong><span>Terima peringatan stok walau aplikasi tidak sedang dibuka.</span></div>
            <label class="switch"><input type="checkbox" id="nt-dev" ${n.notifikasi_perangkat ? 'checked' : ''}><span class="switch-slider"></span></label>
          </div>
          <div class="switch-row">
            <div><strong>Notifikasi stok menipis</strong><span>Kirim 1× saat stok turun hingga batas minimum.</span></div>
            <label class="switch"><input type="checkbox" id="nt-low" ${n.notifikasi_stok_menipis ? 'checked' : ''}><span class="switch-slider"></span></label>
          </div>
          <div class="switch-row">
            <div><strong>Notifikasi stok habis</strong><span>Kirim 1× saat stok menjadi 0.</span></div>
            <label class="switch"><input type="checkbox" id="nt-empty" ${n.notifikasi_stok_habis ? 'checked' : ''}><span class="switch-slider"></span></label>
          </div>
          <button type="button" class="btn btn-primary mt-3 magnetic-btn" id="nt-save">Simpan Preferensi</button>

          <div class="card mt-3" style="background:var(--surface-alt); box-shadow:none;">
            <strong class="text-sm">Status Push Notification Perangkat Ini</strong>
            <p class="text-sm text-muted" style="margin:6px 0 10px">
              ${
                !pushCap
                  ? 'Browser ini belum mendukung Web Push. Notifikasi dalam aplikasi tetap berjalan normal.'
                  : hasDeviceSub
                  ? `Aktif pada perangkat ini (${n.perangkat_terdaftar} perangkat terdaftar).`
                  : `Belum diaktifkan pada perangkat ini (${n.perangkat_terdaftar} perangkat terdaftar).`
              }
            </p>
            ${
              pushCap
                ? `<button type="button" class="btn btn-sm ${hasDeviceSub ? 'btn-danger-outline' : 'btn-soft'}" id="nt-push-btn">${hasDeviceSub ? 'Nonaktifkan di Perangkat Ini' : 'Aktifkan Notifikasi Perangkat'}</button>`
                : ''
            }
          </div>
        </div>
      `;
    } else if (selectedCat === 'tentang') {
      const t = data.tentang;
      content = `
        <div class="card spotlight-card expand-in">
          <div class="auth-brand" style="margin-bottom:16px;">
            <div class="boot-logo shimmer-logo">W</div>
            <h1 class="shimmer-text">${esc(t.nama_aplikasi)} v${esc(t.versi)}</h1>
            <p>${esc(t.deskripsi)}</p>
          </div>
          <div class="calc-box mb-3">
            <div class="calc-line"><span>Versi</span><strong>${esc(t.versi)}</strong></div>
            <div class="calc-line"><span>Zona Waktu</span><strong>${esc(t.zona_waktu)} (WIB)</strong></div>
            <div class="calc-line"><span>Mata Uang</span><strong>Rupiah (${esc(t.mata_uang)})</strong></div>
          </div>
          ${
            canInstallPwa()
              ? '<button type="button" class="btn btn-primary btn-block magnetic-btn" id="btn-install-pwa">Pasang Warungin di Perangkat Ini</button>'
              : '<div class="alert alert-info" style="margin-bottom:0">Untuk memasang Warungin sebagai aplikasi (PWA), buka menu browser lalu pilih <strong>Install app</strong> / <strong>Tambahkan ke Layar Utama</strong>.</div>'
          }
        </div>
      `;
    }

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Pengaturan</h1>
          <p class="page-subtitle">Pilih kategori pengaturan yang ingin diubah.</p>
        </div>
      </div>
      ${backBtn}
      ${content}
    `;

    container.querySelector('#pg-back')?.addEventListener('click', () => {
      selectedCat = null;
      paint();
    });

    container.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCat = btn.dataset.cat;
        paint();
      });
    });

    const formProfil = container.querySelector('#form-profil');
    if (formProfil) {
      formProfil.addEventListener('submit', async (e) => {
        e.preventDefault();
        const saveBtn = container.querySelector('#pf-save');
        setButtonLoading(saveBtn, true, 'Menyimpan...');
        const payload = {
          nama_warung: container.querySelector('#pf-nama').value.trim(),
          alamat: container.querySelector('#pf-alamat').value.trim(),
          no_telepon: container.querySelector('#pf-telp').value.trim(),
        };
        const cbLengkap = container.querySelector('#pf-lengkap');
        if (cbLengkap) {
          payload.status_kelengkapan_persediaan_awal = cbLengkap.checked ? 'lengkap' : 'belum_lengkap';
        }
        try {
          const res = await api.put('/api/pengaturan/profil', payload);
          ctx.updateWarungNameUi(res.profil.nama_warung);
          ctx.toast(res.message, 'success');
          await load();
        } catch (err) {
          ctx.toast(err.message, 'error');
          setButtonLoading(saveBtn, false);
        }
      });
    }

    const formPwd = container.querySelector('#form-pwd');
    if (formPwd) {
      formPwd.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = container.querySelector('#pwd-err');
        const saveBtn = container.querySelector('#pw-save');
        errEl.classList.add('hidden');
        setButtonLoading(saveBtn, true, 'Memperbarui...');
        try {
          const res = await api.post('/api/auth/change-password', {
            password_lama: container.querySelector('#pw-old').value,
            password_baru: container.querySelector('#pw-new').value,
            konfirmasi_password: container.querySelector('#pw-conf').value,
          });
          formPwd.reset();
          ctx.toast(res.message, 'success');
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden', 'shake');
          void errEl.offsetWidth;
          errEl.classList.add('shake');
        } finally {
          setButtonLoading(saveBtn, false);
        }
      });
    }

    const ntSave = container.querySelector('#nt-save');
    if (ntSave) {
      ntSave.addEventListener('click', async () => {
        setButtonLoading(ntSave, true, 'Menyimpan...');
        try {
          const res = await api.put('/api/pengaturan/notifikasi', {
            notifikasi_aplikasi: container.querySelector('#nt-app').checked,
            notifikasi_perangkat: container.querySelector('#nt-dev').checked,
            notifikasi_stok_menipis: container.querySelector('#nt-low').checked,
            notifikasi_stok_habis: container.querySelector('#nt-empty').checked,
          });
          ctx.toast(res.message, 'success');
          await load();
        } catch (err) {
          ctx.toast(err.message, 'error');
          setButtonLoading(ntSave, false);
        }
      });
    }

    const pushBtn = container.querySelector('#nt-push-btn');
    if (pushBtn) {
      pushBtn.addEventListener('click', async () => {
        setButtonLoading(pushBtn, true, 'Memproses...');
        try {
          if (hasDeviceSub) {
            await unsubscribeDevicePush();
            ctx.toast('Notifikasi perangkat dinonaktifkan.', 'success');
          } else {
            await subscribeDevicePush();
            ctx.toast('Notifikasi perangkat aktif!', 'success');
          }
          await load();
        } catch (err) {
          ctx.toast(err.message, 'warning');
          setButtonLoading(pushBtn, false);
        }
      });
    }

    const installBtn = container.querySelector('#btn-install-pwa');
    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        const accepted = await promptInstallPwa();
        if (accepted) ctx.toast('Warungin berhasil dipasang.', 'success');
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
