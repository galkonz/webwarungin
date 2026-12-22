import { api, setCsrfToken, setUnauthorizedHandler } from './api.js';
import { isStaticPagesWithoutBackend } from './config.js';
import { esc } from './format.js';
import { ICONS, toastIconSvg } from './icons.js';
import { initMotionEngine, resetCounters, ringNotificationBell } from './motion.js';
import { initPwa } from './pwa.js';
import { renderAuthView } from './views/auth.js';
import { renderOnboardingView } from './views/onboarding.js';
import { renderDashboardView } from './views/dashboard.js';
import { renderDataBarangView } from './views/dataBarang.js';
import { renderBarangMasukView } from './views/barangMasuk.js';
import { renderBarangKeluarView } from './views/barangKeluar.js';
import { renderPantauStokView } from './views/pantauStok.js';
import { renderKeuanganView } from './views/keuangan.js';
import { renderRiwayatView } from './views/riwayat.js';
import { renderLaporanView } from './views/laporan.js';
import { renderPengaturanView } from './views/pengaturan.js';
import { openNotifikasiModal } from './views/notifikasi.js';

// Tepat 9 menu utama sesuai spesifikasi Section 8 (tanpa tambahan di luar ruang lingkup).
const MENU_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: ICONS.dashboard },
  { id: 'data-barang', label: 'Data Barang', icon: ICONS.box },
  { id: 'barang-masuk', label: 'Barang Masuk', icon: ICONS.inbox },
  { id: 'barang-keluar', label: 'Barang Keluar', icon: ICONS.outbox },
  { id: 'pantau-stok', label: 'Pantau Stok', icon: ICONS.stock },
  { id: 'keuangan', label: 'Keuangan', icon: ICONS.wallet },
  { id: 'riwayat', label: 'Riwayat Transaksi', icon: ICONS.history },
  { id: 'laporan', label: 'Laporan Keuangan', icon: ICONS.report },
  { id: 'pengaturan', label: 'Pengaturan', icon: ICONS.settings },
];

export const state = {
  user: null,
  warung: null,
  settings: null,
  route: 'dashboard',
  unreadCount: 0,
};

export function toast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-icon" aria-hidden="true">${toastIconSvg(type)}</span><span>${esc(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('closing');
    setTimeout(() => el.remove(), 220);
  }, 3600);
}

export function openModal({ title, bodyHtml, onClose, maxWidth } = {}) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-box" role="dialog" aria-modal="true" style="${maxWidth ? `max-width:${maxWidth}` : ''}">
        <div class="modal-header">
          <h3>${esc(title || '')}</h3>
          <button type="button" class="icon-btn" id="active-modal-close" aria-label="Tutup">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div id="active-modal-body">${bodyHtml || ''}</div>
      </div>
    </div>
  `;
  const close = () => {
    root.innerHTML = '';
    if (typeof onClose === 'function') onClose();
  };
  root.querySelector('#active-modal-close').addEventListener('click', close);
  root.querySelector('#active-modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'active-modal-backdrop') close();
  });
  return {
    el: root.querySelector('#active-modal-body'),
    close,
  };
}

export function confirmDialog({ title = 'Konfirmasi', message, confirmText = 'Lanjutkan', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const modal = openModal({
      title,
      bodyHtml: `
        <p style="margin:0 0 12px; color:var(--text-secondary);">${esc(message)}</p>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" id="cf-cancel">Batal</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cf-ok">${esc(confirmText)}</button>
        </div>
      `,
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });
    modal.el.querySelector('#cf-cancel').addEventListener('click', () => {
      settled = true;
      modal.close();
      resolve(false);
    });
    modal.el.querySelector('#cf-ok').addEventListener('click', () => {
      settled = true;
      modal.close();
      resolve(true);
    });
  });
}

export function updateNotifBadge(count) {
  const prev = state.unreadCount;
  const next = Number(count || 0);
  state.unreadCount = next;
  const badge = document.getElementById('notif-badge');
  if (!badge) return;
  if (next > 0) {
    badge.textContent = next > 99 ? '99+' : String(next);
    badge.classList.remove('hidden');
    if (next > prev) ringNotificationBell();
  } else {
    badge.classList.add('hidden');
  }
}

export function updateWarungNameUi(nama) {
  if (state.warung) state.warung.nama_warung = nama;
  const topEl = document.getElementById('topbar-warung-name');
  const sideEl = document.getElementById('sidebar-warung-name');
  if (topEl) topEl.textContent = nama;
  if (sideEl) sideEl.textContent = nama;
}

export async function refreshUnreadCount() {
  try {
    const res = await api.get('/api/notifikasi');
    updateNotifBadge(res.unread_count);
  } catch {
    // Abaikan jika sedang offline
  }
}

function getRouteFromHash() {
  const h = window.location.hash.replace(/^#\/?/, '').trim();
  if (MENU_ITEMS.some((m) => m.id === h)) return h;
  return 'dashboard';
}

export function navigate(routeId) {
  const valid = MENU_ITEMS.some((m) => m.id === routeId) ? routeId : 'dashboard';
  state.route = valid;
  if (window.location.hash !== `#${valid}`) {
    window.location.hash = `#${valid}`;
  }
  closeSidebar();
  renderCurrentPage();
}

