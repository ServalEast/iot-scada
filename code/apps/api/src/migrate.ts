import { fileURLToPath } from 'node:url';
import { runMigrations } from './db/migrate';
import { loadEnv } from './env';

loadEnv();

async function main(): Promise<void> {
  await runMigrations();
  console.log('Database migrations applied successfully.');
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error: unknown) => {
    console.error('Database migration failed.', error);
    process.exitCode = 1;
  });
}
