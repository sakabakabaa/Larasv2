import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';

test('Migration 0009 applies cleanly on fresh DB and enforces admin role & status constraints', async () => {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const entries = fs.readdirSync(drizzleDir);
  const mig0009 = entries.find((e) => e.startsWith('0009_') && e.endsWith('.sql'));
  assert.ok(mig0009, 'Expected drizzle/0009_*.sql migration file to exist');

  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/_journal.json'), 'utf8')
  ) as { entries: Array<{ idx: number; tag: string }> };
  assert.ok(journal.entries.some((e) => e.idx === 9), 'Expected migration 0009 in _journal.json');

  const snap0008 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0008_snapshot.json'), 'utf8')
  ) as { id: string };
  const snap0009 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0009_snapshot.json'), 'utf8')
  ) as { prevId: string };
  assert.equal(snap0009.prevId, snap0008.id, '0009 snapshot prevId must chain from 0008');

  const pg = new PGlite();
  try {
    const db = drizzlePglite(pg);
    await migratePglite(db, { migrationsFolder: drizzleDir });

    const colsRes = await pg.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND (
           (table_name = 'users' AND column_name IN ('status', 'deactivated_at', 'deactivated_by', 'last_login_at')) OR
           (table_name = 'audit_logs' AND column_name IN ('acted_by_admin_id', 'acted_by_admin_name')) OR
           (table_name = 'grade_releases' AND column_name IN ('acted_by_admin_id', 'acted_by_admin_name')) OR
           (table_name = 'ai_providers' AND column_name IN ('scope', 'active'))
         )`
    );
    assert.equal(colsRes.rows.length, 10);

    // Check constraint accepts 'admin' and defaults status to 'active'
    await pg.query(
      `INSERT INTO users (id, role, name, email, initials)
       VALUES ('adm-test-1', 'admin', 'Test Admin', 'adm1@example.test', 'TA')`
    );
    const adminRow = await pg.query<{ role: string; status: string }>(
      `SELECT role, status FROM users WHERE id = 'adm-test-1'`
    );
    assert.equal(adminRow.rows[0]?.role, 'admin');
    assert.equal(adminRow.rows[0]?.status, 'active');

    // Check constraint rejects invalid role 'root' and invalid status
    await assert.rejects(
      pg.query(
        `INSERT INTO users (id, role, name, email, initials)
         VALUES ('bad-role', 'root', 'Root', 'root@example.test', 'RT')`
      ),
      /users_role_check/
    );
    await assert.rejects(
      pg.query(
        `INSERT INTO users (id, role, name, email, initials, status)
         VALUES ('bad-status', 'dosen', 'Bad Status', 'bad@example.test', 'BS', 'suspended')`
      ),
      /users_status_check/
    );
  } finally {
    await pg.close();
  }
});

test('Migration 0009 preserves populated 0008 data, backfills global AI config, and is idempotent on re-run', async () => {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const entries = fs.readdirSync(drizzleDir);
  const mig0009 = entries.find((e) => e.startsWith('0009_') && e.endsWith('.sql'));
  assert.ok(mig0009, 'Expected drizzle/0009_*.sql migration file to exist');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laras-mig-0008-'));
  const pg = new PGlite();
  try {
    fs.mkdirSync(path.join(tmpDir, 'meta'), { recursive: true });
    for (const file of entries) {
      if (/^000[0-8]_.*\.sql$/.test(file)) {
        fs.copyFileSync(path.join(drizzleDir, file), path.join(tmpDir, file));
      }
    }
    const journalRaw = JSON.parse(
      fs.readFileSync(path.join(drizzleDir, 'meta/_journal.json'), 'utf8')
    ) as {
      version: string;
      dialect: string;
      entries: Array<{ idx: number; version: string; when: number; tag: string; breakpoints: boolean }>;
    };
    fs.writeFileSync(
      path.join(tmpDir, 'meta/_journal.json'),
      JSON.stringify({ ...journalRaw, entries: journalRaw.entries.filter((e) => e.idx <= 8) }, null, 2)
    );
    for (const metaFile of fs.readdirSync(path.join(drizzleDir, 'meta'))) {
      if (/^000[0-8]_snapshot\.json$/.test(metaFile)) {
        fs.copyFileSync(path.join(drizzleDir, 'meta', metaFile), path.join(tmpDir, 'meta', metaFile));
      }
    }

    const legacyDb = drizzlePglite(pg);
    await migratePglite(legacyDb, { migrationsFolder: tmpDir });

    // Populate representative 0008 rows before applying 0009
    await pg.query(
      `INSERT INTO users (id, role, name, email, initials, password_hash)
       VALUES
         ('lec-1', 'dosen', 'Dr. Legacy', 'lec1@example.test', 'DL', 'hash1'),
         ('stu-1', 'mahasiswa', 'Student Legacy', 'stu1@example.test', 'SL', 'hash2')`
    );
    await pg.query(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at)
       VALUES ('sess-legacy', 'lec-1', 'tokhash-legacy', NOW() + interval '10 days')`
    );
    await pg.query(
      `INSERT INTO ai_providers (id, owner_id, name, kind, base_url, model, encrypted_api_key, api_key_hint)
       VALUES ('prov-legacy', 'lec-1', 'Legacy OpenAI', 'openai-compatible', 'https://ai.example.test/v1', 'gpt-test', 'enc-val', '••••st')`
    );
    await pg.query(
      `INSERT INTO ai_settings (id, default_provider_id, routing, usage)
       VALUES (
         'lec-1',
         'prov-legacy',
         '{"lecturerAssistant":{"providerId":"prov-legacy","model":"gpt-test"},"studentAssistant":{"providerId":"","model":""},"gradingDraft":{"providerId":"prov-legacy","model":"gpt-test"},"practiceAndQuiz":{"providerId":"","model":""},"rpsAndActivity":{"providerId":"","model":""}}'::jsonb,
         '{"totalRequests":4,"estimatedTokens":200,"byFeature":{"lecturerAssistant":4}}'::jsonb
       )`
    );

    // Apply 0009 via drizzle migrator
    await migratePglite(legacyDb, { migrationsFolder: drizzleDir });

    // Re-run 0009 SQL statements directly to verify idempotency
    const sql0009 = fs.readFileSync(path.join(drizzleDir, mig0009), 'utf8');
    for (const stmt of sql0009.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) {
        await pg.exec(trimmed);
      }
    }

    // Verify existing data preserved
    const usersRes = await pg.query<{ id: string; role: string; status: string }>(
      `SELECT id, role, status FROM users ORDER BY id`
    );
    assert.deepEqual(usersRes.rows, [
      { id: 'lec-1', role: 'dosen', status: 'active' },
      { id: 'stu-1', role: 'mahasiswa', status: 'active' },
    ]);

    const sessRes = await pg.query<{ id: string }>(`SELECT id FROM sessions WHERE id = 'sess-legacy'`);
    assert.equal(sessRes.rows.length, 1);

    // Verify AI provider & global 'default' settings backfill
    const provRes = await pg.query<{ id: string; owner_id: string; scope: string; active: boolean }>(
      `SELECT id, owner_id, scope, active FROM ai_providers WHERE id = 'prov-legacy'`
    );
    assert.deepEqual(provRes.rows[0], {
      id: 'prov-legacy',
      owner_id: 'lec-1',
      scope: 'global',
      active: true,
    });

    const settingsRes = await pg.query<{ id: string; default_provider_id: string; routing: { lecturerAssistant: { providerId: string } } }>(
      `SELECT id, default_provider_id, routing FROM ai_settings WHERE id IN ('default', 'lec-1') ORDER BY id`
    );
    assert.equal(settingsRes.rows.length, 2);
    assert.equal(settingsRes.rows[0]?.id, 'default');
    assert.equal(settingsRes.rows[0]?.default_provider_id, 'prov-legacy');
    assert.equal(settingsRes.rows[0]?.routing.lecturerAssistant.providerId, 'prov-legacy');
  } finally {
    await pg.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AI providers and settings remain readable via aiSettingsRepo after 0009 backfill', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ getDb, runMigrations, closeDatabase }, schema, aiRepo] = await Promise.all([
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/aiSettingsRepo.ts'),
  ]);

  await runMigrations();
  try {
    const db = getDb();
    await db.insert(schema.users).values({
      id: 'lec-ai-mig',
      role: 'dosen',
      name: 'AI Mig Lec',
      email: 'lec-ai-mig@example.test',
      initials: 'AM',
    });
    await db.insert(schema.aiProviders).values({
      id: 'prov-ai-mig',
      ownerId: 'lec-ai-mig',
      name: 'Migrated Gateway',
      kind: 'openai-compatible',
      baseUrl: 'https://gw.example.test/v1',
      model: 'gw-model',
    });
    await db.insert(schema.aiSettings).values({
      id: 'lec-ai-mig',
      defaultProviderId: 'prov-ai-mig',
      routing: {
        lecturerAssistant: { providerId: 'prov-ai-mig', model: 'gw-model' },
        studentAssistant: { providerId: '', model: '' },
        gradingDraft: { providerId: '', model: '' },
        practiceAndQuiz: { providerId: '', model: '' },
        rpsAndActivity: { providerId: '', model: '' },
      },
      usage: { totalRequests: 0, estimatedTokens: 0, byFeature: {} },
    });

    // Execute 0009 backfill statement (simulating migration over populated DB)
    const drizzleDir = path.resolve(process.cwd(), 'drizzle');
    const mig0009 = fs.readdirSync(drizzleDir).find((e) => e.startsWith('0009_') && e.endsWith('.sql'));
    assert.ok(mig0009);
    const sql0009 = fs.readFileSync(path.join(drizzleDir, mig0009), 'utf8');
    for (const stmt of sql0009.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) await db.execute(trimmed);
    }

    // Readable globally ('default' key) AND per-lecturer
    const globalState = await aiRepo.getAiSettingsState();
    assert.equal(globalState.defaultProviderId, 'prov-ai-mig');
    assert.equal(globalState.routing.lecturerAssistant.providerId, 'prov-ai-mig');
    assert.ok(globalState.providers.some((p) => p.id === 'prov-ai-mig'));

    const lecState = await aiRepo.getAiSettingsState('lec-ai-mig');
    assert.equal(lecState.defaultProviderId, 'prov-ai-mig');
    assert.ok(lecState.providers.some((p) => p.id === 'prov-ai-mig'));
  } finally {
    await closeDatabase();
  }
});