function openSidebar() {
  document.getElementById('sidebar')?.classList.add('open');
  document.getElementById('sidebar-backdrop')?.classList.add('open');
}

function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('open');
}

function renderShell() {
  const app = document.getElementById('app');
  const activeMenu = MENU_ITEMS.find((m) => m.id === state.route) || MENU_ITEMS[0];
  app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="icon-btn" id="btn-hamburger" aria-label="Buka menu navigasi">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          <div class="topbar-title-wrap">
            <div class="topbar-warung" id="topbar-warung-name">${esc(state.warung?.nama_warung || 'Warungin')}</div>
            <div class="topbar-page" id="topbar-page-name">${esc(activeMenu.label)}</div>
          </div>
        </div>
        <button type="button" class="icon-btn" id="btn-notif" aria-label="Notifikasi">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          <span class="notif-badge hidden" id="notif-badge">0</span>
        </button>
      </header>

      <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
      <aside class="sidebar" id="sidebar" aria-label="Menu utama">
        <div class="sidebar-header">
          <div class="sidebar-brand">
            <span class="sidebar-brand-mark shimmer-logo">W</span>
            <span class="sidebar-warung-name" id="sidebar-warung-name">${esc(state.warung?.nama_warung || 'Warungin')}</span>
          </div>
        </div>
        <nav class="sidebar-nav">
          ${MENU_ITEMS.map(
            (m, i) => `
              <button type="button" class="nav-item ${m.id === state.route ? 'active' : ''}" data-route="${m.id}" style="--i:${i}">
                ${m.icon}
                <span>${esc(m.label)}</span>
              </button>
            `
          ).join('')}
        </nav>
        <div class="sidebar-footer">
          <button type="button" class="btn-logout" id="btn-logout">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            <span>Logout</span>
          </button>
          <div class="sidebar-version">Warungin v1.0</div>
        </div>
      </aside>

      <main class="main-content" id="main-content"></main>
    </div>
  `;

  document.getElementById('btn-hamburger').addEventListener('click', openSidebar);
  document.getElementById('sidebar-backdrop').addEventListener('click', closeSidebar);
  document.getElementById('btn-notif').addEventListener('click', () => {
    openNotifikasiModal(ctx);
  });
  document.getElementById('sidebar').querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.route));
  });
  document.getElementById('btn-logout').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Keluar dari Warungin',
      message: 'Yakin ingin keluar dari akun ini? Data Anda tetap aman tersimpan di server.',
      confirmText: 'Logout',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.post('/api/auth/logout', {});
    } catch {
      // Tetap kembali ke layar login
    }
    setCsrfToken(null);
    resetCounters();
    state.user = null;
    state.warung = null;
    state.settings = null;
    state.unreadCount = 0;
    window.location.hash = '';
    bootRender();
  });
}

const ctx = {
  state,
  navigate,
  toast,
  openModal,
  confirmDialog,
  updateNotifBadge,
  refreshUnreadCount,
  updateWarungNameUi,
  reloadAuth: bootSession,
};

function renderCurrentPage() {
  const main = document.getElementById('main-content');
  if (!main) return;
  const activeMenu = MENU_ITEMS.find((m) => m.id === state.route) || MENU_ITEMS[0];
  const topPage = document.getElementById('topbar-page-name');
  if (topPage) topPage.textContent = activeMenu.label;
  document.querySelectorAll('.sidebar .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === state.route);
  });

  // Page entrance animation (150-250ms)
  main.classList.remove('page-enter');
  void main.offsetWidth;
  main.classList.add('page-enter');

  switch (state.route) {
    case 'dashboard': renderDashboardView(main, ctx); break;
    case 'data-barang': renderDataBarangView(main, ctx); break;
    case 'barang-masuk': renderBarangMasukView(main, ctx); break;
    case 'barang-keluar': renderBarangKeluarView(main, ctx); break;
    case 'pantau-stok': renderPantauStokView(main, ctx); break;
    case 'keuangan': renderKeuanganView(main, ctx); break;
    case 'riwayat': renderRiwayatView(main, ctx); break;
    case 'laporan': renderLaporanView(main, ctx); break;
    case 'pengaturan': renderPengaturanView(main, ctx); break;
    default: renderDashboardView(main, ctx); break;
  }
}

function bootRender() {
  const app = document.getElementById('app');
  if (!state.user) {
    renderAuthView(app, {
      onAuthenticated: (data) => {
        state.user = data.user;
        state.warung = data.warung;
        state.settings = data.settings;
        setCsrfToken(data.csrfToken);
        bootRender();
      },
      toast,
    });
    return;
  }

  if (!state.warung || state.warung.status_onboarding !== 'selesai') {
    renderOnboardingView(app, {
      user: state.user,
      onCompleted: (warung) => {
        state.warung = warung;
        state.route = 'dashboard';
        window.location.hash = '#dashboard';
        bootRender();
      },
      onLogout: async () => {
        try { await api.post('/api/auth/logout', {}); } catch { /* ignore */ }
        setCsrfToken(null);
        state.user = null;
        state.warung = null;
        bootRender();
      },
      toast,
    });
    return;
  }

  state.route = getRouteFromHash();
  renderShell();
  renderCurrentPage();
  refreshUnreadCount();
}

async function bootSession() {
  if (isStaticPagesWithoutBackend()) {
    state.user = null;
    state.warung = null;
    setCsrfToken(null);
    bootRender();
    return;
  }
  try {
    const data = await api.get('/api/auth/me', { skipAuthRedirect: true });
    state.user = data.user;
    state.warung = data.warung;
    state.settings = data.settings;
    setCsrfToken(data.csrfToken);
  } catch (err) {
    if (err.status === 401) {
      state.user = null;
      state.warung = null;
      setCsrfToken(null);
    } else {
      toast(err.message || 'Gagal memuat sesi.', 'error');
    }
  }
  bootRender();
}

setUnauthorizedHandler(() => {
  state.user = null;
  state.warung = null;
  state.unreadCount = 0;
  resetCounters();
  setCsrfToken(null);
  bootRender();
  toast('Sesi Anda telah berakhir. Silakan login kembali.', 'warning');
});

window.addEventListener('hashchange', () => {
  if (state.user && state.warung?.status_onboarding === 'selesai') {
    const next = getRouteFromHash();
    if (next !== state.route) {
      state.route = next;
      closeSidebar();
      renderCurrentPage();
    }
  }
});

initMotionEngine();
initPwa();
bootSession();
