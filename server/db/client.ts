import crypto from 'crypto';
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
const IDEMPOTENT_CATCHUP_MIN_IDX = 28;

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

/**
 * Drizzle's built-in migrator compares each journal entry's `when` timestamp against
 * `MAX(created_at)` in `drizzle.__drizzle_migrations` and ignores hashes. If a
 * branch/merge introduces idempotent migrations (idx >= 28) whose `when` is lower
 * than a previously applied timestamp, Drizzle skips them silently.
 *
 * This catch-up checks SHA-256 hashes for idx >= 28 and applies any unrecorded
 * idempotent migrations in journal order inside a transaction.
 */
async function applySkippedRecentMigrations(db: AppDb): Promise<void> {
  const journalPath = path.join(MIGRATIONS_FOLDER, 'meta', '_journal.json');
  if (!fs.existsSync(journalPath)) return;

  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
    entries?: Array<{ idx: number; when: number; tag: string }>;
  };
  const candidates = (journal.entries ?? [])
    .filter((entry) => entry.idx >= IDEMPOTENT_CATCHUP_MIN_IDX)
    .sort((a, b) => a.idx - b.idx);
  if (candidates.length === 0) return;

  const existingResult = await db.execute(
    sql`SELECT hash FROM "drizzle"."__drizzle_migrations"`
  );
  const existingRows: Array<{ hash?: string }> = Array.isArray(existingResult)
    ? (existingResult as Array<{ hash?: string }>)
    : Array.isArray((existingResult as { rows?: Array<{ hash?: string }> })?.rows)
      ? (existingResult as { rows: Array<{ hash?: string }> }).rows
      : [];
  const appliedHashes = new Set(
    existingRows.map((row) => row.hash).filter((h): h is string => typeof h === 'string')
  );

  for (const entry of candidates) {
    const sqlPath = path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`);
    if (!fs.existsSync(sqlPath)) continue;
    const rawSql = fs.readFileSync(sqlPath, 'utf8');
    const hash = crypto.createHash('sha256').update(rawSql).digest('hex');
    if (appliedHashes.has(hash)) continue;

    const statements = rawSql
      .split('--> statement-breakpoint')
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0);

    await db.transaction(async (tx) => {
      for (const stmt of statements) {
        await tx.execute(sql.raw(stmt));
      }
      await tx.execute(
        sql`INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES (${hash}, ${entry.when})`
      );
    });
    appliedHashes.add(hash);
    console.log(`[Migrations] Applied catch-up migration ${entry.tag}`);
  }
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
  await applySkippedRecentMigrations(db);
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