test('First-admin env bootstrap creates one admin idempotently, refuses weak passwords, and warns in production when missing', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  delete process.env.ADMIN_BOOTSTRAP_EMAIL;
  delete process.env.ADMIN_BOOTSTRAP_PASSWORD;

  const [{ getDb, runMigrations, closeDatabase }, schema, usersRepo, { assertStartupConfig }] = await Promise.all([
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/usersRepo.ts'),
    import('../config.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  try {
    // Seed an existing lecturer to prove bootstrap never touches existing non-admin users
    await db.insert(schema.users).values({
      id: 'existing-lec',
      role: 'dosen',
      name: 'Existing Lecturer',
      email: 'existing-lec@example.test',
      initials: 'EL',
      passwordHash: 'keep-me-intact',
    });

    // 1. Weak password (< 12 chars) is refused
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'admin@example.test';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'short-pw';
    await assert.rejects(() => usersRepo.bootstrapAdminFromEnv(), /12/);

    // Also refused by assertStartupConfig in production
    const savedEnv = { ...process.env };
    try {
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgres://localhost/test';
      process.env.SUPABASE_URL = 'https://sb.example.test';
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'key';
      process.env.SUPABASE_STORAGE_BUCKET = 'bucket';
      process.env.AI_KEY_ENCRYPTION_SECRET = 'a'.repeat(32);
      process.env.SUPPORT_HASH_KEY = 'b'.repeat(32);
      process.env.SESSION_SECRET = 'c'.repeat(32);
      process.env.RESEARCH_EXPORT_KEY = 'd'.repeat(32);
      assert.throws(() => assertStartupConfig(), /ADMIN_BOOTSTRAP_PASSWORD/);
    } finally {
      process.env = savedEnv;
    }

    // 2. Missing admin in production is allowed with a clear warning
    delete process.env.ADMIN_BOOTSTRAP_EMAIL;
    delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(' '));
    try {
      const missingRes = await usersRepo.bootstrapAdminFromEnv({ isProduction: true });
      assert.equal(missingRes.created, false);
      assert.ok(
        warnings.some((w) => w.includes('ADMIN_BOOTSTRAP_EMAIL') && w.includes('admin:create')),
        'Expected clear warning in production when no admin exists'
      );
    } finally {
      console.warn = origWarn;
    }

    // 3. Valid env vars create exactly one admin with mustChangePassword=true, emailVerified=true
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'First.Admin@Larasv2.test';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'StrongAdminPassword!123';
    const created = await usersRepo.bootstrapAdminFromEnv();
    assert.equal(created.created, true);

    const admins = await usersRepo.listUsersByRole('admin');
    assert.equal(admins.length, 1);
    assert.equal(admins[0]?.email, 'first.admin@larasv2.test');
    assert.equal(admins[0]?.status, 'active');
    assert.equal(admins[0]?.emailVerified, true);
    assert.equal(admins[0]?.mustChangePassword, true);
    assert.ok(admins[0]?.passwordHash);
    const originalHash = admins[0]?.passwordHash;

    // 4. Restart idempotency: changing env vars and re-running never creates a second admin or overwrites password
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'second.admin@larasv2.test';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'AnotherStrongPassword!456';
    const secondRun = await usersRepo.bootstrapAdminFromEnv();
    assert.equal(secondRun.created, false);

    const adminsAfter = await usersRepo.listUsersByRole('admin');
    assert.equal(adminsAfter.length, 1);
    assert.equal(adminsAfter[0]?.email, 'first.admin@larasv2.test');
    assert.equal(adminsAfter[0]?.passwordHash, originalHash);

    // Existing lecturer untouched
    const lecAfter = await usersRepo.findUserById('existing-lec');
    assert.equal(lecAfter?.passwordHash, 'keep-me-intact');
    assert.equal(lecAfter?.role, 'dosen');
  } finally {
    delete process.env.ADMIN_BOOTSTRAP_EMAIL;
    delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    await closeDatabase();
  }
});

