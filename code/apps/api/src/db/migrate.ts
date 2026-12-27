import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, createPool } from './client';

export interface RunMigrationsOptions {
  databaseUrl?: string;
  migrationsFolder?: string;
}

function findMigrationsFolder(): string {
  let current = dirname(fileURLToPath(import.meta.url));
  while (true) {
    if (existsSync(join(current, 'package.json')) && existsSync(join(current, 'drizzle'))) {
      return join(current, 'drizzle');
    }
    const parent = dirname(current);
    if (parent === current) {
      return join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle');
    }
    current = parent;
  }
}

export async function runMigrations(options: RunMigrationsOptions = {}): Promise<void> {
  const pool = createPool(options.databaseUrl);
  try {
    const db = createDb(pool);
    await migrate(db, {
      migrationsFolder: options.migrationsFolder ?? findMigrationsFolder(),
    });
  } finally {
    await pool.end();
  }
}
