import { api } from '../api.js';
import { isStaticPagesWithoutBackend } from '../config.js';
import { authIllustrationSvg } from '../icons.js';
import { setButtonLoading } from '../motion.js';

export function renderAuthView(container, { onAuthenticated, toast }) {
  let mode = 'login';
  const staticNoBackend = isStaticPagesWithoutBackend();

  function render() {
    container.innerHTML = `
      <div class="auth-page">
        <div class="auth-shapes" aria-hidden="true">
          <div class="auth-shape s1"></div>
          <div class="auth-shape s2"></div>
          <div class="auth-shape s3"></div>
        </div>

        <div class="auth-split">
          <section class="auth-showcase" aria-label="Tentang Warungin">
            <div class="auth-pill-row">
              <span class="auth-pill">Warungin v1.0</span>
              <span class="auth-pill">Akuntansi Warung Kelontong</span>
            </div>
            <h2>Kelola Warung Lebih Mudah, <span class="shimmer-text">Tumbuh Lebih Terarah.</span></h2>
            <p>Persediaan terpantau, keuangan tercatat, usaha lebih terarah. Semua kebutuhan pengelolaan warung dalam satu aplikasi.</p>
            ${authIllustrationSvg()}
          </section>

          <div class="auth-card spotlight-card">
            <div class="auth-brand">
              <div class="boot-logo shimmer-logo">W</div>
              <h1 class="shimmer-text">Warungin v1.0</h1>
              <p>Persediaan terpantau, keuangan tercatat.</p>
            </div>

            <div class="seg-group" style="width:100%; margin-bottom:18px; display:grid; grid-template-columns:1fr 1fr;">
              <button type="button" class="seg-btn ${mode === 'login' ? 'active' : ''}" id="tab-login">Login</button>
              <button type="button" class="seg-btn ${mode === 'register' ? 'active' : ''}" id="tab-register">Registrasi</button>
            </div>

            <div id="auth-error" class="alert alert-danger hidden"></div>
            ${
              staticNoBackend
                ? `<div class="alert alert-warning" role="note">
                    <strong>Mode Hosting Statis (GitHub Pages):</strong>
                    <span>Tampilan Warungin aktif, namun GitHub Pages tidak menjalankan server Node.js/SQLite. Untuk login dan menyimpan transaksi nyata, deploy backend Warungin via HTTPS lalu isi <code>apiBaseUrl</code> di <code>public/js/config.js</code>.</span>
                  </div>`
                : ''
            }

            ${
              mode === 'login'
                ? `
                  <form id="form-login" class="expand-in" novalidate>
                    <div class="form-group">
                      <label class="form-label" for="login-email">Email</label>
                      <input class="input" type="email" id="login-email" autocomplete="email" placeholder="contoh@email.com" required>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="login-password">Password</label>
                      <input class="input" type="password" id="login-password" autocomplete="current-password" placeholder="Masukkan password" required>
                    </div>
                    <div class="form-group">
                      <label class="checkbox-row">
                        <input type="checkbox" id="login-remember" checked>
                        <span>Tetap login di perangkat pribadi ini</span>
                      </label>
                    </div>
                    <button type="submit" class="btn btn-primary btn-block magnetic-btn" id="btn-login-submit">Masuk ke Warungin</button>
                  </form>
                `
                : `
                  <form id="form-register" class="expand-in" novalidate>
                    <div class="form-group">
                      <label class="form-label" for="reg-nama">Nama Lengkap</label>
                      <input class="input" type="text" id="reg-nama" autocomplete="name" placeholder="Nama pemilik warung" required>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="reg-email">Email</label>
                      <input class="input" type="email" id="reg-email" autocomplete="email" placeholder="contoh@email.com" required>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="reg-password">Password</label>
                      <input class="input" type="password" id="reg-password" autocomplete="new-password" placeholder="Minimal 8 karakter" required>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="reg-confirm">Konfirmasi Password</label>
                      <input class="input" type="password" id="reg-confirm" autocomplete="new-password" placeholder="Ulangi password" required>
                    </div>
                    <button type="submit" class="btn btn-primary btn-block magnetic-btn" id="btn-reg-submit">Buat Akun</button>
                  </form>
                `
            }
          </div>
        </div>
      </div>
    `;

    container.querySelector('#tab-login').addEventListener('click', () => {
      mode = 'login';
      render();
    });
    container.querySelector('#tab-register').addEventListener('click', () => {
      mode = 'register';
      render();
    });

    const errBox = container.querySelector('#auth-error');
    const showErr = (msg) => {
      errBox.textContent = msg;
      errBox.classList.remove('hidden', 'shake');
      void errBox.offsetWidth;
      errBox.classList.add('shake');
    };

    const bindEmailValidation = (el) => {
      el?.addEventListener('input', () => {
        const v = el.value.trim();
        if (!v) return el.classList.remove('is-valid', 'is-invalid');
        const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
        el.classList.toggle('is-valid', ok);
        el.classList.toggle('is-invalid', !ok);
      });
    };

    if (mode === 'login') {
      const form = container.querySelector('#form-login');
      bindEmailValidation(form.querySelector('#login-email'));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errBox.classList.add('hidden');
        const email = form.querySelector('#login-email').value.trim();
        const password = form.querySelector('#login-password').value;
        const remember_me = form.querySelector('#login-remember').checked;
        if (!email || !password) return showErr('Email dan password wajib diisi.');

        const btn = form.querySelector('#btn-login-submit');
        setButtonLoading(btn, true, 'Memverifikasi...');
        try {
          const data = await api.post(
            '/api/auth/login',
            { email, password, remember_me },
            { skipAuthRedirect: true }
          );
          toast('Selamat datang di Warungin!', 'success');
          onAuthenticated(data);
        } catch (err) {
          showErr(err.message);
          setButtonLoading(btn, false);
        }
      });
    } else {
      const form = container.querySelector('#form-register');
      const emailEl = form.querySelector('#reg-email');
      const pwdEl = form.querySelector('#reg-password');
      const confEl = form.querySelector('#reg-confirm');
      bindEmailValidation(emailEl);
      const syncPwd = () => {
        if (pwdEl.value) {
          pwdEl.classList.toggle('is-valid', pwdEl.value.length >= 8);
          pwdEl.classList.toggle('is-invalid', pwdEl.value.length < 8);
        }
        if (confEl.value) {
          const match = confEl.value === pwdEl.value && pwdEl.value.length >= 8;
          confEl.classList.toggle('is-valid', match);
          confEl.classList.toggle('is-invalid', !match);
        }
      };
      pwdEl.addEventListener('input', syncPwd);
      confEl.addEventListener('input', syncPwd);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errBox.classList.add('hidden');
        const nama = form.querySelector('#reg-nama').value.trim();
        const email = emailEl.value.trim();
        const password = pwdEl.value;
        const konfirmasi_password = confEl.value;

        if (!nama || !email || !password || !konfirmasi_password) {
          return showErr('Seluruh kolom registrasi wajib diisi.');
        }
        if (password.length < 8) {
          return showErr('Password minimal 8 karakter.');
        }
        if (password !== konfirmasi_password) {
          return showErr('Konfirmasi password tidak cocok.');
        }

        const btn = form.querySelector('#btn-reg-submit');
        setButtonLoading(btn, true, 'Mendaftarkan...');
        try {
          const data = await api.post(
            '/api/auth/register',
            { nama, email, password, konfirmasi_password, remember_me: true },
            { skipAuthRedirect: true }
          );
          toast(data.message || 'Registrasi berhasil.', 'success');
          onAuthenticated(data);
        } catch (err) {
          showErr(err.message);
          setButtonLoading(btn, false);
        }
      });
    }
  }

  render();
}