test('First-run claim creates an admin when bootstrap vars are absent and DB is empty; DEMO_LECTURER_PASSWORD seeding still works', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  delete process.env.ADMIN_BOOTSTRAP_EMAIL;
  delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
  delete process.env.DEMO_LECTURER_PASSWORD;

  const [{ getDb, runMigrations, closeDatabase }, schema, usersRepo] = await Promise.all([
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/usersRepo.ts'),
  ]);

  await runMigrations();
  try {
    assert.equal(await usersRepo.isWorkspaceClaimed(), false);

    const claimed = await usersRepo.claimInitialWorkspacePassword('ClaimAdminPass!2026');
    assert.equal(claimed, true);
    assert.equal(await usersRepo.isWorkspaceClaimed(), true);

    const admins = await usersRepo.listUsersByRole('admin');
    const lecturers = await usersRepo.listUsersByRole('dosen');
    assert.equal(admins.length, 1, 'First-run claim on empty DB must create an admin');
    assert.equal(lecturers.length, 0, 'First-run claim on empty DB must not create a lecturer');
    assert.equal(admins[0]?.status, 'active');
    assert.equal(admins[0]?.emailVerified, true);

    const verified = await usersRepo.verifyUserCredentials(admins[0]!.email, 'ClaimAdminPass!2026');
    assert.equal(verified?.id, admins[0]?.id);

    // Second claim must be rejected
    assert.equal(await usersRepo.claimInitialWorkspacePassword('OtherPass!2026'), false);
  } finally {
    await closeDatabase();
  }

  // Also test SEED_DB=true with DEMO_LECTURER_PASSWORD on fresh DB
  await runMigrations();
  const prevSeedDb = process.env.SEED_DB;
  const prevDemoLec = process.env.DEMO_LECTURER_PASSWORD;
  try {
    process.env.SEED_DB = 'true';
    process.env.DEMO_LECTURER_PASSWORD = 'DemoLecturerPass!123';
    const { runOneTimeSeedIfEnabled } = await import('../db/seed.ts');
    const res = await runOneTimeSeedIfEnabled();
    assert.equal(res.seeded, true);
    assert.equal(await usersRepo.isWorkspaceClaimed(), true);
    const rostova = await usersRepo.findUserById('dos-rostova');
    assert.equal(rostova?.role, 'dosen');
    assert.ok(rostova?.passwordHash);
    const verifiedLec = await usersRepo.verifyUserCredentials('elena.rostova@larasv2.test', 'DemoLecturerPass!123');
    assert.equal(verifiedLec?.id, 'dos-rostova');
  } finally {
    if (prevSeedDb === undefined) delete process.env.SEED_DB;
    else process.env.SEED_DB = prevSeedDb;
    if (prevDemoLec === undefined) delete process.env.DEMO_LECTURER_PASSWORD;
    else process.env.DEMO_LECTURER_PASSWORD = prevDemoLec;
    await closeDatabase();
  }
});

