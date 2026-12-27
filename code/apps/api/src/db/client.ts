import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { getDatabaseUrl } from '../env';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

export function createPool(databaseUrl: string = getDatabaseUrl()): pg.Pool {
  return new pg.Pool({ connectionString: databaseUrl });
}

export function createDb(pool: pg.Pool): Database {
  return drizzle(pool, { schema });
}
