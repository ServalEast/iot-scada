import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { getDatabaseUrl } from '../src/env';

describe('Drizzle migrations', () => {
  const pool = createPool();

  beforeAll(async () => {
    await runMigrations();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('applies migrations and creates the baseline system_meta table', async () => {
    const tableResult = await pool.query<{ table_name: string | null }>(
      "select to_regclass('public.system_meta') as table_name",
    );
    expect(tableResult.rows[0]?.table_name).toBe('system_meta');

    const migrationResult = await pool.query<{ count: number }>(
      'select count(*)::int as count from drizzle.__drizzle_migrations',
    );
    expect(migrationResult.rows[0]?.count).toBeGreaterThanOrEqual(3);
  });

  it('enables the timescaledb extension on a clean template0 database', async () => {
    const cleanDbName = `iot_scada_mig_${Date.now()}`;
    const cleanUrl = new URL(getDatabaseUrl());
    cleanUrl.pathname = `/${cleanDbName}`;

    await pool.query(`create database "${cleanDbName}" template template0`);
    const cleanPool = createPool(cleanUrl.toString());
    try {
      const before = await cleanPool.query<{ extname: string }>(
        "select extname from pg_extension where extname = 'timescaledb'",
      );
      expect(before.rows).toHaveLength(0);

      await runMigrations({ databaseUrl: cleanUrl.toString() });

      const after = await cleanPool.query<{ extname: string; extversion: string }>(
        "select extname, extversion from pg_extension where extname = 'timescaledb'",
      );
      expect(after.rows[0]?.extname).toBe('timescaledb');
      expect(after.rows[0]?.extversion).toMatch(/^2\./);
    } finally {
      await cleanPool.end();
      await pool.query(`drop database if exists "${cleanDbName}" with (force)`);
    }
  });

  it('is idempotent when run repeatedly', async () => {
    await expect(runMigrations()).resolves.toBeUndefined();
  });
});
