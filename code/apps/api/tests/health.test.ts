import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { createDb, createPool } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';

describe('GET /api/health', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    await runMigrations();
    pool = createPool();
    app = createApp({ db: createDb(pool) });
  });

  afterAll(async () => {
    await pool.end();
  });

  it('reports ok when PostgreSQL is reachable', async () => {
    const response = await app.request('/api/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', database: 'up' });
  });

  it('reports 503 within the connection timeout when PostgreSQL is unreachable', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const unreachablePool = createPool('postgres://postgres:postgres@127.0.0.1:1/iot_scada', {
      connectionTimeoutMillis: 300,
    });

    try {
      const unreachableApp = createApp({ db: createDb(unreachablePool) });
      const startedAt = Date.now();
      const response = await unreachableApp.request('/api/health');
      const elapsedMs = Date.now() - startedAt;

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: 'error', database: 'down' });
      expect(elapsedMs).toBeLessThan(3000);
    } finally {
      errorSpy.mockRestore();
      await unreachablePool.end();
    }
  });
});