test('Deactivated user cannot log in, existing session is rejected, and login records last_login_at', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }, sessionsRepo] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../security.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const password = 'ValidUserPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' });
  await db.insert(schema.users).values({
    id: 'status-user-1',
    role: 'dosen',
    name: 'Status Lecturer',
    email: 'status-lec@example.test',
    initials: 'SL',
    status: 'active',
    passwordHash: hashPassword(password),
    passwordHashAlgo: 'scrypt',
  });

  const server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const base = `http://127.0.0.1:${addr.port}`;

    // 1. Active login succeeds and records last_login_at
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'status-lec@example.test', password }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };

    const [userAfterLogin] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, 'status-user-1'));
    assert.ok(userAfterLogin?.lastLoginAt instanceof Date, 'last_login_at must be recorded on login');

    // Confirm session works while active
    const okWorkspace = await fetch(`${base}/api/workspace`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(okWorkspace.status, 200);

    // 2. Deactivate the user
    await db
      .update(schema.users)
      .set({ status: 'deactivated', deactivatedAt: new Date(), deactivatedBy: 'adm-1' })
      .where(eq(schema.users.id, 'status-user-1'));

    // 3. Existing live session is rejected on the next request with 401/403 and clear message
    const rejectedReq = await fetch(`${base}/api/workspace`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.ok(rejectedReq.status === 401 || rejectedReq.status === 403);
    const rejectedBody = (await rejectedReq.json()) as { error?: string };
    assert.match(rejectedBody.error ?? '', /deactivated/i);

    // Session row was revoked
    assert.equal(await sessionsRepo.getAndRenewSession(token), null);

    // 4. Deactivated user cannot log in
    const blockedLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'status-lec@example.test', password }),
    });
    assert.ok(blockedLogin.status === 401 || blockedLogin.status === 403);
    const blockedBody = (await blockedLogin.json()) as { error?: string };
    assert.match(blockedBody.error ?? '', /deactivated/i);

    // 5. Public bootstrap rejects role: 'admin'
    const badBootstrap = await fetch(`${base}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'SomePassword123!', role: 'admin' }),
    });
    assert.ok(badBootstrap.status === 400 || badBootstrap.status === 403 || badBootstrap.status === 409);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});

test('Break-glass CLI core function creates admin, resets password, revokes sessions, and refuses weak passwords', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ getDb, runMigrations, closeDatabase }, schema, usersRepo, sessionsRepo, { createOrResetAdminAccount }] =
    await Promise.all([
      import('../db/client.ts'),
      import('../db/schema.ts'),
      import('../repositories/usersRepo.ts'),
      import('../repositories/sessionsRepo.ts'),
      import('../adminCli.ts'),
    ]);

  await runMigrations();
  const db = getDb();

  try {
    // Weak password refused
    await assert.rejects(
      () =>
        createOrResetAdminAccount({
          email: 'cli-admin@example.test',
          password: 'too-short',
          resetPassword: false,
        }),
      /12/
    );

    // Create admin
    const created = await createOrResetAdminAccount({
      email: 'CLI-Admin@Example.test',
      password: 'CliStrongPassword!123',
      resetPassword: false,
    });
    assert.equal(created.action, 'created');
    assert.equal(created.email, 'cli-admin@example.test');
    assert.equal(JSON.stringify(created).includes('CliStrongPassword'), false);

    const admin = await usersRepo.findUserByEmailOrNim('cli-admin@example.test');
    assert.equal(admin?.role, 'admin');
    assert.equal(admin?.status, 'active');
    assert.equal(admin?.mustChangePassword, true);
    assert.equal(admin?.emailVerified, true);

    // Duplicate create fails
    await assert.rejects(() =>
      createOrResetAdminAccount({
        email: 'cli-admin@example.test',
        password: 'AnotherStrongPassword!123',
        resetPassword: false,
      })
    );

    // Create an active session and deactivate admin to verify reset reactivates + revokes sessions
    const sess = await sessionsRepo.createSession(admin!.id);
    await db
      .update(schema.users)
      .set({ status: 'deactivated', mustChangePassword: false })
      .where(eq(schema.users.id, admin!.id));

    const reset = await createOrResetAdminAccount({
      email: 'cli-admin@example.test',
      password: 'NewCliPassword!9876',
      resetPassword: true,
    });
    assert.equal(reset.action, 'reset');
    assert.equal(JSON.stringify(reset).includes('NewCliPassword'), false);

    // Session revoked
    assert.equal(await sessionsRepo.getAndRenewSession(sess.token), null);

    // New password works, old password fails, mustChangePassword=true, status='active'
    assert.equal(
      await usersRepo.verifyUserCredentials('cli-admin@example.test', 'CliStrongPassword!123'),
      null
    );
    const verified = await usersRepo.verifyUserCredentials(
      'cli-admin@example.test',
      'NewCliPassword!9876'
    );
    assert.equal(verified?.id, admin?.id);
    assert.equal(verified?.mustChangePassword, true);
    assert.equal(verified?.status, 'active');

    // Refuses resetting password on a non-admin account
    await db.insert(schema.users).values({
      id: 'non-admin-lec',
      role: 'dosen',
      name: 'Non Admin',
      email: 'nonadmin@example.test',
      initials: 'NA',
    });
    await assert.rejects(
      () =>
        createOrResetAdminAccount({
          email: 'nonadmin@example.test',
          password: 'ResetAttempt!12345',
          resetPassword: true,
        }),
      /not an admin/i
    );
  } finally {
    await closeDatabase();
  }
});
