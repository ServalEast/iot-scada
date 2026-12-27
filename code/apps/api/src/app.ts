import type { HealthResponse } from '@iot-scada/shared';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Database } from './db/client';

export interface AppDependencies {
  db: Database;
}

export function createApp({ db }: AppDependencies) {
  return new Hono().basePath('/api').get('/health', async (c) => {
    try {
      await db.execute(sql`select 1`);
      const body: HealthResponse = { status: 'ok', database: 'up' };
      return c.json(body, 200);
    } catch (error) {
      console.error('Database health check failed.', error);
      const body: HealthResponse = { status: 'error', database: 'down' };
      return c.json(body, 503);
    }
  });
}

export type AppType = ReturnType<typeof createApp>;
