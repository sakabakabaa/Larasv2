import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import postgres from 'postgres';
import { drizzle as drizzlePostgres, PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite, PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { sql } from 'drizzle-orm';
import { assertStartupConfig } from '../config.ts';
import * as schema from './schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_FOLDER = path.resolve(__dirname, '../../drizzle');

export type AppDb = PostgresJsDatabase<typeof schema>;

let _db: AppDb | null = null;
let _pgClient: ReturnType<typeof postgres> | null = null;
let _pgliteClient: PGlite | null = null;
let _driverKind: 'postgres' | 'pglite' | null = null;

export function getDb(): AppDb {
  if (_db) return _db;

  const cfg = assertStartupConfig();

  if (cfg.databaseUrl) {
    // Standard PostgreSQL connection string (Supabase / Postgres) via postgres.js.
    // prepare: false ensures compatibility with Supabase Transaction Pooler (PgBouncer).
    _pgClient = postgres(cfg.databaseUrl, {
      max: 10,
      idle_timeout: 20,
      connect_timeout: 15,
      prepare: false,
    });
    _db = drizzlePostgres(_pgClient, { schema });
    _driverKind = 'postgres';
    return _db;
  }

  // Development-only persistent local PostgreSQL (PGlite on disk) when DATABASE_URL is not yet configured.
  // Production never reaches this branch because assertStartupConfig() fails fast.
  // Tests can set PGLITE_DATA_DIR=memory:// for a fast, isolated in-memory Postgres instance.
  const overrideDir = process.env.PGLITE_DATA_DIR?.trim();
  if (overrideDir === 'memory://') {
    _pgliteClient = new PGlite();
  } else {
    const dataDir = overrideDir || path.resolve(__dirname, '../../.data/pgdata');
    fs.mkdirSync(dataDir, { recursive: true });
    _pgliteClient = new PGlite(dataDir);
  }
  const pgliteDb: PgliteDatabase<typeof schema> = drizzlePglite(_pgliteClient, { schema });
  _db = pgliteDb as unknown as AppDb;
  _driverKind = 'pglite';
  return _db;
}

export async function runMigrations(): Promise<void> {
  const db = getDb();
  if (_driverKind === 'postgres') {
    await migratePostgres(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } else {
    await migratePglite(db as unknown as PgliteDatabase<typeof schema>, {
      migrationsFolder: MIGRATIONS_FOLDER,
    });
  }
  await db.execute(
    sql`ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '{}'::jsonb`
  );
  await db.execute(
    sql`ALTER TABLE chat_thread_reads ADD COLUMN IF NOT EXISTS last_read_at_ms bigint NOT NULL DEFAULT 0`
  );
  await db.execute(
    sql`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS attachment_text text`
  );
  await db.execute(
    sql`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS link_url text`
  );
  await db.execute(
    sql`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS previous_grade_snapshot jsonb`
  );
  await db.execute(
    sql`ALTER TABLE grade_releases ADD COLUMN IF NOT EXISTS action text NOT NULL DEFAULT 'publish'`
  );
  await db.execute(
    sql`ALTER TABLE grade_releases ADD COLUMN IF NOT EXISTS details text`
  );
  await db.execute(
    sql`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS course_id text`
  );
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS audit_logs_course_id_idx ON audit_logs (course_id)`
  );
}

export async function checkDatabaseHealth(): Promise<boolean> {
  const db = getDb();
  await db.execute(sql`SELECT 1`);
  return true;
}

export async function closeDatabase(): Promise<void> {
  if (_pgClient) {
    await _pgClient.end();
    _pgClient = null;
  }
  if (_pgliteClient) {
    await _pgliteClient.close();
    _pgliteClient = null;
  }
  _db = null;
  _driverKind = null;
}

export function getDriverKind(): 'postgres' | 'pglite' | null {
  return _driverKind;
}
