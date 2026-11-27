import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';

async function startTestHttpServer(app: Parameters<typeof http.createServer>[1]) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function apiFetch(
  baseUrl: string,
  urlPath: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    'X-Requested-With': 'LarasApp',
    ...options.headers,
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, json, text };
}

test('Migration 0012 creates error_events on populated 0011 DB and is idempotent on re-run', async () => {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const entries = fs.readdirSync(drizzleDir);
  const mig0012 = entries.find((e) => e.startsWith('0012_') && e.endsWith('.sql'));
  assert.ok(mig0012, 'Expected drizzle/0012_*.sql migration file to exist');

  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/_journal.json'), 'utf8')
  ) as { entries: Array<{ idx: number; tag: string }> };
  assert.ok(journal.entries.some((e) => e.idx === 12), 'Expected migration 0012 in _journal.json');

  const snap0011 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0011_snapshot.json'), 'utf8')
  ) as { id: string };
  const snap0012 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0012_snapshot.json'), 'utf8')
  ) as { prevId: string };
  assert.equal(snap0012.prevId, snap0011.id, '0012 snapshot prevId must chain from 0011');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laras-mig-0011-'));
  const pg = new PGlite();
  try {
    fs.mkdirSync(path.join(tmpDir, 'meta'), { recursive: true });
    for (const file of entries) {
      if (/^00(0[0-9]|1[01])_.*\.sql$/.test(file)) {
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
      JSON.stringify({ ...journalRaw, entries: journalRaw.entries.filter((e) => e.idx <= 11) }, null, 2)
    );
    for (const metaFile of fs.readdirSync(path.join(drizzleDir, 'meta'))) {
      if (/^00(0[0-9]|1[01])_snapshot\.json$/.test(metaFile)) {
        fs.copyFileSync(path.join(drizzleDir, 'meta', metaFile), path.join(tmpDir, 'meta', metaFile));
      }
    }

    const legacyDb = drizzlePglite(pg);
    await migratePglite(legacyDb, { migrationsFolder: tmpDir });

    await pg.query(
      `INSERT INTO users (id, role, name, email, initials)
       VALUES ('mig12-stu', 'mahasiswa', 'Legacy Student', 'mig12@example.test', 'LS')`
    );
    await pg.query(
      `INSERT INTO guest_support_threads (id, ref, source, status, pipeline_status, linked_user_id)
       VALUES ('mig12-tkt', 'TKT-MIG-12', 'in_app', 'open', 'baru', 'mig12-stu')`
    );

    const sql0012 = fs.readFileSync(path.join(drizzleDir, mig0012), 'utf8');
    const statements = sql0012
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await pg.query(stmt);
    }
    // Idempotent re-run
    for (const stmt of statements) {
      await pg.query(stmt);
    }

    const colsRes = await pg.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'error_events'`
    );
    const colNames = new Set(colsRes.rows.map((r) => r.column_name));
    for (const expected of [
      'id',
      'source',
      'route',
      'method',
      'status',
      'request_id',
      'error_code',
      'summary',
      'occurrences',
      'redacted_user_id',
      'user_role',
      'linked_user_id',
      'linked_ticket_id',
      'ai_provider_id',
      'created_at',
    ]) {
      assert.ok(colNames.has(expected), `Missing column ${expected} on error_events`);
    }

    const idxRes = await pg.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'error_events'`
    );
    const idxNames = new Set(idxRes.rows.map((r) => r.indexname));
    for (const expectedIdx of [
      'error_events_created_at_idx',
      'error_events_status_idx',
      'error_events_linked_user_id_idx',
      'error_events_linked_ticket_id_idx',
    ]) {
      assert.ok(idxNames.has(expectedIdx), `Missing index ${expectedIdx}`);
    }

    // Source CHECK constraint enforcement
    await assert.rejects(
      pg.query(
        `INSERT INTO error_events (id, source, route, method, status, summary)
         VALUES ('bad-src', 'mobile', '/x', 'GET', 500, 'fail')`
      ),
      /error_events_source_check/
    );

    // Valid row linked to pre-0012 user and ticket
    await pg.query(
      `INSERT INTO error_events (id, source, route, method, status, summary, linked_user_id, linked_ticket_id)
       VALUES ('good-err', 'server', '/api/test', 'GET', 500, 'ok', 'mig12-stu', 'mig12-tkt')`
    );
    const checkUsers = await pg.query(`SELECT id FROM users WHERE id = 'mig12-stu'`);
    assert.equal(checkUsers.rows.length, 1);
  } finally {
    await pg.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P4.1/P4.2 error capture, scrubbing, request ids, AI failures, client telemetry, admin error CRM, storm cap, and retention', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'p4-test-support-hash-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p4-test-ai-encryption-secret';
  delete process.env.DATABASE_URL;
  delete process.env.IMPERSONATION_ENABLED;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    aiSettingsRepo,
    { generateTextWithAI },
    { runWithRequestActorContext },
    errorLogger,
    errorEventsRepo,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/aiSettingsRepo.ts'),
    import('../aiService.ts'),
    import('../requestContext.ts'),
    import('../errorLogger.ts'),
    import('../repositories/errorEventsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const srv = await startTestHttpServer(app);

  try {
    const admin = await createTestAdminSession('p4-adm-1', 'p4-adm-1@example.test', 'P4 Admin');
    const lecturer = await createTestUserWithSession({
      id: 'p4-lec-1',
      role: 'dosen',
      name: 'P4 Lecturer',
      email: 'p4-lec-1@example.test',
      password: 'LecturerPassword123!',
    });
    const student = await createTestUserWithSession({
      id: 'p4-stu-1',
      role: 'mahasiswa',
      name: 'P4 Student',
      email: 'p4-stu-1@example.test',
      nim: '2026010999',
      password: 'StudentPassword123!',
    });
    const student2 = await createTestUserWithSession({
      id: 'p4-stu-2',
      role: 'mahasiswa',
      name: 'P4 Student Two',
      email: 'p4-stu-2@example.test',
      nim: '2026010998',
      password: 'StudentPassword123!',
    });

    // Seed a ticket to test linking
    await db.insert(schema.guestSupportThreads).values({
      id: 'p4-tkt-id-1',
      ref: 'SUP-P4-001',
      source: 'in_app',
      status: 'open',
      pipelineStatus: 'baru',
      linkedUserId: student.id,
      studentId: student.id,
      subject: 'Login crash',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // 1. Request ID middleware on normal and forced-500 routes
    const validReqId = 'req_Test-123456';
    const healthRes = await apiFetch(srv.baseUrl, '/api/health', {
      headers: { 'X-Request-Id': validReqId },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-request-id'), validReqId);

    const invalidReqIdRes = await apiFetch(srv.baseUrl, '/api/health', {
      headers: { 'X-Request-Id': 'bad/req id with spaces!' },
    });
    assert.equal(invalidReqIdRes.status, 200);
    const generatedId = invalidReqIdRes.headers.get('x-request-id');
    assert.ok(generatedId && /^[0-9a-f-]{36}$/i.test(generatedId), 'Invalid X-Request-Id must fall back to UUID');

    // 2. Forced 500 on test route: generic response + X-Request-Id + single scrubbed row without body/query/cookies/headers
    const forcedSecretErr =
      'DB failed for student.rahasia@kampus.ac.id NIM 2026010999 with Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456.sig1234567890 key sk_live_abcdefghij1234567890 hex 0123456789abcdef0123456789abcdef0123456789abcdef url https://adminuser:superpass99@db.example.com:5432/prod?apiKey=secretQuery123#frag ' +
      'padding '.repeat(40);
    const forcedRes = await apiFetch(
      srv.baseUrl,
      '/api/__test/force-500/item-42?token=querySecret123&email=q@test.com',
      {
        method: 'POST',
        token: student.token,
        headers: {
          'X-Request-Id': 'forced-500-req-1',
          'X-Api-Key': 'header-secret-999',
          Cookie: 'extra_secret_cookie=supersecretcookie123',
        },
        body: {
          secretBodyField: 'body-password-12345',
          errorMessage: forcedSecretErr,
          errorCode: 'ERR_FORCED_DB',
        },
      }
    );
    assert.equal(forcedRes.status, 500);
    assert.equal(forcedRes.headers.get('x-request-id'), 'forced-500-req-1');
    assert.deepEqual(forcedRes.json, {
      error: 'An unexpected server error occurred. Please try again.',
      requestId: 'forced-500-req-1',
    });

    await errorLogger.flushErrorLogger();

    const serverRows = await db
      .select()
      .from(schema.errorEvents)
      .where(eq(schema.errorEvents.requestId, 'forced-500-req-1'));
    assert.equal(serverRows.length, 1);
    const forcedRow = serverRows[0]!;
    assert.equal(forcedRow.source, 'server');
    assert.equal(forcedRow.status, 500);
    assert.equal(forcedRow.method, 'POST');
    assert.equal(forcedRow.route, '/api/__test/force-500/:itemId');
    assert.equal(forcedRow.errorCode, 'ERR_FORCED_DB');
    assert.equal(forcedRow.linkedUserId, student.id);
    assert.equal(forcedRow.userRole, 'mahasiswa');
    assert.ok(forcedRow.redactedUserId?.startsWith('usr_'));
    assert.ok([...forcedRow.summary].length <= 300);

    const serializedForced = JSON.stringify(forcedRow);
    for (const leaked of [
      'student.rahasia@kampus.ac.id',
      '2026010999',
      'eyJhbGciOiJIUzI1NiJ9',
      'sk_live_abcdefghij1234567890',
      '0123456789abcdef0123456789abcdef',
      'superpass99',
      'secretQuery123',
      'querySecret123',
      'q@test.com',
      'header-secret-999',
      'supersecretcookie123',
      'body-password-12345',
      'p4-stu-1@example.test',
    ]) {
      assert.equal(serializedForced.includes(leaked), false, `Row leaked sensitive string: ${leaked}`);
    }

    // 3. Failed AI calls (500, timeout, invalid JSON) -> error_events with ai_provider_id and no prompt/response
    const provider = await aiSettingsRepo.addAiProviderRecord({
      ownerId: admin.id,
      name: 'P4 Stub Provider',
      kind: 'openai-compatible',
      baseUrl: 'https://p4-ai.example.net/v1',
      model: 'stub-model',
      apiKey: 'sk-super-secret-provider-key-123456',
    });
    await aiSettingsRepo.updateAiRoutingRecord({
      lecturerAssistant: { providerId: provider.id, model: 'stub-model' },
    });
    const lookup = async () => [{ address: '93.184.216.34', family: 4 } as never];

    await runWithRequestActorContext(
      {
        effectiveUser: {
          id: lecturer.id,
          role: 'dosen',
          status: 'active',
          name: 'P4 Lecturer',
          email: 'p4-lec-1@example.test',
          initials: 'PL',
          language: 'id',
          passwordHash: null,
          passwordHashAlgo: 'scrypt',
          mustChangePassword: false,
          emailVerified: true,
          recoveryEmailVerified: false,
          recoveryPromptDismissed: false,
          welcomeTourSeen: true,
          practiceSessionsCount: 0,
          feedbackUptakeRate: 100,
        },
        requestId: 'ai-req-500',
      },
      async () => {
        // 3a. HTTP 500
        await assert.rejects(() =>
          generateTextWithAI(
            {
              feature: 'lecturerAssistant',
              systemInstruction: 'sys',
              prompt: 'TOP_SECRET_PROMPT_TEXT_500',
            },
            {
              lookup,
              fetch: async () => new Response('TOP_SECRET_RESPONSE_500', { status: 500 }),
            }
          )
        );
        // 3b. Timeout -> 504 AI_TIMEOUT
        await assert.rejects(() =>
          generateTextWithAI(
            {
              feature: 'lecturerAssistant',
              systemInstruction: 'sys',
              prompt: 'TOP_SECRET_PROMPT_TIMEOUT',
            },
            {
              lookup,
              timeoutMs: 15,
              fetch: async (_u, init) =>
                new Promise((_resolve, reject) => {
                  if (init?.signal?.aborted) return reject(new Error('Request timed out'));
                  init?.signal?.addEventListener('abort', () => reject(new Error('Request timed out')), {
                    once: true,
                  });
                }),
            }
          )
        );
        // 3c. Invalid JSON output -> 502 AI_INVALID_OUTPUT
        await assert.rejects(() =>
          generateTextWithAI(
            {
              feature: 'lecturerAssistant',
              systemInstruction: 'sys',
              prompt: 'TOP_SECRET_PROMPT_BAD_JSON',
            },
            {
              lookup,
              fetch: async () => new Response('NOT_VALID_JSON_RESPONSE_PAYLOAD', { status: 200 }),
            }
          )
        );
      }
    );

    await errorLogger.flushErrorLogger();
    const aiRows = await db
      .select()
      .from(schema.errorEvents)
      .where(eq(schema.errorEvents.aiProviderId, provider.id));
    assert.equal(aiRows.length, 3);
    const aiCodes = new Set(aiRows.map((r) => r.errorCode));
    assert.deepEqual(aiCodes, new Set(['AI_PROVIDER_FAILURE', 'AI_TIMEOUT', 'AI_INVALID_OUTPUT']));
    for (const r of aiRows) {
      assert.equal(r.source, 'server');
      assert.equal(r.route, 'ai:lecturerAssistant');
      assert.equal(r.linkedUserId, lecturer.id);
      const serialized = JSON.stringify(r);
      for (const secret of [
        'TOP_SECRET_PROMPT',
        'TOP_SECRET_RESPONSE_500',
        'NOT_VALID_JSON_RESPONSE_PAYLOAD',
        'sk-super-secret-provider-key-123456',
        'p4-ai.example.net',
      ]) {
        assert.equal(serialized.includes(secret), false, `AI error row leaked ${secret}`);
      }
    }

    // 4. Client telemetry: POST /api/telemetry/client-error
    const unauthClientErr = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      body: { message: 'boom' },
    });
    assert.equal(unauthClientErr.status, 401);

    const tooLargeBody = JSON.stringify({ message: 'x'.repeat(200), pad: 'a'.repeat(9000) });
    const tooLargeRes = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: student.token,
      rawBody: tooLargeBody,
    });
    assert.equal(tooLargeRes.status, 413);

    const badValidation1 = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: admin.token,
      headers: { 'X-Forwarded-For': '198.51.100.99' },
      body: { message: 'x'.repeat(301) },
    });
    assert.equal(badValidation1.status, 400);

    const badValidation2 = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: admin.token,
      headers: { 'X-Forwarded-For': '198.51.100.99' },
      body: { message: 'ok', source: 'invalid_source' },
    });
    assert.equal(badValidation2.status, 400);

    const badValidation3 = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: admin.token,
      headers: { 'X-Forwarded-For': '198.51.100.99' },
      body: { message: 'ok', status: 'not-a-number' },
    });
    assert.equal(badValidation3.status, 400);

    // Valid client error with query + hash in route + PII/secrets in message
    const clientOk1 = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: student.token,
      headers: { 'X-Forwarded-For': '198.51.100.10' },
      body: {
        message: 'Crash for mhs@kampus.ac.id NIM 2026010999 token Bearer abcdefghij1234567890',
        name: 'TypeError',
        source: 'react',
        route: '/courses/crs-123/tugas?secretToken=xyz#section2',
        status: 500,
        requestId: 'cli-req-1',
        userAgentFamily: 'Chrome',
      },
    });
    assert.equal(clientOk1.status, 204);

    // Duplicate identical client error within 10s increments occurrences instead of creating a new row
    const clientOkDup = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: student.token,
      headers: { 'X-Forwarded-For': '198.51.100.10' },
      body: {
        message: 'Crash for mhs@kampus.ac.id NIM 2026010999 token Bearer abcdefghij1234567890',
        name: 'TypeError',
        source: 'react',
        route: '/courses/crs-123/tugas?secretToken=xyz#section2',
        status: 500,
        requestId: 'cli-req-2',
      },
    });
    assert.equal(clientOkDup.status, 204);

    await errorLogger.flushErrorLogger();
    const clientRows = await db
      .select()
      .from(schema.errorEvents)
      .where(eq(schema.errorEvents.source, 'client'));
    assert.equal(clientRows.length, 1);
    assert.equal(clientRows[0]!.occurrences, 2);
    assert.equal(clientRows[0]!.route.includes('?'), false);
    assert.equal(clientRows[0]!.route.includes('#'), false);
    assert.equal(clientRows[0]!.route.includes('secretToken'), false);
    assert.equal(clientRows[0]!.summary.includes('mhs@kampus.ac.id'), false);
    assert.equal(clientRows[0]!.summary.includes('2026010999'), false);
    assert.equal(clientRows[0]!.summary.includes('abcdefghij1234567890'), false);

    // Rate limit 429: per user (30 per 5 min) — student already used 2 on IP .10; use 28 more on distinct IPs, then 31st fails 429
    for (let i = 0; i < 28; i++) {
      const r = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
        method: 'POST',
        token: student.token,
        headers: { 'X-Forwarded-For': `198.51.101.${i + 1}` },
        body: { message: `Client error burst ${i}`, route: `/r/${i}` },
      });
      assert.equal(r.status, 204);
    }
    const userRateLimited = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: student.token,
      headers: { 'X-Forwarded-For': '198.51.102.99' },
      body: { message: 'Over user limit', route: '/r/over' },
    });
    assert.equal(userRateLimited.status, 429);

    // Rate limit 429: per IP — student2 sends 30 from IP 203.0.113.50, then lecturer from SAME IP gets 429
    for (let i = 0; i < 30; i++) {
      const r = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
        method: 'POST',
        token: student2.token,
        headers: { 'X-Forwarded-For': '203.0.113.50' },
        body: { message: `IP burst ${i}`, route: `/ip/${i}` },
      });
      assert.equal(r.status, 204);
    }
    const ipRateLimited = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: lecturer.token,
      headers: { 'X-Forwarded-For': '203.0.113.50' },
      body: { message: 'Over IP limit', route: '/ip/over' },
    });
    assert.equal(ipRateLimited.status, 429);

    // Admin can also report client errors (and is allowed in view impersonation too)
    const adminTelemetry = await apiFetch(srv.baseUrl, '/api/telemetry/client-error', {
      method: 'POST',
      token: admin.token,
      headers: { 'X-Forwarded-For': '203.0.113.88' },
      body: { message: 'Admin UI warning', route: '/admin/errors' },
    });
    assert.equal(adminTelemetry.status, 204);

    // 5. Admin endpoints authz & impersonation guard
    assert.equal((await apiFetch(srv.baseUrl, '/api/admin/errors')).status, 401);
    assert.equal((await apiFetch(srv.baseUrl, '/api/admin/errors', { token: lecturer.token })).status, 403);
    assert.equal((await apiFetch(srv.baseUrl, '/api/admin/errors', { token: student.token })).status, 403);

    // Admin impersonating non-admin gets 403 on /api/admin/errors*
    const startImp = await apiFetch(srv.baseUrl, '/api/admin/impersonation/start', {
      method: 'POST',
      token: admin.token,
      body: { userId: lecturer.id, mode: 'view', reason: 'Testing error log guard during impersonation' },
    });
    assert.equal(startImp.status, 200);
    assert.equal((await apiFetch(srv.baseUrl, '/api/admin/errors', { token: admin.token })).status, 403);
    assert.equal(
      (
        await apiFetch(srv.baseUrl, `/api/admin/errors/${forcedRow.id}/link`, {
          method: 'PATCH',
          token: admin.token,
          body: { ticketRef: 'SUP-P4-001' },
        })
      ).status,
      403
    );
    const stopImp = await apiFetch(srv.baseUrl, '/api/admin/impersonation/stop', {
      method: 'POST',
      token: admin.token,
      body: {},
    });
    assert.equal(stopImp.status, 200);

    // 6. Admin error list, filters, pagination cap, detail, link/unlink + audit
    const listAll = await apiFetch(srv.baseUrl, '/api/admin/errors?page=1&pageSize=250', {
      token: admin.token,
    });
    assert.equal(listAll.status, 200);
    const listBody = listAll.json as {
      errors: Array<{ id: string; source: string; route: string; status: number }>;
      total: number;
      page: number;
      pageSize: number;
      summary: {
        last24h: number;
        serverLast24h: number;
        clientLast24h: number;
        aiFailuresLast24h: number;
        topRoutes: Array<{ route: string; count: number }>;
      };
    };
    assert.equal(listBody.pageSize, 100, 'pageSize must be capped at 100');
    assert.ok(listBody.total >= 5);
    assert.ok(listBody.summary.aiFailuresLast24h >= 3);
    assert.ok(listBody.summary.serverLast24h >= 4);
    assert.ok(listBody.summary.clientLast24h >= 2);
    assert.ok(listBody.summary.topRoutes.length > 0);

    // Filter by source=server & status=500
    const server500List = await apiFetch(srv.baseUrl, '/api/admin/errors?source=server&status=500', {
      token: admin.token,
    });
    assert.equal(server500List.status, 200);
    const s500 = server500List.json as typeof listBody;
    assert.ok(s500.errors.length >= 2);
    assert.ok(s500.errors.every((e) => e.source === 'server' && e.status === 500));

    // Detail endpoint + 404
    const detailOk = await apiFetch(srv.baseUrl, `/api/admin/errors/${forcedRow.id}`, {
      token: admin.token,
    });
    assert.equal(detailOk.status, 200);
    assert.equal((detailOk.json as { errorEvent: { id: string } }).errorEvent.id, forcedRow.id);
    assert.equal(
      (await apiFetch(srv.baseUrl, '/api/admin/errors/does-not-exist', { token: admin.token })).status,
      404
    );

    // Link validation 404s
    assert.equal(
      (
        await apiFetch(srv.baseUrl, '/api/admin/errors/missing-err/link', {
          method: 'PATCH',
          token: admin.token,
          body: { ticketRef: 'SUP-P4-001' },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await apiFetch(srv.baseUrl, `/api/admin/errors/${forcedRow.id}/link`, {
          method: 'PATCH',
          token: admin.token,
          body: { ticketRef: 'NO-SUCH-TICKET' },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await apiFetch(srv.baseUrl, `/api/admin/errors/${forcedRow.id}/link`, {
          method: 'PATCH',
          token: admin.token,
          body: { userId: 'no-such-user' },
        })
      ).status,
      404
    );

    // Link to ticket + user
    const linkRes = await apiFetch(srv.baseUrl, `/api/admin/errors/${forcedRow.id}/link`, {
      method: 'PATCH',
      token: admin.token,
      body: { ticketRef: 'SUP-P4-001', userId: student2.id },
    });
    assert.equal(linkRes.status, 200);
    const linkedEv = (linkRes.json as { errorEvent: { linkedTicketId: string; linkedUserId: string; linkedTicketRef: string } }).errorEvent;
    assert.equal(linkedEv.linkedTicketId, 'p4-tkt-id-1');
    assert.equal(linkedEv.linkedUserId, student2.id);
    assert.equal(linkedEv.linkedTicketRef, 'SUP-P4-001');

    // Filter by ticketRef
    const byTicketRes = await apiFetch(srv.baseUrl, '/api/admin/errors?ticketRef=SUP-P4-001', {
      token: admin.token,
    });
    assert.equal(byTicketRes.status, 200);
    assert.equal((byTicketRes.json as typeof listBody).errors.length, 1);

    // Ticket detail includes linkedErrors
    const ticketDetailRes = await apiFetch(srv.baseUrl, '/api/admin/tickets/SUP-P4-001', {
      token: admin.token,
    });
    assert.equal(ticketDetailRes.status, 200);
    const ticketDetail = (ticketDetailRes.json as { ticket: { linkedErrors?: Array<{ id: string; route: string; status: number }> } }).ticket;
    assert.ok(Array.isArray(ticketDetail.linkedErrors));
    assert.equal(ticketDetail.linkedErrors!.length, 1);
    assert.equal(ticketDetail.linkedErrors![0]!.id, forcedRow.id);

    // Audit entry 'Linked Error'
    const auditRows = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'Linked Error'));
    assert.ok(auditRows.length >= 1);

    // Unlink
    const unlinkRes = await apiFetch(srv.baseUrl, `/api/admin/errors/${forcedRow.id}/link`, {
      method: 'PATCH',
      token: admin.token,
      body: { unlink: true },
    });
    assert.equal(unlinkRes.status, 200);
    const unlinkedEv = (unlinkRes.json as { errorEvent: { linkedTicketId: string | null; linkedUserId: string | null } }).errorEvent;
    assert.equal(unlinkedEv.linkedTicketId, null);
    assert.equal(unlinkedEv.linkedUserId, null);

    // 7. Overview KPIs & User 360 recentErrors
    const overviewRes = await apiFetch(srv.baseUrl, '/api/admin/overview', { token: admin.token });
    assert.equal(overviewRes.status, 200);
    const ov = overviewRes.json as { errors24h: number; failedAiCalls24h: number };
    assert.equal(ov.errors24h, listBody.summary.last24h);
    assert.equal(ov.failedAiCalls24h, listBody.summary.aiFailuresLast24h);
    assert.ok(ov.errors24h >= 5);
    assert.ok(ov.failedAiCalls24h >= 3);

    // student2 had 30 client errors -> User 360 recentErrors returns latest 10
    const u360Res = await apiFetch(srv.baseUrl, `/api/admin/users/${student2.id}`, {
      token: admin.token,
    });
    assert.equal(u360Res.status, 200);
    const u360 = u360Res.json as {
      recentErrors: Array<{
        id: string;
        createdAt: string;
        route: string;
        status: number;
        errorCode: string | null;
        summary: string;
        source: string;
      }>;
    };
    assert.equal(u360.recentErrors.length, 10);
    assert.ok(u360.recentErrors[0]!.id);
    assert.ok(u360.recentErrors[0]!.createdAt);
    assert.equal(u360.recentErrors[0]!.source, 'client');

    // 8. Insert failure never breaks request
    errorLogger.setErrorInsertHookForTest(async () => {
      throw new Error('Simulated DB outage');
    });
    const resilientRes = await apiFetch(srv.baseUrl, '/api/__test/force-500/resilient-1', {
      method: 'POST',
      token: student.token,
      body: { errorMessage: 'Boom during DB outage' },
    });
    assert.equal(resilientRes.status, 500);
    await errorLogger.flushErrorLogger();
    errorLogger.setErrorInsertHookForTest(null);

    // 9. Error storm rate cap (> 200 inserts/min drops extras and increments dropped)
    errorLogger.resetErrorLoggerForTest();
    for (let i = 0; i < 210; i++) {
      errorLogger.logServerError({
        err: new Error(`Storm unique error #${i}`),
        status: 500,
        source: 'server',
        route: `/api/storm/${i}`,
        method: 'GET',
        requestId: `storm-${i}`,
      });
    }
    await errorLogger.flushErrorLogger();
    const stormStats = errorLogger.getErrorLoggerStats();
    assert.equal(stormStats.dropped, 10);

    // 10. Retention cleanup deletes rows older than 30 days and keeps recent rows
    const oldDate = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    await db.insert(schema.errorEvents).values([
      {
        id: 'err-ret-old',
        source: 'server',
        route: '/api/old',
        method: 'GET',
        status: 500,
        summary: 'old row',
        occurrences: 1,
        createdAt: oldDate,
      },
      {
        id: 'err-ret-recent',
        source: 'server',
        route: '/api/recent',
        method: 'GET',
        status: 500,
        summary: 'recent row',
        occurrences: 1,
        createdAt: recentDate,
      },
    ]);
    const deletedCount = await errorEventsRepo.cleanupOldErrorEvents();
    assert.ok(deletedCount >= 1);
    const oldCheck = await db
      .select()
      .from(schema.errorEvents)
      .where(eq(schema.errorEvents.id, 'err-ret-old'));
    assert.equal(oldCheck.length, 0);
    const recentCheck = await db
      .select()
      .from(schema.errorEvents)
      .where(eq(schema.errorEvents.id, 'err-ret-recent'));
    assert.equal(recentCheck.length, 1);
  } finally {
    errorLogger.setErrorInsertHookForTest(null);
    await srv.close();
    await closeDatabase();
  }
});
