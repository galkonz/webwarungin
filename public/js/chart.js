import { esc, formatRp, formatShortDate } from './format.js';

/**
 * Grafik garis SVG interaktif profesional (tanpa library eksternal).
 * Fitur: smooth line draw, gradient area, animated points, crosshair,
 * tooltip hover/sentuh, dukungan nilai negatif, dan transisi antar-periode.
 */
export function renderLineChart(container, points, metric) {
  if (!container) return;
  if (!Array.isArray(points) || points.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada data grafik.</div>';
    return;
  }

  const values = points.map((p) => Number(p[metric] || 0));
  const width = Math.max(320, Math.min(920, container.clientWidth || 680));
  const height = 268;
  const padL = 68;
  const padR = 18;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  let minVal = Math.min(0, ...values);
  let maxVal = Math.max(0, ...values);
  if (minVal === maxVal) {
    maxVal = 10000;
    minVal = 0;
  } else {
    const span = maxVal - minVal;
    const pad = span * 0.16;
    if (maxVal > 0) maxVal += pad;
    if (minVal < 0) minVal -= pad;
  }

  const xOf = (idx) =>
    points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const yOf = (val) => padT + ((maxVal - val) / (maxVal - minVal)) * plotH;

  // Garis grid horizontal
  const ticks = 4;
  let gridHtml = '';
  for (let i = 0; i <= ticks; i++) {
    const val = minVal + ((maxVal - minVal) * i) / ticks;
    const y = yOf(val);
    gridHtml += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E6EEEC" stroke-width="1"/>`;
    gridHtml += `<text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#64748B">${esc(formatCompactRp(val))}</text>`;
  }

  // Garis nol tegas jika grafik mendukung / memuat nilai negatif
  const zeroY = yOf(0);
  let zeroLineHtml = '';
  if (minVal < 0 && maxVal > 0) {
    zeroLineHtml = `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${width - padR}" y2="${zeroY.toFixed(1)}" stroke="#94A3B8" stroke-width="1.3" stroke-dasharray="5 4"/>`;
  }

  // Label tanggal X-axis
  const step = points.length <= 7 ? 1 : points.length <= 14 ? 2 : 5;
  let xLabelsHtml = '';
  points.forEach((p, idx) => {
    if (idx % step === 0 || idx === points.length - 1) {
      const x = xOf(idx);
      xLabelsHtml += `<text x="${x.toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#64748B">${esc(formatShortDate(p.tanggal))}</text>`;
    }
  });

  const lineColor = metric === 'laba_bersih' ? '#0D9488' : '#059669';
  const gradId = `wg-area-${metric}-${points.length}`;
  const coords = points.map((p, idx) => ({
    x: xOf(idx),
    y: yOf(Number(p[metric] || 0)),
    val: Number(p[metric] || 0),
    tanggal: p.tanggal,
  }));

  const pathD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${pathD} L ${coords[coords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`;

  // Estimasi panjang path untuk animasi smooth draw
  let pathLen = 0;
  for (let i = 1; i < coords.length; i++) {
    pathLen += Math.hypot(coords[i].x - coords[i - 1].x, coords[i].y - coords[i - 1].y);
  }
  const lenVal = Math.max(100, Math.ceil(pathLen + 40));

  const dotsHtml = coords
    .map((c, idx) => {
      const baseR = points.length > 20 ? 3 : 4.2;
      const delay = Math.min(idx * 24, 420);
      return `<circle class="chart-dot" data-idx="${idx}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${baseR}" fill="${c.val < 0 ? '#EF4444' : lineColor}" stroke="#FFFFFF" stroke-width="2" style="animation-delay:${delay}ms"/>`;
    })
    .join('');

  container.innerHTML = `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Grafik ${metric === 'laba_bersih' ? 'Laba Bersih' : 'Penjualan'} harian">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="${padT}" x2="0" y2="${height - padB}" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="${lineColor}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${lineColor}" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        ${gridHtml}
        ${zeroLineHtml}
        <line id="chart-crosshair" x1="0" y1="${padT}" x2="0" y2="${height - padB}" stroke="${lineColor}" stroke-opacity="0.4" stroke-width="1.4" stroke-dasharray="4 3" style="opacity:0"/>
        <path d="${areaD}" fill="url(#${gradId})"/>
        <path class="chart-line-anim" d="${pathD}" fill="none" stroke="${lineColor}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" style="stroke-dasharray:${lenVal}; stroke-dashoffset:${lenVal}; --path-len:${lenVal}"/>
        ${dotsHtml}
        ${xLabelsHtml}
        <rect id="chart-hit" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>
      </svg>
      <div class="chart-tooltip hidden" id="chart-tooltip"></div>
    </div>
  `;

  const wrap = container.querySelector('.chart-wrap');
  const svg = wrap.querySelector('svg');
  const hit = wrap.querySelector('#chart-hit');
  const crosshair = wrap.querySelector('#chart-crosshair');
  const tip = wrap.querySelector('#chart-tooltip');
  const dots = [...wrap.querySelectorAll('.chart-dot')];
  const metricLabel = metric === 'laba_bersih' ? 'Laba Bersih' : 'Penjualan';

  let activeIdx = -1;
  const focusPoint = (clientX) => {
    const svgRect = svg.getBoundingClientRect();
    const relX = ((clientX - svgRect.left) / svgRect.width) * width;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const d = Math.abs(coords[i].x - relX);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    if (best === activeIdx && !tip.classList.contains('hidden')) return;
    activeIdx = best;
    const c = coords[best];

    crosshair.setAttribute('x1', c.x.toFixed(1));
    crosshair.setAttribute('x2', c.x.toFixed(1));
    crosshair.style.opacity = '1';

    dots.forEach((dot, i) => {
      const baseR = points.length > 20 ? 3 : 4.2;
      dot.setAttribute('r', i === best ? String(baseR + 2.4) : String(baseR));
      dot.classList.toggle('active', i === best);
    });

    tip.innerHTML = `<div class="chart-tooltip-date">${esc(formatShortDate(c.tanggal))} • ${esc(metricLabel)}</div><div class="chart-tooltip-val ${c.val < 0 ? 'neg' : ''}">${esc(formatRp(c.val))}</div>`;
    tip.classList.remove('hidden');

    const wrapRect = wrap.getBoundingClientRect();
    const px = (c.x / width) * wrapRect.width;
    const py = (c.y / height) * wrapRect.height;
    const left = Math.max(4, Math.min(wrapRect.width - tip.offsetWidth - 4, px - tip.offsetWidth / 2));
    const top = py > 64 ? py - tip.offsetHeight - 12 : py + 14;
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(4, top)}px`;
  };

  const clearFocus = () => {
    activeIdx = -1;
    crosshair.style.opacity = '0';
    tip.classList.add('hidden');
    const baseR = points.length > 20 ? 3 : 4.2;
    dots.forEach((dot) => {
      dot.setAttribute('r', String(baseR));
      dot.classList.remove('active');
    });
  };

  hit.addEventListener('pointermove', (e) => focusPoint(e.clientX));
  hit.addEventListener('pointerdown', (e) => focusPoint(e.clientX));
  hit.addEventListener('pointerleave', clearFocus);
  wrap.addEventListener('mouseleave', clearFocus);
}

function formatCompactRp(val) {
  const num = Number(val || 0);
  const neg = num < 0;
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${neg ? '-' : ''}Rp${(abs / 1_000_000).toFixed(1).replace('.0', '')}jt`;
  if (abs >= 1_000) return `${neg ? '-' : ''}Rp${Math.round(abs / 1_000)}rb`;
  return `${neg ? '-' : ''}Rp${Math.round(abs)}`;
}
