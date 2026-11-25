import 'dotenv/config';
import { closeDatabase, runMigrations } from './client.ts';

async function main() {
  console.log('Running Drizzle PostgreSQL migrations...');
  await runMigrations();
  console.log('Migrations applied successfully.');
  await closeDatabase();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
