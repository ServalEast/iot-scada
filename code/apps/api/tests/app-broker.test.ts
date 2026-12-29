import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type AppDependencies } from '../src/app';
import { createFakeBroker } from '../src/broker/fake';
import { createDb, createPool } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';

describe('createApp broker seam', () => {
  const pool = createPool();

  beforeAll(async () => {
    await runMigrations();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('accepts an optional injectable broker adapter alongside db and auth', async () => {
    const broker = createFakeBroker();
    await broker.connect();

    const deps: AppDependencies = { db: createDb(pool), broker };
    const app = createApp(deps);
    const response = await app.request('/api/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', database: 'up' });
  });
});
