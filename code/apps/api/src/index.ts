import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createMosquittoBroker } from './broker/mosquitto';
import { createDb, createPool } from './db/client';
import { getMosquittoConfig, getPort, loadEnv } from './env';

loadEnv();

const pool = createPool();
const db = createDb(pool);
const broker = createMosquittoBroker(getMosquittoConfig());
const abortController = new AbortController();
const app = createApp({ db, broker, signal: abortController.signal });
const port = getPort();

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API server listening on http://localhost:${info.port}`);
});

void broker.connect().catch((error) => {
  console.warn('Initial Mosquitto broker connection failed; will retry in background.', error);
});

let shuttingDown = false;
const shutdown = () => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  abortController.abort();
  server.close(() => {
    void Promise.allSettled([broker.disconnect(), pool.end()]).finally(() => {
      process.exit(0);
    });
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
