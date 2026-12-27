import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPool,
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_QUERY_TIMEOUT_MS,
} from '../src/db/client';

describe('createPool', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies default connection/query timeouts, registers an error listener, and allows overrides', async () => {
    const pool = createPool('postgres://postgres:postgres@127.0.0.1:1/iot_scada');
    try {
      expect(DEFAULT_CONNECTION_TIMEOUT_MS).toBe(5000);
      expect(DEFAULT_QUERY_TIMEOUT_MS).toBe(10000);
      expect(pool.options.connectionTimeoutMillis).toBe(DEFAULT_CONNECTION_TIMEOUT_MS);
      expect(pool.options.query_timeout).toBe(DEFAULT_QUERY_TIMEOUT_MS);
      expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);
    } finally {
      await pool.end();
    }

    const customPool = createPool('postgres://postgres:postgres@127.0.0.1:1/iot_scada', {
      connectionTimeoutMillis: 250,
      query_timeout: 750,
    });
    try {
      expect(customPool.options.connectionTimeoutMillis).toBe(250);
      expect(customPool.options.query_timeout).toBe(750);
    } finally {
      await customPool.end();
    }
  });

  it('survives an idle PostgreSQL client being terminated and logs the pool error', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pool = createPool();
    const adminPool = createPool();

    try {
      const client = await pool.connect();
      const pidResult = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
      const pid = pidResult.rows[0]?.pid;
      expect(pid).toBeDefined();
      client.release();

      await adminPool.query('select pg_terminate_backend($1)', [pid]);

      await vi.waitFor(
        () => {
          expect(errorSpy).toHaveBeenCalledWith(
            'Unexpected PostgreSQL pool error.',
            expect.any(Error),
          );
        },
        { timeout: 5000 },
      );

      const result = await pool.query<{ ok: number }>('select 1 as ok');
      expect(result.rows[0]?.ok).toBe(1);
    } finally {
      await adminPool.end();
      await pool.end();
    }
  });
});
