import { api } from './api.js';

let swRegistration = null;
let waitingWorker = null;
let deferredInstallPrompt = null;

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function initPwa() {
  const offlineBanner = document.getElementById('offline-banner');
  const updateBanner = document.getElementById('update-banner');
  const btnApplyUpdate = document.getElementById('btn-apply-update');

  const syncOnline = () => {
    if (navigator.onLine) offlineBanner?.classList.add('hidden');
    else offlineBanner?.classList.remove('hidden');
  };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  if (btnApplyUpdate) {
    btnApplyUpdate.addEventListener('click', () => {
      if (waitingWorker) {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      }
    });
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        swRegistration = reg;
        if (reg.waiting) {
          waitingWorker = reg.waiting;
          updateBanner?.classList.remove('hidden');
        }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = nw;
              updateBanner?.classList.remove('hidden');
            }
          });
        });
      })
      .catch(() => {});

    let refreshed = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshed) return;
      refreshed = true;
      window.location.reload();
    });
  }
}

export function canInstallPwa() {
  return Boolean(deferredInstallPrompt);
}

export async function promptInstallPwa() {
  if (!deferredInstallPrompt) return false;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  return choice.outcome === 'accepted';
}

export function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function getCurrentPushSubscription() {
  if (!isPushSupported()) return null;
  const reg = swRegistration || (await navigator.serviceWorker.ready);
  return reg.pushManager.getSubscription();
}

export async function subscribeDevicePush() {
  if (!isPushSupported()) {
    throw new Error('Browser atau perangkat ini belum mendukung notifikasi push. Notifikasi dalam aplikasi tetap aktif.');
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error('Izin notifikasi perangkat ditolak. Notifikasi dalam aplikasi tetap berfungsi.');
  }
  const reg = swRegistration || (await navigator.serviceWorker.ready);
  const { publicKey } = await api.get('/api/push/vapid-public-key');
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
  const json = sub.toJSON();
  await api.post('/api/push/subscribe', {
    endpoint: json.endpoint,
    keys: json.keys,
  });
  return sub;
}

export async function unsubscribeDevicePush() {
  const sub = await getCurrentPushSubscription();
  if (!sub) return false;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await api.post('/api/push/unsubscribe', { endpoint });
  return true;
}
