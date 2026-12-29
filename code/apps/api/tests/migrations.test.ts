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

  it('configures telemetry as a TimescaleDB hypertable with explicit composite PK and descending indexes', async () => {
    const htResult = await pool.query<{
      hypertable_name: string;
      num_dimensions: number;
    }>(
      `select hypertable_name, num_dimensions
       from timescaledb_information.hypertables
       where hypertable_schema = 'public' and hypertable_name = 'telemetry'`,
    );
    expect(htResult.rows).toHaveLength(1);
    expect(htResult.rows[0]?.hypertable_name).toBe('telemetry');
    expect(htResult.rows[0]?.num_dimensions).toBe(1);

    const dimResult = await pool.query<{
      column_name: string;
      time_interval: string;
    }>(
      `select column_name, time_interval::text
       from timescaledb_information.dimensions
       where hypertable_schema = 'public' and hypertable_name = 'telemetry'`,
    );
    expect(dimResult.rows[0]?.column_name).toBe('ts');
    expect(dimResult.rows[0]?.time_interval).toBe('7 days');

    const idxResult = await pool.query<{ indexname: string; indexdef: string }>(
      `select indexname, indexdef
       from pg_indexes
       where schemaname = 'public' and tablename = 'telemetry'
       order by indexname`,
    );
    const indexNames = idxResult.rows.map((r) => r.indexname);
    expect(indexNames).toContain('telemetry_tag_id_ts_pk');
    expect(indexNames).toContain('telemetry_tag_ts_desc_idx');
    expect(indexNames).toContain('telemetry_workspace_ts_desc_idx');
    expect(indexNames).not.toContain('telemetry_ts_idx');

    const pkDef = idxResult.rows.find((r) => r.indexname === 'telemetry_tag_id_ts_pk')?.indexdef;
    expect(pkDef).toContain('(tag_id, ts)');

    const tagIdxDef = idxResult.rows.find(
      (r) => r.indexname === 'telemetry_tag_ts_desc_idx',
    )?.indexdef;
    expect(tagIdxDef).toContain('ts DESC');

    const wsIdxDef = idxResult.rows.find(
      (r) => r.indexname === 'telemetry_workspace_ts_desc_idx',
    )?.indexdef;
    expect(wsIdxDef).toContain('ts DESC');
  });

  it('creates the command table with status and single-value check constraints', async () => {
    const tableResult = await pool.query<{ table_name: string | null }>(
      "select to_regclass('public.command') as table_name",
    );
    expect(tableResult.rows[0]?.table_name).toBe('command');

    const checkResult = await pool.query<{ conname: string }>(
      `select conname
       from pg_constraint
       where conrelid = 'public.command'::regclass and contype = 'c'
       order by conname`,
    );
    const names = checkResult.rows.map((r) => r.conname);
    expect(names).toContain('command_status_check');
    expect(names).toContain('command_single_value_check');
  });
});
