import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { closeDb, getDb, runMigrations } from './db.js';
import { getOrInitVapidKeys } from './services/webPush.js';
import { dispatchApi } from './routes/api.js';
import { serveStatic, setSecurityHeaders } from './utils/http.js';

export function createAppServer() {
  const server = http.createServer(async (req, res) => {
    setSecurityHeaders(res);
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (reqUrl.pathname.startsWith('/api/')) {
      await dispatchApi(req, res, reqUrl);
      return;
    }

    serveStatic(req, res, reqUrl.pathname);
  });
  return server;
}

export function startServer({ port = config.port, host = config.host } = {}) {
  const db = getDb();
  const applied = runMigrations(db);
  if (applied.length > 0) {
    console.log(`[Warungin] Migrasi diterapkan: ${applied.join(', ')}`);
  }
  getOrInitVapidKeys(db);

  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(
      `[Warungin v${config.appVersion}] Server aktif di http://localhost:${server.address().port} (${config.nodeEnv})`
    );
  });

  const shutdown = () => {
    console.log('[Warungin] Menutup server secara aman...');
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

// Jalankan server hanya jika dieksekusi langsung (`node server/index.js`)
const isDirectRun =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  startServer();
}
