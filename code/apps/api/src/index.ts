import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createDb, createPool } from './db/client';
import { getPort, loadEnv } from './env';

loadEnv();

const pool = createPool();
const db = createDb(pool);
const app = createApp({ db });
const port = getPort();

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API server listening on http://localhost:${info.port}`);
});

const shutdown = () => {
  server.close(() => {
    void pool.end().finally(() => {
      process.exit(0);
    });
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
