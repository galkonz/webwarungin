import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function renderWarunginIcon(size, { maskable = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = maskable ? 0 : size * 0.22;
  const bgR = 0x1b, bgG = 0x5e, bgB = 0x20;
  const fgR = 0xff, fgG = 0xff, fgB = 0xff;
  const accR = 0x81, accG = 0xc7, accB = 0x84;

  // Geometri huruf "W" tegas di tengah (aman untuk maskable safe zone 80%)
  const pad = maskable ? 0.25 : 0.2;
  const x0 = size * pad;
  const x4 = size * (1 - pad);
  const midX = size * 0.5;
  const x1 = x0 + (x4 - x0) * 0.24;
  const x3 = x0 + (x4 - x0) * 0.76;
  const yTop = size * (maskable ? 0.31 : 0.27);
  const yBot = size * (maskable ? 0.69 : 0.73);
  const yMid = size * 0.48;
  const stroke = size * (maskable ? 0.058 : 0.068);

  const segments = [
    [x0, yTop, x1, yBot],
    [x1, yBot, midX, yMid],
    [midX, yMid, x3, yBot],
    [x3, yBot, x4, yTop],
  ];

  // Garis aksen kecil di bawah W
  const barY = size * (maskable ? 0.79 : 0.83);
  const barHalf = size * 0.14;
  const barH = size * 0.022;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      // Rounded rect alpha
      let alpha = 1;
      if (radius > 0) {
        const cx = Math.min(Math.max(px, radius), size - radius);
        const cy = Math.min(Math.max(py, radius), size - radius);
        const d = Math.hypot(px - cx, py - cy) - radius;
        if (d > 0.7) alpha = 0;
        else if (d > -0.7) alpha = 1 - (d + 0.7) / 1.4;
      }
      if (alpha <= 0) continue;

      // Gradient hijau lembut
      const grad = y / size;
      let r = Math.round(bgR + (0x2e - bgR) * (1 - grad) * 0.8);
      let g = Math.round(bgG + (0x7d - bgG) * (1 - grad) * 0.8);
      let b = Math.round(bgB + (0x32 - bgB) * (1 - grad) * 0.8);

      // Jarak ke segmen W
      let minDist = Infinity;
      for (const [ax, ay, bx, by] of segments) {
        const d = distToSegment(px, py, ax, ay, bx, by);
        if (d < minDist) minDist = d;
      }
      const wCover = Math.max(0, Math.min(1, 1 - (minDist - stroke + 0.8) / 1.6));
      if (wCover > 0) {
        r = Math.round(r * (1 - wCover) + fgR * wCover);
        g = Math.round(g * (1 - wCover) + fgG * wCover);
        b = Math.round(b * (1 - wCover) + fgB * wCover);
      }

      // Aksen bar hijau muda
      const barDist = distToSegment(px, py, midX - barHalf, barY, midX + barHalf, barY);
      const barCover = Math.max(0, Math.min(1, 1 - (barDist - barH + 0.8) / 1.6));
      if (barCover > 0) {
        r = Math.round(r * (1 - barCover) + accR * barCover);
        g = Math.round(g * (1 - barCover) + accG * barCover);
        b = Math.round(b * (1 - barCover) + accB * barCover);
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }

  return encodePng(size, size, rgba);
}

const specs = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'icon-maskable-512.png', size: 512, maskable: true },
  { name: 'apple-touch-icon.png', size: 180, maskable: true },
];

for (const s of specs) {
  const buf = renderWarunginIcon(s.size, { maskable: s.maskable });
  const fp = path.join(outDir, s.name);
  fs.writeFileSync(fp, buf);
  console.log(`[icons] Dibuat: ${fp} (${buf.length} bytes)`);
}
