import { formatRp } from './format.js';

const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isFinePointer = () =>
  window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

// Penyimpanan nilai nominal terakhir (di memori tab saja, BUKAN localStorage)
// agar animasi counter bergerak halus dari nilai sebelumnya menuju nilai DB terbaru.
const lastCounterValues = new Map();

export function resetCounters() {
  lastCounterValues.clear();
}

let initialized = false;

export function initMotionEngine() {
  if (initialized) return;
  initialized = true;

  // Hentikan animasi dekoratif ketika tab tidak terlihat (hemat CPU/baterai).
  const onVis = () => {
    document.documentElement.classList.toggle('page-hidden', document.hidden);
  };
  document.addEventListener('visibilitychange', onVis);
  onVis();

  // Touch / click ripple pada seluruh elemen interaktif
  document.addEventListener('pointerdown', (e) => {
    if (prefersReducedMotion()) return;
    const target = e.target.closest('.btn, .qa-btn, .icon-btn, .nav-item, .stat-card.clickable, .setting-cat, .keu-action-btn, .choice-card');
    if (!target || target.disabled) return;
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const wave = document.createElement('span');
    wave.className = 'ripple-wave';
    wave.style.width = `${size}px`;
    wave.style.height = `${size}px`;
    wave.style.left = `${e.clientX - rect.left - size / 2}px`;
    wave.style.top = `${e.clientY - rect.top - size / 2}px`;
    target.appendChild(wave);
    setTimeout(() => wave.remove(), 580);
  });

  // Efek kursor (glow, card spotlight, gentle magnetic button) — HANYA untuk desktop!
  if (!isFinePointer() || prefersReducedMotion()) return;

  const glow = document.getElementById('cursor-glow');
  let gx = -999;
  let gy = -999;
  let tx = -999;
  let ty = -999;
  let rafId = null;
  let activeMagnetic = null;

  const stepGlow = () => {
    gx += (tx - gx) * 0.16;
    gy += (ty - gy) * 0.16;
    if (glow) {
      glow.style.transform = `translate3d(${gx.toFixed(1)}px, ${gy.toFixed(1)}px, 0)`;
    }
    if (Math.abs(tx - gx) > 0.4 || Math.abs(ty - gy) > 0.4) {
      rafId = requestAnimationFrame(stepGlow);
    } else {
      rafId = null;
    }
  };

  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      tx = e.clientX;
      ty = e.clientY;
      if (glow) {
        glow.classList.add('active');
        if (!rafId) rafId = requestAnimationFrame(stepGlow);
      }

      // Radial spotlight & subtle cursor-reactive shadow pada card
      const card = e.target.closest('.spotlight-card');
      if (card) {
        const r = card.getBoundingClientRect();
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        card.style.setProperty('--mx', `${px.toFixed(1)}px`);
        card.style.setProperty('--my', `${py.toFixed(1)}px`);
        if (card.classList.contains('hover-lift')) {
          const sx = ((px / Math.max(1, r.width)) - 0.5) * -8;
          const sy = ((py / Math.max(1, r.height)) - 0.5) * 4;
          card.style.setProperty('--shx', `${sx.toFixed(1)}px`);
          card.style.setProperty('--shy', `${sy.toFixed(1)}px`);
        }
      }

      // Magnetic button sangat ringan (maks ±4px)
      const mag = e.target.closest('.magnetic-btn');
      if (activeMagnetic && activeMagnetic !== mag) {
        activeMagnetic.style.transform = '';
        activeMagnetic = null;
      }
      if (mag && !mag.disabled) {
        activeMagnetic = mag;
        const r = mag.getBoundingClientRect();
        const dx = ((e.clientX - (r.left + r.width / 2)) / (r.width / 2)) * 4;
        const dy = ((e.clientY - (r.top + r.height / 2)) / (r.height / 2)) * 3;
        mag.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      }
    },
    { passive: true }
  );

  document.addEventListener('pointerout', (e) => {
    if (activeMagnetic && (!e.relatedTarget || !activeMagnetic.contains(e.relatedTarget))) {
      activeMagnetic.style.transform = '';
      activeMagnetic = null;
    }
  });

  document.addEventListener('pointerleave', () => {
    if (glow) glow.classList.remove('active');
    if (activeMagnetic) {
      activeMagnetic.style.transform = '';
      activeMagnetic = null;
    }
  });
}

/**
 * Animated financial counter (400-700ms ease-out cubic).
 * Tidak pernah dijalankan saat hover, selalu berakhir di angka DB sesungguhnya.
 */
export function animateCurrency(el, key, targetValue, { duration = 560, forceFromZero = false } = {}) {
  if (!el) return;
  const end = Math.round(Number(targetValue || 0));
  const hasPrev = lastCounterValues.has(key);
  const start = forceFromZero ? 0 : hasPrev ? lastCounterValues.get(key) : end;
  lastCounterValues.set(key, end);

  if (prefersReducedMotion() || start === end || (!hasPrev && !forceFromZero)) {
    el.textContent = formatRp(end);
    return;
  }

  const startTime = performance.now();
  const diff = end - start;
  const tick = (now) => {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const val = Math.round(start + diff * eased);
    el.textContent = formatRp(val);
    if (t < 1) {
      requestAnimationFrame(tick);
    } else {
      el.textContent = formatRp(end);
    }
  };
  requestAnimationFrame(tick);
}

/** Memicu animasi kilat lembut ketika nilai kalkulasi otomatis berubah. */
export function flashValue(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('value-flash');
  void el.offsetWidth;
  el.classList.add('value-flash');
}

/** Memicu animasi dering ringan pada ikon lonceng notifikasi ketika ada notif baru. */
export function ringNotificationBell() {
  const bell = document.getElementById('btn-notif');
  if (!bell || prefersReducedMotion()) return;
  bell.classList.remove('ringing');
  void bell.offsetWidth;
  bell.classList.add('ringing');
}

/** Helper state loading tombol Simpan Transaksi. */
export function setButtonLoading(btn, isLoading, loadingText = 'Menyimpan...', idleHtml = null) {
  if (!btn) return;
  if (isLoading) {
    if (!btn.dataset.idleHtml) btn.dataset.idleHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span><span>${loadingText}</span>`;
  } else {
    btn.disabled = false;
    btn.innerHTML = idleHtml ?? btn.dataset.idleHtml ?? btn.innerHTML;
    delete btn.dataset.idleHtml;
  }
}

/** Template skeleton loading sesuai identitas Warungin. */
export function dashboardSkeletonHtml() {
  return `
    <div class="bento-dash" aria-busy="true">
      <div class="skeleton skeleton-hero"></div>
      <div class="grid-4">
        <div class="skeleton skeleton-card"></div>
        <div class="skeleton skeleton-card"></div>
        <div class="skeleton skeleton-card"></div>
        <div class="skeleton skeleton-card"></div>
      </div>
      <div class="skeleton" style="height:82px; border-radius:18px"></div>
      <div class="skeleton" style="height:280px; border-radius:20px"></div>
    </div>
  `;
}

export function listSkeletonHtml(count = 4) {
  return `<div aria-busy="true">${'<div class="skeleton skeleton-row"></div>'.repeat(count)}</div>`;
}
