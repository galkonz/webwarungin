import { getDb } from '../db.js';
import { computeDashboardData } from '../accounting/reports.js';
import { sendJson } from '../utils/http.js';

export function handleDashboard(req, res, session, query) {
  const days = query.get('days') || '7';
  const data = computeDashboardData(getDb(), session.warung.id_warung, { days });
  sendJson(res, 200, data);
}
