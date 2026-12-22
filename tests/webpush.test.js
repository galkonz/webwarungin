import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildVapidAuthHeader,
  encryptWebPushPayload,
  generateVapidKeys,
} from '../server/services/webPush.js';

test('Web Push RFC 8291 (aes128gcm) enkripsi & dekripsi bolak-balik sesuai standar', () => {
  const uaEcdh = crypto.createECDH('prime256v1');
  uaEcdh.generateKeys();
  const uaPublic = uaEcdh.getPublicKey(null, 'uncompressed');
  const authSecret = crypto.randomBytes(16);

  const payload = JSON.stringify({
    title: 'Stok Menipis: Kopi ABC Susu',
    body: 'Tersisa 5 sachet.',
  });

  const encrypted = encryptWebPushPayload(
    payload,
    uaPublic.toString('base64url'),
    authSecret.toString('base64url')
  );

  // Parse RFC 8291 header: salt(16) + rs(4) + idlen(1) + asPublic(65)
  const buf = encrypted.body;
  const salt = buf.subarray(0, 16);
  const rs = buf.readUInt32BE(16);
  const idlen = buf[20];
  assert.equal(rs, 4096);
  assert.equal(idlen, 65);
  const asPublic = buf.subarray(21, 21 + idlen);
  const cipherAndTag = buf.subarray(21 + idlen);
  const ciphertext = cipherAndTag.subarray(0, cipherAndTag.length - 16);
  const tag = cipherAndTag.subarray(cipherAndTag.length - 16);

  // Sisi penerima (browser) mendekripsi
  const shared = uaEcdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(tag);
  const padded = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  assert.equal(padded[padded.length - 1], 0x02);
  const decrypted = padded.subarray(0, padded.length - 1).toString('utf8');
  assert.equal(decrypted, payload);
});

test('VAPID ES256 JWT Authorization header valid dan terverifikasi', () => {
  const keys = generateVapidKeys();
  const header = buildVapidAuthHeader('https://fcm.googleapis.com/fcm/send/abc123', {
    ...keys,
    subject: 'mailto:admin@warungin.local',
  });
  assert.ok(header.startsWith('vapid t='));
  const m = header.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(m);
  const [, jwt, k] = m;
  assert.equal(k, keys.publicKey);
  const [hB64, pB64, sB64] = jwt.split('.');
  const pubRaw = Buffer.from(keys.publicKey, 'base64url');
  const pubObj = crypto.createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: pubRaw.subarray(1, 33).toString('base64url'),
      y: pubRaw.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  });
  const ok = crypto.verify(
    'sha256',
    Buffer.from(`${hB64}.${pB64}`),
    { key: pubObj, dsaEncoding: 'ieee-p1363' },
    Buffer.from(sB64, 'base64url')
  );
  assert.equal(ok, true);
  const payload = JSON.parse(Buffer.from(pB64, 'base64url').toString('utf8'));
  assert.equal(payload.aud, 'https://fcm.googleapis.com');
  assert.equal(payload.sub, 'mailto:admin@warungin.local');
});
