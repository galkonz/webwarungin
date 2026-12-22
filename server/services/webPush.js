import crypto from 'node:crypto';
import { config } from '../config.js';
import { getDb } from '../db.js';
import { nowIso } from '../utils/time.js';

function b64urlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function b64urlDecode(str) {
  return Buffer.from(str, 'base64url');
}

/** Membuat pasangan kunci VAPID P-256 baru dalam format base64url (sesuai standar Web Push). */
export function generateVapidKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const publicKey = b64urlEncode(ecdh.getPublicKey(null, 'uncompressed')); // 65 bytes
  const privateKey = b64urlEncode(ecdh.getPrivateKey()); // 32 bytes
  return { publicKey, privateKey };
}

/** Mendapatkan kunci VAPID dari env var atau membuat & menyimpan otomatis di app_config. */
export function getOrInitVapidKeys(db = getDb()) {
  if (config.vapidPublicKey && config.vapidPrivateKey) {
    return {
      publicKey: config.vapidPublicKey,
      privateKey: config.vapidPrivateKey,
      subject: config.vapidSubject,
    };
  }
  const pubRow = db
    .prepare("SELECT config_value FROM app_config WHERE config_key = 'vapid_public_key'")
    .get();
  const privRow = db
    .prepare("SELECT config_value FROM app_config WHERE config_key = 'vapid_private_key'")
    .get();
  if (pubRow?.config_value && privRow?.config_value) {
    return {
      publicKey: pubRow.config_value,
      privateKey: privRow.config_value,
      subject: config.vapidSubject,
    };
  }
  const generated = generateVapidKeys();
  const now = nowIso();
  const upsert = db.prepare(`
    INSERT INTO app_config (config_key, config_value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(config_key) DO UPDATE SET config_value = excluded.config_value, updated_at = excluded.updated_at
  `);
  upsert.run('vapid_public_key', generated.publicKey, now);
  upsert.run('vapid_private_key', generated.privateKey, now);
  return {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject: config.vapidSubject,
  };
}

/** Mengonversi kunci VAPID raw (65-byte pub, 32-byte priv) ke KeyObject ES256 untuk penandatanganan JWT. */
function importVapidPrivateKey(publicKeyB64, privateKeyB64) {
  const pub = b64urlDecode(publicKeyB64);
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error('Kunci publik VAPID tidak valid.');
  }
  const x = pub.subarray(1, 33);
  const y = pub.subarray(33, 65);
  return crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: b64urlEncode(x),
      y: b64urlEncode(y),
      d: privateKeyB64,
    },
    format: 'jwk',
  });
}

/** Membuat header Authorization VAPID (RFC 8292). */
export function buildVapidAuthHeader(endpoint, { publicKey, privateKey, subject }) {
  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const headerB64 = b64urlEncode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payloadB64 = b64urlEncode(JSON.stringify({ aud, exp, sub: subject }));
  const signingInput = `${headerB64}.${payloadB64}`;
  const keyObj = importVapidPrivateKey(publicKey, privateKey);
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: keyObj,
    dsaEncoding: 'ieee-p1363',
  });
  const jwt = `${signingInput}.${b64urlEncode(sig)}`;
  return `vapid t=${jwt}, k=${publicKey}`;
}

/**
 * Mengenkripsi payload Web Push menggunakan RFC 8291 (aes128gcm).
 */
export function encryptWebPushPayload(payloadString, p256dhB64, authB64, options = {}) {
  const uaPublic = b64urlDecode(p256dhB64);
  const authSecret = b64urlDecode(authB64);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Subscription p256dh tidak valid.');
  }
  if (authSecret.length !== 16) {
    throw new Error('Subscription auth secret tidak valid.');
  }

  const serverEcdh = crypto.createECDH('prime256v1');
  if (options.ephemeralPrivateKey) {
    serverEcdh.setPrivateKey(options.ephemeralPrivateKey);
  } else {
    serverEcdh.generateKeys();
  }
  const asPublic = serverEcdh.getPublicKey(null, 'uncompressed');
  const sharedSecret = serverEcdh.computeSecret(uaPublic);
  const salt = options.salt || crypto.randomBytes(16);

  // RFC 8291 Section 3.3 & 3.4
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
  const cekInfo = Buffer.from('Content-Encoding: aes128gcm\0');
  const nonceInfo = Buffer.from('Content-Encoding: nonce\0');
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, cekInfo, 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, nonceInfo, 12));

  // Padding delimiter 0x02 (single final record)
  const plaintext = Buffer.concat([Buffer.from(payloadString, 'utf8'), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Record header: salt (16) + rs (4, BE=4096) + idlen (1=65) + keyid (65)
  const rsBuf = Buffer.alloc(4);
  rsBuf.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rsBuf, Buffer.from([asPublic.length]), asPublic]);

  return {
    body: Buffer.concat([header, ciphertext, authTag]),
    salt,
    asPublic,
  };
}

/** Mengirim satu Web Push notification ke endpoint browser. */
export async function sendWebPush(subscription, payloadObj, vapidKeys = null) {
  const keys = vapidKeys || getOrInitVapidKeys();
  const payloadStr = JSON.stringify(payloadObj);
  const { body } = encryptWebPushPayload(payloadStr, subscription.p256dh, subscription.auth);
  const authHeader = buildVapidAuthHeader(subscription.endpoint, keys);

  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
    signal: AbortSignal.timeout(8000),
  });

  if (res.status === 404 || res.status === 410) {
    return { ok: false, gone: true, status: res.status };
  }
  return { ok: res.ok, gone: false, status: res.status };
}
