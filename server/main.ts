import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { postgresStore, sqliteStore } from './store.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const prod = process.argv.includes('--prod');
const env = process.env;
const port = Number(env['PORT'] ?? 5180);
const publicUrl = env['PUBLIC_URL'] ?? `http://localhost:${port}`;
const id = env['GOOGLE_CLIENT_ID'];
const secret = env['GOOGLE_CLIENT_SECRET'];

const databaseUrl = env['DATABASE_URL'];
// Render's free servers lose their files on every restart, so a missing database must not go unnoticed.
if (env['RENDER'] && !databaseUrl) throw new Error('Set DATABASE_URL: accounts would be lost on this host without it');

const app = await createApp({
  publicUrl,
  store: databaseUrl ? postgresStore(databaseUrl) : sqliteStore(env['DB_PATH'] ?? join(root, 'data', 'wildstack.db')),
  google: id && secret ? { clientId: id, clientSecret: secret } : null,
  dist: prod ? join(root, 'dist') : null,
  ipHeader: env['CLIENT_IP_HEADER']?.toLowerCase() || (env['TRUST_PROXY'] === '1' ? 'x-forwarded-for' : null),
});

let vite: { close(): Promise<void> } | null = null;
if (!prod) {
  const { createServer } = await import('vite');
  const dev = await createServer({ configFile: join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: { server: app.server } }, appType: 'spa' });
  app.pages = (req, res) => dev.middlewares(req, res);
  vite = dev;
}

app.server.listen(port, () => {
  console.log(`Wildstack is running at ${publicUrl}`);
  if (!id || !secret) console.log('Google sign-in is off. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to turn it on.');
});

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    void Promise.allSettled([vite?.close(), app.close()]).then(() => process.exit(0));
  });
}
