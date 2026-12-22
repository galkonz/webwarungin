import { getDb } from '../db.js';
import { computePeriodReports, getInventoryAccuracyWarnings } from '../accounting/reports.js';
import { buildReportModel, generatePdfBuffer, generateXlsxBuffer } from '../services/exporter.js';
import { sendBinary, sendJson } from '../utils/http.js';
import { getWibMonthRange, toWibDateKey } from '../utils/time.js';
import { HttpError, requireDateKey, requireEnum } from '../utils/validate.js';

function resolveRange(query) {
  const today = toWibDateKey();
  const defRange = getWibMonthRange(today);
  const start = requireDateKey(query.get('start') || defRange.start, 'Tanggal awal');
  const end = requireDateKey(query.get('end') || today, 'Tanggal akhir');
  if (start > end) {
    throw new HttpError(
      400,
      'Tanggal awal tidak boleh lebih besar dari tanggal akhir.',
      'VALIDATION_ERROR'
    );
  }
  return { start, end };
}

export function handleGetLaporan(req, res, session, query) {
  const { start, end } = resolveRange(query);
  const db = getDb();
  const data = computePeriodReports(db, session.warung.id_warung, start, end);
  const warnings = getInventoryAccuracyWarnings(db, session.warung);
  sendJson(res, 200, {
    warung: {
      nama_warung: session.warung.nama_warung,
      alamat: session.warung.alamat,
      no_telepon: session.warung.no_telepon,
    },
    peringatan_akurasi: warnings,
    ...data,
  });
}

export function handleExportLaporan(req, res, session, query) {
  const type = requireEnum(
    query.get('type') || 'laba-rugi',
    ['laba-rugi', 'arus-kas', 'persediaan'],
    'Jenis laporan'
  );
  const format = requireEnum(
    query.get('format') || 'pdf',
    ['pdf', 'xlsx'],
    'Format ekspor'
  );
  const { start, end } = resolveRange(query);
  const db = getDb();
  const data = computePeriodReports(db, session.warung.id_warung, start, end);
  const model = buildReportModel(type, data, session.warung.nama_warung);

  if (format === 'xlsx') {
    const buf = generateXlsxBuffer(model);
    return sendBinary(
      res,
      200,
      buf,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      `${model.filenameBase}.xlsx`
    );
  }

  const buf = generatePdfBuffer(model);
  return sendBinary(res, 200, buf, 'application/pdf', `${model.filenameBase}.pdf`);
}
