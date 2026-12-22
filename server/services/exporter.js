import zlib from 'node:zlib';
import { formatWibDate, formatWibDateTime } from '../utils/time.js';
import { formatRupiah } from '../accounting/decimal.js';

// ============================================================
// CRC32 helper (untuk ZIP/OOXML .xlsx)
// ============================================================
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

// ============================================================
// Minimal Valid ZIP Builder (untuk file .xlsx OOXML asli)
// ============================================================
function createZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8');
    const compressed = zlib.deflateRawSync(dataBuf);
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5521, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5521, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(idx) {
  let s = '';
  let n = idx + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Membangun tabel terstruktur untuk laporan tertentu (dipakai bersama oleh PDF dan XLSX).
 */
export function buildReportModel(type, reportData, warungName) {
  const periodeStr = `${formatWibDate(reportData.periode.start)} s.d. ${formatWibDate(reportData.periode.end)}`;
  const printedAt = formatWibDateTime(new Date().toISOString());

  if (type === 'laba-rugi') {
    const lr = reportData.laba_rugi;
    return {
      title: 'Laporan Laba Rugi',
      filenameBase: `warungin-laba-rugi-${reportData.periode.start}-${reportData.periode.end}`,
      sheetName: 'Laba Rugi',
      warungName,
      periodeStr,
      printedAt,
      columns: [
        { header: 'Komponen', width: 42, align: 'left', kind: 'text' },
        { header: 'Nominal (Rp)', width: 22, align: 'right', kind: 'currency' },
      ],
      rows: [
        { cells: ['Total Penjualan', lr.total_penjualan], style: 'normal' },
        { cells: ['Harga Pokok Penjualan (HPP)', -lr.total_hpp], style: 'normal' },
        { cells: ['Laba Kotor', lr.laba_kotor], style: 'subtotal' },
        { cells: ['Pemasukan Lainnya', lr.pemasukan_lainnya], style: 'normal' },
        { cells: ['Keuntungan Penyesuaian Persediaan', lr.keuntungan_penyesuaian], style: 'normal' },
        { cells: ['Pengeluaran Operasional', -lr.pengeluaran_operasional], style: 'normal' },
        { cells: ['Kerugian Persediaan (Rusak/Hilang)', -lr.kerugian_persediaan], style: 'normal' },
        { cells: ['Laba Bersih', lr.laba_bersih], style: 'total' },
      ],
      note: 'Catatan: Pembelian persediaan, tambahan modal, dan pengambilan pribadi tidak dimasukkan ke Laporan Laba Rugi.',
    };
  }

  if (type === 'arus-kas') {
    const ak = reportData.arus_kas;
    return {
      title: 'Laporan Arus Kas',
      filenameBase: `warungin-arus-kas-${reportData.periode.start}-${reportData.periode.end}`,
      sheetName: 'Arus Kas',
      warungName,
      periodeStr,
      printedAt,
      columns: [
        { header: 'Komponen Arus Kas', width: 42, align: 'left', kind: 'text' },
        { header: 'Nominal (Rp)', width: 22, align: 'right', kind: 'currency' },
      ],
      rows: [
        { cells: ['Saldo Kas Awal Periode', ak.saldo_kas_awal], style: 'subtotal' },
        { cells: ['Penerimaan dari Penjualan', ak.penerimaan_penjualan], style: 'normal' },
        { cells: ['Pemasukan Lainnya', ak.pemasukan_lainnya], style: 'normal' },
        { cells: ['Tambahan Modal', ak.tambahan_modal], style: 'normal' },
        { cells: ['Total Kas Masuk', ak.total_kas_masuk], style: 'subtotal' },
        { cells: ['Pengeluaran Pembelian Barang', -ak.pembelian_barang], style: 'normal' },
        { cells: ['Pengeluaran Operasional', -ak.pengeluaran_operasional], style: 'normal' },
        { cells: ['Pengambilan Pribadi', -ak.pengambilan_pribadi], style: 'normal' },
        { cells: ['Total Kas Keluar', -ak.total_kas_keluar], style: 'subtotal' },
        { cells: ['Perubahan Kas Bersih', ak.perubahan_kas_bersih], style: 'subtotal' },
        { cells: ['Saldo Kas Akhir Periode', ak.saldo_kas_akhir], style: 'total' },
      ],
      note: 'Rumus: Saldo kas akhir = saldo kas awal periode + total kas masuk - total kas keluar.',
    };
  }

  const p = reportData.persediaan;
  const rows = p.items.map((it) => ({
    cells: [
      it.nama_barang,
      it.satuan,
      it.stok_awal,
      it.barang_masuk,
      it.barang_keluar,
      it.penyesuaian_stok,
      it.stok_akhir,
      it.harga_modal_rata_rata,
      it.nilai_persediaan,
    ],
    style: 'normal',
  }));
  rows.push({
    cells: ['TOTAL NILAI PERSEDIAAN AKHIR', '', '', '', '', '', '', '', p.total_nilai_persediaan],
    style: 'total',
  });

  return {
    title: 'Laporan Persediaan',
    filenameBase: `warungin-persediaan-${reportData.periode.start}-${reportData.periode.end}`,
    sheetName: 'Persediaan',
    warungName,
    periodeStr,
    printedAt,
    landscape: true,
    columns: [
      { header: 'Nama Barang', width: 24, align: 'left', kind: 'text' },
      { header: 'Satuan', width: 9, align: 'left', kind: 'text' },
      { header: 'Awal', width: 8, align: 'right', kind: 'qty' },
      { header: 'Masuk', width: 8, align: 'right', kind: 'qty' },
      { header: 'Keluar', width: 8, align: 'right', kind: 'qty' },
      { header: 'Penyesuaian', width: 11, align: 'right', kind: 'qty' },
      { header: 'Akhir', width: 8, align: 'right', kind: 'qty' },
      { header: 'Modal Rata2', width: 15, align: 'right', kind: 'currency' },
      { header: 'Nilai Akhir', width: 16, align: 'right', kind: 'currency' },
    ],
    rows,
    note: 'Metode penilaian persediaan: Moving Average (Rata-Rata Bergerak). Nilai = Stok Akhir x Harga Modal Rata-Rata.',
  };
}

/**
 * Menghasilkan file Excel (.xlsx) OOXML asli dengan styling rapi, lebar kolom, dan format Rupiah.
 */
export function generateXlsxBuffer(model) {
  const sharedStrings = [];
  const ssIndex = new Map();
  function addString(val) {
    const str = String(val ?? '');
    if (ssIndex.has(str)) return ssIndex.get(str);
    const idx = sharedStrings.length;
    sharedStrings.push(str);
    ssIndex.set(str, idx);
    return idx;
  }

  const colCount = model.columns.length;
  const colsXml = model.columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width + 2}" customWidth="1"/>`)
    .join('');

  // Style indices:
  // 0 = normal text, 1 = title bold green, 2 = meta, 3 = header (green bg white bold),
  // 4 = normal currency, 5 = subtotal text bold, 6 = subtotal currency bold,
  // 7 = total text bold green bg, 8 = total currency bold green bg,
  // 9 = qty normal, 10 = note italic
  const rowsXml = [];
  let rIdx = 1;

  const strCell = (c, r, text, style = 0) =>
    `<c r="${colLetter(c)}${r}" t="s" s="${style}"><v>${addString(text)}</v></c>`;
  const numCell = (c, r, num, style = 4) =>
    `<c r="${colLetter(c)}${r}" s="${style}"><v>${Number(num)}</v></c>`;

  rowsXml.push(`<row r="${rIdx}" ht="24" customHeight="1">${strCell(0, rIdx, `${model.warungName} — ${model.title}`, 1)}</row>`);
  rIdx++;
  rowsXml.push(`<row r="${rIdx}">${strCell(0, rIdx, `Periode: ${model.periodeStr}`, 2)}</row>`);
  rIdx++;
  rowsXml.push(`<row r="${rIdx}">${strCell(0, rIdx, `Dicetak: ${model.printedAt} | Aplikasi: Warungin v1.0`, 2)}</row>`);
  rIdx++;
  rIdx++; // blank row

  const headerCells = model.columns.map((c, ci) => strCell(ci, rIdx, c.header, 3)).join('');
  rowsXml.push(`<row r="${rIdx}" ht="22" customHeight="1">${headerCells}</row>`);
  rIdx++;

  for (const row of model.rows) {
    const isTotal = row.style === 'total';
    const isSub = row.style === 'subtotal';
    const cells = row.cells
      .map((val, ci) => {
        const col = model.columns[ci];
        if (val === '' || val === null || val === undefined) {
          return strCell(ci, rIdx, '', isTotal ? 7 : isSub ? 5 : 0);
        }
        if (col.kind === 'currency' && typeof val === 'number') {
          return numCell(ci, rIdx, val, isTotal ? 8 : isSub ? 6 : 4);
        }
        if (col.kind === 'qty' && typeof val === 'number') {
          return numCell(ci, rIdx, val, isTotal ? 8 : isSub ? 6 : 9);
        }
        return strCell(ci, rIdx, String(val), isTotal ? 7 : isSub ? 5 : 0);
      })
      .join('');
    rowsXml.push(`<row r="${rIdx}" ht="19" customHeight="1">${cells}</row>`);
    rIdx++;
  }

  rIdx++;
  rowsXml.push(`<row r="${rIdx}">${strCell(0, rIdx, model.note, 10)}</row>`);

  const lastCol = colLetter(colCount - 1);
  const merges = [
    `<mergeCell ref="A1:${lastCol}1"/>`,
    `<mergeCell ref="A2:${lastCol}2"/>`,
    `<mergeCell ref="A3:${lastCol}3"/>`,
    `<mergeCell ref="A${rIdx}:${lastCol}${rIdx}"/>`,
  ].join('');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <mergeCells count="4">${merges}</mergeCells>
  <pageSetup orientation="${model.landscape ? 'landscape' : 'portrait'}" paperSize="9"/>
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="&quot;Rp&quot;#,##0;(&quot;Rp&quot;#,##0);&quot;Rp&quot;0"/>
    <numFmt numFmtId="165" formatCode="#,##0.###"/>
  </numFmts>
  <fonts count="6">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF1F2937"/></font>
    <font><b/><sz val="14"/><name val="Calibri"/><color rgb="FF1B5E20"/></font>
    <font><sz val="9"/><name val="Calibri"/><color rgb="FF6B7280"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF111827"/></font>
    <font><i/><sz val="9"/><name val="Calibri"/><color rgb="FF4B5563"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1B5E20"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F5E9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE5E7EB"/></left>
      <right style="thin"><color rgb="FFE5E7EB"/></right>
      <top style="thin"><color rgb="FFE5E7EB"/></top>
      <bottom style="thin"><color rgb="FFE5E7EB"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="11">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="4" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="0" applyFont="1"><alignment vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;

  const ssXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">
${sharedStrings.map((s) => `<si><t xml:space="preserve">${xmlEscape(s)}</t></si>`).join('\n')}
</sst>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const wbXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${xmlEscape(model.sheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

  return createZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'xl/workbook.xml', data: wbXml },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/styles.xml', data: stylesXml },
    { name: 'xl/sharedStrings.xml', data: ssXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
  ]);
}

