import { idNum } from '../db.js';
import { formatQty } from '../accounting/decimal.js';
import { computeStockStatus } from '../accounting/engine.js';
import { nowIso } from '../utils/time.js';
import { getOrInitVapidKeys, sendWebPush } from './webPush.js';

/**
 * Mengevaluasi transisi status stok setiap barang yang terpengaruh.
 * - aman -> menipis: kirim 1x notifikasi stok_menipis
 * - menipis -> menipis: JANGAN kirim ulang
 * - menipis/aman -> habis: kirim 1x notifikasi stok_habis
 * - habis -> habis: JANGAN kirim ulang
 * - menipis/habis -> aman: reset state agar notifikasi aktif lagi jika turun nanti
 *
 * Mengembalikan daftar payload push yang perlu dikirim di luar transaksi DB.
 */
export function evaluateStockTransitionAlerts(db, idWarung, itemIds = null) {
  const warung = db
    .prepare('SELECT id_warung, id_user, nama_warung FROM warung WHERE id_warung = ?')
    .get(idWarung);
  if (!warung) return [];

  const settings = db
    .prepare('SELECT * FROM pengaturan WHERE id_warung = ?')
    .get(idWarung) || {
    notifikasi_aplikasi: 1,
    notifikasi_perangkat: 1,
    notifikasi_stok_menipis: 1,
    notifikasi_stok_habis: 1,
  };

  let items;
  if (Array.isArray(itemIds) && itemIds.length > 0) {
    const placeholders = itemIds.map(() => '?').join(',');
    items = db
      .prepare(
        `SELECT * FROM barang WHERE id_warung = ? AND id_barang IN (${placeholders}) AND status_barang = 'aktif'`
      )
      .all(idWarung, ...itemIds);
  } else {
    items = db
      .prepare("SELECT * FROM barang WHERE id_warung = ? AND status_barang = 'aktif'")
      .all(idWarung);
  }

  const getState = db.prepare('SELECT last_state FROM inventory_state_alerts WHERE id_barang = ?');
  const upsertState = db.prepare(`
    INSERT INTO inventory_state_alerts (id_barang, id_warung, last_state, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id_barang) DO UPDATE SET last_state = excluded.last_state, updated_at = excluded.updated_at
  `);
  const insertNotif = db.prepare(`
    INSERT INTO notifikasi (id_warung, id_barang, jenis_notifikasi, judul, pesan, status_baca, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `);

  const now = nowIso();
  const pushQueue = [];

  for (const item of items) {
    const idBarang = idNum(item.id_barang);
    const currentState = computeStockStatus(item.stok_saat_ini_milli, item.stok_minimum_milli);
    const prevRow = getState.get(idBarang);
    const prevState = prevRow ? prevRow.last_state : 'aman';

    if (currentState === prevState) continue;

    // Selalu simpan transisi state (termasuk saat kembali ke 'aman').
    upsertState.run(idBarang, idWarung, currentState, now);

    if (currentState === 'aman') continue;

    const isHabis = currentState === 'habis';
    const typeAllowed = isHabis
      ? Boolean(settings.notifikasi_stok_habis)
      : Boolean(settings.notifikasi_stok_menipis);
    if (!typeAllowed) continue;

    const judul = isHabis
      ? `Stok Habis: ${item.nama_barang}`
      : `Stok Menipis: ${item.nama_barang}`;
    const pesan = isHabis
      ? `Stok ${item.nama_barang} sudah habis (0 ${item.satuan}). Segera lakukan pengisian ulang melalui menu Barang Masuk.`
      : `Stok ${item.nama_barang} tersisa ${formatQty(item.stok_saat_ini_milli)} ${item.satuan} (batas minimum ${formatQty(item.stok_minimum_milli)} ${item.satuan}).`;
    const jenis = isHabis ? 'stok_habis' : 'stok_menipis';

    if (settings.notifikasi_aplikasi) {
      insertNotif.run(idWarung, idBarang, jenis, judul, pesan, now);
    }

    if (settings.notifikasi_perangkat) {
      pushQueue.push({
        idUser: idNum(warung.id_user),
        payload: {
          title: judul,
          body: pesan,
          tag: `warungin-stok-${idBarang}-${jenis}`,
          url: './#pantau-stok',
        },
      });
    }
  }

  return pushQueue;
}

/**
 * Mengirim push notification secara asinkron tanpa menggagalkan transaksi utama.
 * Subscription yang sudah tidak valid (404/410) dinonaktifkan otomatis.
 */
export async function dispatchPushQueue(db, pushQueue) {
  if (!pushQueue || pushQueue.length === 0) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;

  let vapidKeys;
  try {
    vapidKeys = getOrInitVapidKeys(db);
  } catch {
    return { sent: 0, failed: pushQueue.length };
  }

  for (const job of pushQueue) {
    const subs = db
      .prepare('SELECT * FROM push_subscriptions WHERE id_user = ? AND status_aktif = 1')
      .all(job.idUser);
    for (const sub of subs) {
      try {
        const res = await sendWebPush(sub, job.payload, vapidKeys);
        if (res.ok) {
          sent += 1;
        } else {
          failed += 1;
          if (res.gone) {
            db.prepare('UPDATE push_subscriptions SET status_aktif = 0, updated_at = ? WHERE id_subscription = ?')
              .run(nowIso(), sub.id_subscription);
          }
        }
      } catch {
        failed += 1;
      }
    }
  }
  return { sent, failed };
}
