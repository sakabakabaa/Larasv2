import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('Migration 0010 applies cleanly on fresh DB and preserves populated 0009 data idempotently', async () => {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const entries = fs.readdirSync(drizzleDir);
  const mig0010 = entries.find((e) => e.startsWith('0010_') && e.endsWith('.sql'));
  assert.ok(mig0010, 'Expected drizzle/0010_*.sql migration file to exist');

  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/_journal.json'), 'utf8')
  ) as {
    version: string;
    dialect: string;
    entries: Array<{ idx: number; version: string; when: number; tag: string; breakpoints: boolean }>;
  };
  assert.ok(journal.entries.some((e) => e.idx === 10), 'Expected migration 0010 in _journal.json');

  const snap0009 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0009_snapshot.json'), 'utf8')
  ) as { id: string };
  const snap0010 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0010_snapshot.json'), 'utf8')
  ) as { prevId: string };
  assert.equal(snap0010.prevId, snap0009.id, '0010 snapshot prevId must chain from 0009');

  // 1. Fresh DB check
  const freshPg = new PGlite();
  try {
    await migratePglite(drizzlePglite(freshPg), { migrationsFolder: drizzleDir });

    const colsRes = await freshPg.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND (
           (table_name = 'sessions' AND column_name IN (
             'impersonating_user_id',
             'impersonation_mode',
             'impersonation_reason',
             'impersonation_ticket_ref',
             'impersonation_started_at',
             'impersonation_expires_at',
             'step_up_verified_at'
           )) OR
           (table_name = 'submissions' AND column_name IN ('last_acted_by_admin_id', 'last_acted_by_admin_name')) OR
           (table_name = 'chat_messages' AND column_name IN ('acted_by_admin_id', 'acted_by_admin_name')) OR
           (table_name = 'guest_support_messages' AND column_name IN ('acted_by_admin_id', 'acted_by_admin_name')) OR
           (table_name = 'credential_change_notices' AND column_name IN (
             'id', 'target_user_id', 'acted_by_admin_id', 'change_kind', 'revert_token_hash',
             'previous_email', 'previous_password_hash', 'expires_at', 'used_at'
           ))
         )`
    );
    assert.equal(colsRes.rows.length, 22);

    // Check constraints on sessions.impersonation_mode & audit_logs.category
    await freshPg.query(
      `INSERT INTO users (id, role, name, email, initials)
       VALUES ('adm-mig', 'admin', 'Admin Mig', 'admmig@example.test', 'AM'),
              ('stu-mig', 'mahasiswa', 'Stu Mig', 'stumig@example.test', 'SM')`
    );
    await assert.rejects(
      freshPg.query(
        `INSERT INTO sessions (id, user_id, expires_at, impersonating_user_id, impersonation_mode)
         VALUES ('sess-bad-mode', 'adm-mig', NOW() + interval '1 day', 'stu-mig', 'super')`
      ),
      /sessions_impersonation_mode_check/
    );
    await freshPg.query(
      `INSERT INTO audit_logs (id, category, actor_id, actor_name, actor_role, action, target, details)
       VALUES ('aud-imp', 'impersonation', 'adm-mig', 'Admin Mig', 'admin', 'Started View Impersonation', 'Stu Mig', 'ok')`
    );
  } finally {
    await freshPg.close();
  }

  // 2. Populated 0009 DB -> apply 0010 -> re-run 0010 SQL idempotently
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laras-mig-0009-'));
  const pg = new PGlite();
  try {
    fs.mkdirSync(path.join(tmpDir, 'meta'), { recursive: true });
    for (const file of entries) {
      if (/^000[0-9]_.*\.sql$/.test(file)) {
        fs.copyFileSync(path.join(drizzleDir, file), path.join(tmpDir, file));
      }
    }
    fs.writeFileSync(
      path.join(tmpDir, 'meta/_journal.json'),
      JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 9) }, null, 2)
    );
    for (const metaFile of fs.readdirSync(path.join(drizzleDir, 'meta'))) {
      if (/^000[0-9]_snapshot\.json$/.test(metaFile)) {
        fs.copyFileSync(path.join(drizzleDir, 'meta', metaFile), path.join(tmpDir, 'meta', metaFile));
      }
    }

    const legacyDb = drizzlePglite(pg);
    await migratePglite(legacyDb, { migrationsFolder: tmpDir });

    await pg.query(
      `INSERT INTO users (id, role, name, email, initials, password_hash)
       VALUES
         ('adm-09', 'admin', 'Admin 09', 'adm09@example.test', 'A9', 'h1'),
         ('lec-09', 'dosen', 'Lec 09', 'lec09@example.test', 'L9', 'h2'),
         ('stu-09', 'mahasiswa', 'Stu 09', 'stu09@example.test', 'S9', 'h3')`
    );
    await pg.query(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at)
       VALUES ('sess-09', 'adm-09', 'tok-09', NOW() + interval '5 days')`
    );
    await pg.query(
      `INSERT INTO courses (id, lecturer_id, code, title, instructor, semester, cover_image, schedule_label, next_class_label, meeting, weights, cpl_outcomes, cpmk_outcomes, sections, student_ai_limits)
       VALUES ('crs-09', 'lec-09', 'C09', 'Course 09', 'Lec 09', '2026', '', '', '', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`
    );
    await pg.query(
      `INSERT INTO assignments (id, course_id, title, category, due_date, due_time, points, public_token, brief, instructions, rubric, attachments, common_errors)
       VALUES ('asg-09', 'crs-09', 'Asg 09', 'Assignments', '2026-12-01', '23:59', 100, 'pub-09', '', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)`
    );
    await pg.query(
      `INSERT INTO submissions (id, assignment_id, course_id, student_id, status, revisions, annotations)
       VALUES ('sub-09', 'asg-09', 'crs-09', 'stu-09', 'submitted', '[]'::jsonb, '[]'::jsonb)`
    );
    await pg.query(
      `INSERT INTO chat_threads (id, kind, title, participant_ids, updated_at_label, updated_at_ms)
       VALUES ('thr-09', 'dm', 'DM 09', '["lec-09","stu-09"]'::jsonb, 'Today', 1000)`
    );
    await pg.query(
      `INSERT INTO chat_messages (id, thread_id, sender_id, sender_name, sender_role, body, created_at_label)
       VALUES ('msg-09', 'thr-09', 'lec-09', 'Lec 09', 'dosen', 'Hello', 'Today')`
    );

    // Apply 0010
    await migratePglite(legacyDb, { migrationsFolder: drizzleDir });

    // Re-run 0010 SQL statements to prove idempotency
    const sql0010 = fs.readFileSync(path.join(drizzleDir, mig0010), 'utf8');
    for (const stmt of sql0010.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) await pg.exec(trimmed);
    }

    const sessRes = await pg.query<{ id: string; impersonating_user_id: string | null }>(
      `SELECT id, impersonating_user_id FROM sessions WHERE id = 'sess-09'`
    );
    assert.equal(sessRes.rows.length, 1);
    assert.equal(sessRes.rows[0]?.impersonating_user_id, null);

    const subRes = await pg.query<{ id: string; last_acted_by_admin_id: string | null }>(
      `SELECT id, last_acted_by_admin_id FROM submissions WHERE id = 'sub-09'`
    );
    assert.equal(subRes.rows[0]?.last_acted_by_admin_id, null);

    const msgRes = await pg.query<{ id: string; acted_by_admin_id: string | null }>(
      `SELECT id, acted_by_admin_id FROM chat_messages WHERE id = 'msg-09'`
    );
    assert.equal(msgRes.rows[0]?.acted_by_admin_id, null);
  } finally {
    await pg.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P2.2 impersonation engine: internal validation, HTTP read-only/allowlist, expiry, scoping, idempotency & WS', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'p22-imp-sec-support-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p22-imp-sec-ai-key';
  delete process.env.IMPERSONATION_ENABLED;
  delete process.env.DATABASE_URL;

  const [
    { app, processChatWsMessage, resolveChatWsAuth },
    { getDb, runMigrations, closeDatabase },
    schema,
    sessionsRepo,
    impersonation,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../impersonation.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  const admin1 = await createTestAdminSession('p22-adm-1', 'p22-adm1@example.test', 'Admin One');
  const admin2 = await createTestAdminSession('p22-adm-2', 'p22-adm2@example.test', 'Admin Two');
  const lec = await createTestUserWithSession({
    id: 'p22-lec-1',
    role: 'dosen',
    name: 'Lecturer Target',
    email: 'p22-lec@example.test',
  });
  const stu = await createTestUserWithSession({
    id: 'p22-stu-1',
    role: 'mahasiswa',
    name: 'Student Target',
    email: 'p22-stu@example.test',
    nim: '99110001',
    mustChangePassword: false,
  });
  const stuDeactivated = await createTestUserWithSession({
    id: 'p22-stu-deact',
    role: 'mahasiswa',
    name: 'Deactivated Student',
    email: 'p22-stu-deact@example.test',
    nim: '99110002',
    status: 'deactivated',
  });

  await db.insert(schema.courses).values({
    id: 'p22-course-1',
    lecturerId: lec.id,
    code: 'P22-101',
    title: 'Impersonation Test Course',
    instructor: 'Lecturer Target',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
  });
  await db.insert(schema.enrollments).values({
    id: 'p22-enr-1',
    courseId: 'p22-course-1',
    studentId: stu.id,
    status: 'active',
  });
  await db.insert(schema.assignments).values({
    id: 'p22-asg-1',
    courseId: 'p22-course-1',
    title: 'P22 Assignment',
    category: 'Assignments',
    dueDate: '2026-12-10',
    dueTime: '23:59',
    points: 100,
    publicToken: 'p22-pub-1',
    published: true,
    brief: '',
    instructions: [],
    rubric: [],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.chatThreads).values({
    id: 'p22-dm-1',
    kind: 'dm',
    title: 'DM P22',
    subtitle: 'NIM 99110001',
    courseId: 'p22-course-1',
    courseCode: 'P22-101',
    studentId: stu.id,
    studentNim: '99110001',
    participantIds: [lec.id, stu.id],
    updatedAtLabel: 'Today',
    updatedAtMs: Date.now(),
    unreadByGuest: 0,
  });

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (
    token: string | null,
    method: string,
    urlPath: string,
    body?: unknown,
    extraHeaders?: Record<string, string>
  ) =>
    fetch(`${base}${urlPath}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(extraHeaders ?? {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // 1. Validation rules in internal functions
    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          targetUserId: 'nonexistent',
          mode: 'view',
          reason: 'Investigate missing account',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'TARGET_NOT_FOUND'
    );

    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          targetUserId: admin1.id,
          mode: 'view',
          reason: 'Self impersonation attempt',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'CANNOT_IMPERSONATE_SELF'
    );

    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          targetUserId: admin2.id,
          mode: 'view',
          reason: 'Admin to admin attempt',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'CANNOT_IMPERSONATE_ADMIN'
    );

    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          targetUserId: stuDeactivated.id,
          mode: 'view',
          reason: 'Inspect deactivated account',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'TARGET_DEACTIVATED'
    );

    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          targetUserId: stu.id,
          mode: 'view',
          reason: 'abc',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'INVALID_REASON'
    );

    // Non-admin or wrong admin cannot hijack admin1's session
    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin2.id,
          targetUserId: stu.id,
          mode: 'view',
          reason: 'Session hijack attempt',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.status === 403
    );

    // Full mode without recent step-up fails
    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          targetUserId: lec.id,
          mode: 'full',
          reason: 'Need full control without step-up',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'STEP_UP_REQUIRED'
    );

    // 2. Start view mode & test TTL clamping + audit entry
    const startedView = await impersonation.startImpersonation({
      sessionId: admin1.sessionId,
      adminId: admin1.id,
      targetUserId: lec.id,
      mode: 'view',
      reason: 'Debugging course grading view',
      ticketRef: 'TKT-201',
      ttlMinutes: 120, // should clamp to 60
    });
    assert.equal(startedView.mode, 'view');
    const diffMinutes = Math.round(
      (startedView.expiresAt.getTime() - startedView.startedAt.getTime()) / 60_000
    );
    assert.equal(diffMinutes, 60);

    // Nested impersonation rejected
    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          targetUserId: stu.id,
          mode: 'view',
          reason: 'Nested attempt',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'IMPERSONATION_ALREADY_ACTIVE'
    );

    // 3. /api/auth/session returns effective user + impersonation + actor
    const sessRes = await req(admin1.token, 'GET', '/api/auth/session');
    assert.equal(sessRes.status, 200);
    const sessBody = (await sessRes.json()) as {
      user: { id: string; role: string };
      actor: { id: string; role: string } | null;
      impersonation: {
        active: boolean;
        mode: string;
        expiresAt: string;
        reason: string;
        ticketRef: string | null;
        actor: { id: string; name: string };
      } | null;
    };
    assert.equal(sessBody.user.id, lec.id);
    assert.equal(sessBody.user.role, 'dosen');
    assert.equal(sessBody.actor?.id, admin1.id);
    assert.equal(sessBody.impersonation?.active, true);
    assert.equal(sessBody.impersonation?.mode, 'view');
    assert.equal(sessBody.impersonation?.reason, 'Debugging course grading view');
    assert.equal(sessBody.impersonation?.ticketRef, 'TKT-201');
    assert.deepEqual(sessBody.impersonation?.actor, { id: admin1.id, name: 'Admin One' });

    // Effective user gets target's workspace, NOT empty admin workspace
    const wsRes = await req(admin1.token, 'GET', '/api/workspace');
    assert.equal(wsRes.status, 200);
    const wsBody = (await wsRes.json()) as { courses: Array<{ id: string }> };
    assert.ok(wsBody.courses.some((c) => c.id === 'p22-course-1'));

    // Real admin-only routes (requireAdmin) must return 403 while impersonating non-admin
    assert.equal((await req(admin1.token, 'GET', '/api/audit')).status, 403);
    assert.equal((await req(admin1.token, 'GET', '/api/roster/users')).status, 403);
    assert.equal((await req(admin1.token, 'GET', '/api/ai/settings')).status, 403);
    assert.equal((await req(admin1.token, 'GET', '/api/support/inbox')).status, 403);

    // Read-only guard rejects mutations with 403 IMPERSONATION_READ_ONLY
    const postInView = await req(admin1.token, 'POST', '/api/courses', {
      code: 'RO-101',
      title: 'Blocked in view',
      semester: 'Test',
    });
    assert.equal(postInView.status, 403);
    const postInViewBody = (await postInView.json()) as { code?: string };
    assert.equal(postInViewBody.code, 'IMPERSONATION_READ_ONLY');

    const patchInView = await req(admin1.token, 'PATCH', '/api/courses/p22-course-1/rps', {
      sections: [],
    });
    assert.equal(patchInView.status, 403);
    assert.equal(((await patchInView.json()) as { code?: string }).code, 'IMPERSONATION_READ_ONLY');

    // Allowlist check: stop/upgrade/step-up/logout are allowlisted
    assert.equal(impersonation.isReadOnlyImpersonationAllowed('GET', '/api/workspace'), true);
    assert.equal(impersonation.isReadOnlyImpersonationAllowed('HEAD', '/api/workspace'), true);
    assert.equal(impersonation.isReadOnlyImpersonationAllowed('POST', '/api/courses'), false);
    assert.equal(
      impersonation.isReadOnlyImpersonationAllowed('POST', '/api/admin/impersonation/stop'),
      true
    );
    assert.equal(
      impersonation.isReadOnlyImpersonationAllowed('POST', '/api/admin/impersonation/upgrade'),
      true
    );
    assert.equal(impersonation.isReadOnlyImpersonationAllowed('POST', '/api/auth/logout'), true);

    // WebSocket auth & read-only enforcement
    const wsAuthView = await resolveChatWsAuth(admin1.token);
    assert.equal(wsAuthView.ok, true);
    if (wsAuthView.ok) {
      assert.equal(wsAuthView.user.id, lec.id);
      assert.equal(wsAuthView.impersonationMode, 'view');
      const sentFrames: unknown[] = [];
      const resViewMsg = await processChatWsMessage(
        {
          user: wsAuthView.user,
          impersonationMode: wsAuthView.impersonationMode,
          impersonationExpiresAt: wsAuthView.expiresAt,
          send: (payload: unknown) => sentFrames.push(payload),
        },
        JSON.stringify({ type: 'typing', threadId: 'p22-dm-1', isTyping: true })
      );
      assert.equal(resViewMsg.blocked, true);
      assert.equal(resViewMsg.code, 'IMPERSONATION_READ_ONLY');
    }

    // 4. Upgrade to full requires step-up + new reason
    await assert.rejects(
      () =>
        impersonation.upgradeToFull({
          sessionId: admin1.sessionId,
          adminId: admin1.id,
          reason: 'Upgrade without step-up',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'STEP_UP_REQUIRED'
    );

    await impersonation.recordStepUp(admin1.sessionId);
    await impersonation.requireRecentStepUp(admin1.sessionId, impersonation.STEP_UP_MAX_AGE_MS);
    const upgraded = await impersonation.upgradeToFull({
      sessionId: admin1.sessionId,
      adminId: admin1.id,
      reason: 'Updating course RPS on behalf of lecturer',
      ttlMinutes: 15,
    });
    assert.equal(upgraded.mode, 'full');

    // Now mutations work in full mode + test idempotency isolation across contexts
    const idemKey = 'idem-shared-key-1';
    const createInFull = await req(
      admin1.token,
      'POST',
      '/api/courses/p22-course-1/announcements',
      { title: 'Notice from full', body: 'Hello class' },
      { 'X-Request-Id': idemKey }
    );
    assert.equal(createInFull.status, 201);
    const createInFullBody = (await createInFull.json()) as { announcement: { id: string } };

    // Replay same key as same impersonated full session -> replays
    const replaySame = await req(
      admin1.token,
      'POST',
      '/api/courses/p22-course-1/announcements',
      { title: 'Notice from full', body: 'Hello class' },
      { 'X-Request-Id': idemKey }
    );
    assert.equal(replaySame.status, 201);
    assert.equal(replaySame.headers.get('x-idempotent-replay'), 'true');

    // Real lecturer using the SAME X-Request-Id must NOT receive admin's impersonated replay
    const lecOwnCall = await req(
      lec.token,
      'POST',
      '/api/courses/p22-course-1/announcements',
      { title: 'Notice from real lecturer', body: 'Real msg' },
      { 'X-Request-Id': idemKey }
    );
    assert.equal(lecOwnCall.status, 201);
    assert.equal(lecOwnCall.headers.get('x-idempotent-replay'), null);
    const lecOwnBody = (await lecOwnCall.json()) as { announcement: { id: string } };
    assert.notEqual(lecOwnBody.announcement.id, createInFullBody.announcement.id);

    // 5. Expiry enforcement on every request + auto-exit on /api/auth/session + stale tab X-Impersonating: 1
    await db
      .update(schema.sessions)
      .set({ impersonationExpiresAt: new Date(Date.now() - 5_000) })
      .where(eq(schema.sessions.id, admin1.sessionId));

    const expiredApiRes = await req(admin1.token, 'GET', '/api/workspace');
    assert.equal(expiredApiRes.status, 409);
    assert.equal(((await expiredApiRes.json()) as { code?: string }).code, 'IMPERSONATION_EXPIRED');

    // Session row must now have cleared impersonation columns
    const [clearedSessRow] = await db
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, admin1.sessionId));
    assert.equal(clearedSessRow?.impersonatingUserId, null);

    // Stale tab with X-Impersonating: 1 header still gets 409 IMPERSONATION_EXPIRED instead of executing as admin
    const staleTabRes = await req(
      admin1.token,
      'GET',
      '/api/audit',
      undefined,
      { 'X-Impersonating': '1' }
    );
    assert.equal(staleTabRes.status, 409);
    assert.equal(((await staleTabRes.json()) as { code?: string }).code, 'IMPERSONATION_EXPIRED');

    // Auto-exit on /api/auth/session when expired
    await impersonation.recordStepUp(admin1.sessionId);
    await impersonation.startImpersonation({
      sessionId: admin1.sessionId,
      adminId: admin1.id,
      targetUserId: stu.id,
      mode: 'full',
      reason: 'Student check before expiry',
    });
    await db
      .update(schema.sessions)
      .set({ impersonationExpiresAt: new Date(Date.now() - 1_000) })
      .where(eq(schema.sessions.id, admin1.sessionId));

    const autoExitRes = await req(admin1.token, 'GET', '/api/auth/session');
    assert.equal(autoExitRes.status, 200);
    const autoExitBody = (await autoExitRes.json()) as {
      user: { id: string; role: string };
      impersonation: unknown;
      impersonationExpired?: boolean;
    };
    assert.equal(autoExitBody.user.id, admin1.id);
    assert.equal(autoExitBody.impersonation, null);
    assert.equal(autoExitBody.impersonationExpired, true);

    // 6. Deactivated user allowed with confirmDeactivated: true; stopped cleanly
    await impersonation.startImpersonation({
      sessionId: admin1.sessionId,
      adminId: admin1.id,
      targetUserId: stuDeactivated.id,
      mode: 'view',
      reason: 'Inspecting deactivated student logs',
      confirmDeactivated: true,
    });
    const deactSessionRes = await req(admin1.token, 'GET', '/api/auth/session');
    assert.equal(deactSessionRes.status, 200);
    const deactSessionBody = (await deactSessionRes.json()) as { user: { id: string } };
    assert.equal(deactSessionBody.user.id, stuDeactivated.id);

    const stopped = await impersonation.stopImpersonation(admin1.sessionId);
    assert.equal(stopped.stopped, true);

    // 7. Logout clears impersonation
    await impersonation.startImpersonation({
      sessionId: admin1.sessionId,
      adminId: admin1.id,
      targetUserId: stu.id,
      mode: 'view',
      reason: 'Testing logout clears impersonation',
    });
    const logoutRes = await req(admin1.token, 'POST', '/api/auth/logout');
    assert.equal(logoutRes.status, 200);
    assert.equal(await sessionsRepo.getAndRenewSession(admin1.token), null);

    // 8. Feature flag IMPERSONATION_ENABLED=false blocks start & clears lingering state
    await impersonation.startImpersonation({
      sessionId: admin2.sessionId,
      adminId: admin2.id,
      targetUserId: lec.id,
      mode: 'view',
      reason: 'Before feature flag off',
    });

    process.env.IMPERSONATION_ENABLED = 'false';
    await assert.rejects(
      () =>
        impersonation.startImpersonation({
          sessionId: admin2.sessionId,
          adminId: admin2.id,
          targetUserId: stu.id,
          mode: 'view',
          reason: 'Should be disabled',
        }),
      (err: unknown) => err instanceof impersonation.ImpersonationError && err.code === 'IMPERSONATION_DISABLED'
    );

    const flagOffSess = await req(admin2.token, 'GET', '/api/auth/session');
    assert.equal(flagOffSess.status, 200);
    const flagOffBody = (await flagOffSess.json()) as {
      user: { id: string };
      impersonation: unknown;
    };
    assert.equal(flagOffBody.user.id, admin2.id);
    assert.equal(flagOffBody.impersonation, null);

    const [flagOffRow] = await db
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, admin2.sessionId));
    assert.equal(flagOffRow?.impersonatingUserId, null);

    // Verify impersonation audit trail rows exist (start, upgrade, stop)
    const impAudits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.category, 'impersonation'));
    assert.ok(impAudits.some((a) => a.action === 'Started View Impersonation' && a.actorId === admin1.id));
    assert.ok(impAudits.some((a) => a.action === 'Upgraded Impersonation to Full' && a.actorId === admin1.id));
    assert.ok(impAudits.some((a) => a.action === 'Stopped Impersonation' && a.actorId === admin1.id));
  } finally {
    delete process.env.IMPERSONATION_ENABLED;
    delete process.env.SUPPORT_HASH_KEY;
    delete process.env.AI_KEY_ENCRYPTION_SECRET;
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