// ============================================================
// Pure Node.js PDF 1.4 Generator (Multi-page, clean tables)
// ============================================================
function pdfEscapeText(str) {
  // Konversi ke ASCII/WinAnsi aman untuk font Helvetica standar
  return String(str ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function approxTextWidth(text, fontSize) {
  return String(text ?? '').length * fontSize * 0.52;
}

function formatCellForPdf(val, kind) {
  if (val === '' || val === null || val === undefined) return '';
  if (kind === 'currency' && typeof val === 'number') {
    return formatRupiah(val, { fromMicro: false });
  }
  if (kind === 'qty' && typeof val === 'number') {
    return String(val).replace('.', ',');
  }
  return String(val);
}

function truncateToFit(text, maxWidthPt, fontSize) {
  const maxChars = Math.max(4, Math.floor(maxWidthPt / (fontSize * 0.52)));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 2)}..`;
}

export function generatePdfBuffer(model) {
  // A4: 595 x 842 pt (portrait) or 842 x 595 pt (landscape)
  const pageW = model.landscape ? 842 : 595;
  const pageH = model.landscape ? 595 : 842;
  const margin = 38;
  const tableW = pageW - margin * 2;
  const totalWeight = model.columns.reduce((s, c) => s + c.width, 0);
  const colWidths = model.columns.map((c) => (c.width / totalWeight) * tableW);
  const colXs = [];
  let accX = margin;
  for (const w of colWidths) {
    colXs.push(accX);
    accX += w;
  }

  const rowH = 22;
  const headerH = 24;
  const pages = [];

  let ops = [];
  let y = pageH - margin;

  function drawHeader() {
    ops.push('0.106 0.369 0.125 rg'); // #1b5e20
    ops.push(`${margin} ${y - 6} ${tableW} 4 re f`);
    y -= 24;
    ops.push(`BT /F2 16 Tf ${margin} ${y} Td (${pdfEscapeText(model.warungName)}) Tj ET`);
    y -= 18;
    ops.push('0.12 0.16 0.22 rg');
    ops.push(`BT /F2 12 Tf ${margin} ${y} Td (${pdfEscapeText(model.title)}) Tj ET`);
    y -= 15;
    ops.push('0.35 0.40 0.45 rg');
    ops.push(
      `BT /F1 9 Tf ${margin} ${y} Td (${pdfEscapeText(`Periode: ${model.periodeStr}   |   Dicetak: ${model.printedAt}   |   Warungin v1.0`)}) Tj ET`
    );
    y -= 18;
  }

  function drawTableHeader() {
    ops.push('0.106 0.369 0.125 rg');
    ops.push(`${margin} ${y - headerH} ${tableW} ${headerH} re f`);
    ops.push('1 1 1 rg');
    model.columns.forEach((col, i) => {
      const fs = model.landscape ? 8.5 : 9.5;
      const txt = truncateToFit(col.header, colWidths[i] - 8, fs);
      const tw = approxTextWidth(txt, fs);
      const tx =
        col.align === 'right' ? colXs[i] + colWidths[i] - tw - 5 : colXs[i] + 5;
      ops.push(`BT /F2 ${fs} Tf ${tx.toFixed(1)} ${(y - 15).toFixed(1)} Td (${pdfEscapeText(txt)}) Tj ET`);
    });
    y -= headerH;
  }

  function startNewPage() {
    if (ops.length > 0) pages.push(ops);
    ops = [];
    y = pageH - margin;
    drawHeader();
    drawTableHeader();
  }

  startNewPage();

  for (const row of model.rows) {
    if (y - rowH < margin + 40) startNewPage();

    if (row.style === 'total') {
      ops.push('0.91 0.96 0.91 rg'); // #e8f5e9
      ops.push(`${margin} ${y - rowH} ${tableW} ${rowH} re f`);
    } else if (row.style === 'subtotal') {
      ops.push('0.95 0.96 0.97 rg'); // #f3f4f6
      ops.push(`${margin} ${y - rowH} ${tableW} ${rowH} re f`);
    }
    ops.push('0.87 0.89 0.91 RG 0.5 w');
    ops.push(`${margin} ${y - rowH} ${tableW} ${rowH} re S`);

    const font = row.style === 'normal' ? '/F1' : '/F2';
    const fs = model.landscape ? 8 : 9.5;
    ops.push(row.style === 'total' ? '0.07 0.25 0.08 rg' : '0.12 0.16 0.22 rg');

    model.columns.forEach((col, i) => {
      const raw = formatCellForPdf(row.cells[i], col.kind);
      const txt = truncateToFit(raw, colWidths[i] - 8, fs);
      const tw = approxTextWidth(txt, fs);
      const tx =
        col.align === 'right' ? colXs[i] + colWidths[i] - tw - 5 : colXs[i] + 5;
      ops.push(`BT ${font} ${fs} Tf ${tx.toFixed(1)} ${(y - 14.5).toFixed(1)} Td (${pdfEscapeText(txt)}) Tj ET`);
    });
    y -= rowH;
  }

  y -= 16;
  ops.push('0.35 0.40 0.45 rg');
  const noteTxt = truncateToFit(model.note, tableW, 8.5);
  ops.push(`BT /F1 8.5 Tf ${margin} ${Math.max(margin + 16, y).toFixed(1)} Td (${pdfEscapeText(noteTxt)}) Tj ET`);
  pages.push(ops);

  // Build PDF objects
  const totalPages = pages.length;
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  // 1: Catalog, 2: Pages placeholder, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold)
  const catalogId = addObj('');
  const pagesId = addObj('');
  const font1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const font2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds = [];
  pages.forEach((pageOps, idx) => {
    // Footer nomor halaman
    const footer = `Halaman ${idx + 1} dari ${totalPages}`;
    pageOps.push('0.45 0.50 0.55 rg');
    pageOps.push(
      `BT /F1 8 Tf ${(pageW - margin - approxTextWidth(footer, 8)).toFixed(1)} 22 Td (${pdfEscapeText(footer)}) Tj ET`
    );
    const streamData = pageOps.join('\n');
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(streamData, 'latin1')} >>\nstream\n${streamData}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${font1Id} 0 R /F2 ${font2Id} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets = [0];
  let cursor = chunks[0].length;

  objects.forEach((body, idx) => {
    offsets.push(cursor);
    const part = Buffer.from(`${idx + 1} 0 obj\n${body}\nendobj\n`, 'latin1');
    chunks.push(part);
    cursor += part.length;
  });

  const xrefOffset = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));

  return Buffer.concat(chunks);
}
