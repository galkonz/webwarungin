import { generateVapidKeys } from '../server/services/webPush.js';

const keys = generateVapidKeys();
console.log('Tambahkan nilai berikut ke environment variables produksi (.env):');
console.log('');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:admin@domain-anda.com');
