import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { getDatabaseUrl } from '../env';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

export const DEFAULT_CONNECTION_TIMEOUT_MS = 5_000;
export const DEFAULT_QUERY_TIMEOUT_MS = 10_000;

export type PoolOverrides = Omit<pg.PoolConfig, 'connectionString'>;

export function createPool(
  databaseUrl: string = getDatabaseUrl(),
  overrides: PoolOverrides = {},
): pg.Pool {
  const pool = new pg.Pool({
    connectionTimeoutMillis: DEFAULT_CONNECTION_TIMEOUT_MS,
    query_timeout: DEFAULT_QUERY_TIMEOUT_MS,
    ...overrides,
    connectionString: databaseUrl,
  });

  pool.on('error', (error) => {
    console.error('Unexpected PostgreSQL pool error.', error);
  });

  return pool;
}

export function createDb(pool: pg.Pool): Database {
  return drizzle(pool, { schema });
}
