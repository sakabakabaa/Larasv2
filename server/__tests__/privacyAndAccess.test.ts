import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.SUPPORT_HASH_KEY = 'privacy-and-access-test-key';
delete process.env.DATABASE_URL;

const PASSWORD = 'ValidPass123!';
const now = new Date();
const PEOPLE = [
  { id: 'pa-lec-a', role: 'dosen' },
  { id: 'pa-lec-b', role: 'dosen' },
  { id: 'pa-admin', role: 'admin' },
  { id: 'pa-s1', role: 'mahasiswa', nim: '77000001' },
  { id: 'pa-s2', role: 'mahasiswa', nim: '77000002' },
  { id: 'pa-s3', role: 'mahasiswa', nim: '77000003' },
];

test('privacy and access rules', async (t) => {
  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }, { createSession }, { eq, and }, { createCourseRecord }, quick] =
    await Promise.all([
      import('../../server.ts'),
      import('../db/client.ts'),
      import('../db/schema.ts'),
      import('../security.ts'),
      import('../repositories/sessionsRepo.ts'),
      import('drizzle-orm'),
      import('../repositories/coursesRepo.ts'),
      import('../ai/quickPractice.ts'),
    ]);
  await runMigrations();
  const db = getDb();
  await db.insert(schema.users).values(
    PEOPLE.map((p) => ({
      ...p,
      name: `Name ${p.id}`,
      email: `${p.id}@example.test`,
      initials: 'PA',
      passwordHash: hashPassword(PASSWORD),
      passwordHashAlgo: 'scrypt' as const,
    }))
  );
  const makeCourse = (lecturerId: string, code: string) =>
    createCourseRecord({ lecturerId, instructorName: lecturerId, code, title: code, semester: 'Ganjil 2026/2027' });
  const courseA = await makeCourse('pa-lec-a', 'PAA101');
  const courseB = await makeCourse('pa-lec-b', 'PAB101');
  await db.insert(schema.enrollments).values([
    { id: 'pa-e1', courseId: courseA.id, studentId: 'pa-s1', status: 'active' },
    { id: 'pa-e2', courseId: courseA.id, studentId: 'pa-s2', status: 'active' },
    { id: 'pa-e3', courseId: courseB.id, studentId: 'pa-s3', status: 'active' },
  ]);

  const tokens = Object.fromEntries(
    await Promise.all(PEOPLE.map(async (p) => [p.id, (await createSession(p.id)).token] as const))
  );
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const call = async (who: string | null, method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        'Content-Type': 'application/json',
        ...(who ? { Authorization: `Bearer ${tokens[who] ?? who}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };

  try {
    await t.test('a practice set is only shared between people who can see the same files', async () => {
      const file = (id: string, visibility: 'all' | 'lecturer_only') => ({
        id, courseId: courseA.id, folderId: null, name: `${id}.pdf`, kind: 'pdf', size: '1 KB', sizeBytes: 1,
        mimeType: 'application/pdf', storagePath: `x/${id}`, checksumSha256: id, extractedText: 'text',
        uploadedById: 'pa-lec-a', uploadedByName: 'A', visibility, visibleSectionIds: [], attachedToAI: true,
        starred: false, trashed: false, tags: [], versions: [], uploadedAt: 'Today', createdAt: now, updatedAt: now,
      });
      await db.insert(schema.courseFiles).values([file('pa-open', 'all'), file('pa-secret', 'lecturer_only')]);
      const who = (id: string, role: 'dosen' | 'mahasiswa') => quick.resolveQuickPracticeAudience({ id, role }, courseA.id);
      const [lecturer, s1, s2] = await Promise.all([who('pa-lec-a', 'dosen'), who('pa-s1', 'mahasiswa'), who('pa-s2', 'mahasiswa')]);
      assert.ok(lecturer.visibleFiles.some((f) => f.id === 'pa-secret'), 'fixture: the lecturer sees the hidden file');
      assert.ok(!s1.visibleFiles.some((f) => f.id === 'pa-secret'));
      assert.notEqual(lecturer.key, s1.key);
      assert.equal(s1.key, s2.key, 'classmates with the same view still share a set');
      await db.update(schema.courseFiles).set({ visibility: 'lecturer_only' }).where(eq(schema.courseFiles.id, 'pa-open'));
      assert.notEqual((await who('pa-s1', 'mahasiswa')).key, s1.key, 'hiding a file stops older sets from being served');
    });

    await t.test('students receive only their own attendance; single saves are checked and audited', async () => {
      await db.insert(schema.attendanceSessions).values({
        id: 'pa-att', courseId: courseA.id, title: 'W1', date: '2026-10-01', createdAt: now, updatedAt: now,
      });
      const save = (studentId: string, status: string) =>
        call('pa-lec-a', 'PATCH', '/api/attendance/pa-att/status', { studentId, status });
      assert.equal((await save('pa-s1', 'present')).status, 200);
      assert.equal((await save('pa-s2', 'absent')).status, 200);
      assert.equal((await save('pa-s3', 'present')).status, 400, 'not enrolled in this course');
      assert.equal((await save('pa-s1', 'asleep')).status, 400, 'unknown status');
      const audits = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'Updated Attendance'));
      assert.equal(audits.length, 2);

      const boot = await call('pa-s1', 'GET', '/api/workspace');
      assert.equal(boot.status, 200);
      const session = boot.body.attendance.find((s: { id: string }) => s.id === 'pa-att');
      assert.deepEqual(session.records, { 'pa-s1': 'present' });
    });

    await t.test('students never receive old assignment versions, and archived assignments take no work', async () => {
      const assignment = {
        courseId: courseA.id, category: 'Assignments', dueDate: '2099-12-31', dueTime: '23:59', points: 100, allowedAttempts: 5,
        published: true, brief: 'b', instructions: [], rubric: [], attachments: [], commonErrors: [], elements: [],
        versions: [{ id: 'v1', label: 'old answers' }], createdAt: now, updatedAt: now,
      };
      await db.insert(schema.assignments).values([
        { ...assignment, id: 'pa-asg', title: 'Open', publicToken: 'pa-pub-1' },
        { ...assignment, id: 'pa-asg-old', title: 'Archived', publicToken: 'pa-pub-2', archivedAt: now },
      ]);
      const submit = (id: string) =>
        call('pa-s1', 'POST', `/api/assignments/${id}/submit`, { mode: 'typed', textResponse: 'My answer', attachmentText: 'Notes' });
      assert.equal((await submit('pa-asg-old')).status, 403);
      assert.equal((await call('pa-s1', 'PUT', '/api/assignments/pa-asg-old/draft', { elementAnswers: {} })).status, 403);
      assert.equal((await submit('pa-asg')).status, 200);

      const mine = and(eq(schema.submissions.assignmentId, 'pa-asg'), eq(schema.submissions.studentId, 'pa-s1'));
      const [row] = await db.select().from(schema.submissions).where(mine);
      assert.equal((row.revisions as Array<{ attachmentText?: string }>)[0].attachmentText, 'Notes');

      await db.update(schema.submissions).set({ released: true, status: 'graded', score: 90 }).where(mine);
      const boot = await call('pa-s1', 'GET', '/api/workspace');
      const seen = boot.body.assignments.find((a: { id: string }) => a.id === 'pa-asg');
      assert.ok(seen);
      assert.equal(seen.versions, undefined);
    });

    await t.test('folders from another course are refused', async () => {
      const mine = await call('pa-lec-a', 'POST', `/api/courses/${courseA.id}/folders`, { name: 'Mine' });
      const theirs = await call('pa-lec-b', 'POST', `/api/courses/${courseB.id}/folders`, { name: 'Theirs' });
      assert.equal(mine.status, 201);
      const foreign = theirs.body.folder.id as string;
      const child = (parentId: string) => call('pa-lec-a', 'POST', `/api/courses/${courseA.id}/folders`, { name: 'Child', parentId });
      assert.equal((await child(foreign)).status, 404);
      assert.equal((await child(mine.body.folder.id)).status, 201);
      const upload = (folderId: string) =>
        call('pa-lec-a', 'POST', `/api/courses/${courseA.id}/files`, { name: 'n.txt', extractedText: 'x', folderId });
      assert.equal((await upload(foreign)).status, 404);
      const uploaded = await upload(mine.body.folder.id);
      assert.equal(uploaded.status, 201);
      const move = (folderId: string | null) =>
        call('pa-lec-a', 'PATCH', `/api/files/${uploaded.body.file.id}`, { action: 'move', folderId });
      assert.equal((await move(foreign)).status, 404);
      assert.equal((await move(null)).status, 200);
    });

    await t.test('chat contacts are limited to shared courses and existing conversations', async () => {
      const contacts = async (who: string) =>
        ((await call(who, 'GET', '/api/chat/threads')).body.contacts as Array<{ id: string }>).map((c) => c.id).sort();
      assert.deepEqual(await contacts('pa-lec-a'), ['pa-s1', 'pa-s2']);
      assert.deepEqual(await contacts('pa-s1'), ['pa-lec-a']);
      const dm = (who: string, targetUserId: string) => call(who, 'POST', '/api/chat/dm', { targetUserId });
      assert.equal((await dm('pa-s1', 'pa-lec-b')).status, 403);
      assert.equal((await dm('pa-lec-a', 'pa-s3')).status, 403);
      assert.equal((await dm('pa-s1', 'pa-lec-a')).status, 200);

      // Leaving the course does not cut off a conversation that already exists.
      await db.update(schema.enrollments).set({ status: 'dropped' }).where(eq(schema.enrollments.id, 'pa-e1'));
      assert.deepEqual(await contacts('pa-s1'), ['pa-lec-a']);
      assert.equal((await dm('pa-lec-a', 'pa-s1')).status, 200);
      await db.update(schema.enrollments).set({ status: 'active' }).where(eq(schema.enrollments.id, 'pa-e1'));
    });

    await t.test('the ticket copilot never sends a reset link to an unconfirmed address', async () => {
      await db.insert(schema.guestSupportThreads).values({
        id: 'pa-ticket', ref: 'gs-pa-ticket', nimHash: 'h', ipHash: 'i', studentId: 'pa-s2', linkedUserId: 'pa-s2', status: 'open',
      });
      const send = () =>
        call('pa-admin', 'POST', '/api/admin/tickets/gs-pa-ticket/ai-execute', {
          actionKind: 'send_password_reset_token', replyBody: 'Link sent.',
        });
      const detail = await call('pa-admin', 'GET', '/api/admin/tickets/gs-pa-ticket');
      assert.equal(detail.body?.ticket?.linkedUser?.id ?? detail.body?.linkedUser?.id, 'pa-s2', 'fixture: ticket is linked');
      await db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, 'pa-s2'));
      assert.equal((await send()).status, 400);
      assert.equal((await db.select().from(schema.resetTokens).where(eq(schema.resetTokens.userId, 'pa-s2'))).length, 0);
      await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.id, 'pa-s2'));
      assert.equal((await send()).status, 200);
    });

    await t.test('changing a password signs out every other device', async () => {
      const other = (await createSession('pa-s3')).token;
      assert.equal((await call(other, 'GET', '/api/workspace')).status, 200);
      const changed = await call('pa-s3', 'POST', '/api/auth/change-password', {
        currentPassword: PASSWORD, newPassword: 'AnotherPass456!',
      });
      assert.equal(changed.status, 200);
      assert.equal((await call(other, 'GET', '/api/workspace')).status, 401);
      assert.equal((await call('pa-s3', 'GET', '/api/workspace')).status, 200, 'this device stays signed in');
    });

    await t.test('verification emails and wrong passwords are limited per account', async () => {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await call('pa-s1', 'POST', '/api/auth/send-email-verification', {})).status);
      assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);

      const login = (identifier: string, password: string) => call(null, 'POST', '/api/auth/login', { identifier, password });
      for (let i = 0; i < 9; i += 1) assert.equal((await login('77000001', 'wrong')).status, 401);
      assert.equal((await login('77000001', PASSWORD)).status, 200, 'a correct password clears the count');
      for (let i = 0; i < 10; i += 1) assert.equal((await login('77000001', 'wrong')).status, 401);
      assert.equal((await login('77000001', PASSWORD)).status, 429);
      assert.equal((await login('77000002', PASSWORD)).status, 200, 'classmates on the same address are not blocked');
    });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
  }
});

test('the login limiter caps guesses from many addresses and forgets expired keys', async () => {
  const { SlidingWindowRateLimiter, checkLoginRateLimit, LOGIN_ACCOUNT_ANYWHERE_LIMIT_MAX } = await import('../security.ts');
  for (let i = 0; i < LOGIN_ACCOUNT_ANYWHERE_LIMIT_MAX; i += 1) {
    assert.equal(checkLoginRateLimit(`203.0.113.${i}`, 'spread@example.test').allowed, true);
  }
  assert.equal(checkLoginRateLimit('198.51.100.1', 'spread@example.test').allowed, false);

  let clock = 1_700_000_000_000;
  const limiter = new SlidingWindowRateLimiter(() => clock);
  for (let i = 0; i < 500; i += 1) limiter.consume(`k${i}`, 5, 60_000);
  assert.equal(limiter.size, 500);
  clock += 120_000;
  limiter.consume('fresh', 5, 60_000);
  assert.equal(limiter.size, 1);
});

test('the service worker stores only the app shell and its public files', async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const stored: string[] = [];
  const cache = {
    addAll: async () => {},
    match: async () => undefined,
    put: async (req: string | { url: string }) => void stored.push(typeof req === 'string' ? req : new URL(req.url).pathname),
  };
  const response = { ok: true, headers: new Headers({ 'content-type': 'text/html' }), clone: () => response };
  vm.runInNewContext(fs.readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), {
    self: { addEventListener: (name: string, fn: (event: unknown) => void) => (handlers[name] = fn), location: { origin: 'https://laras.test' } },
    caches: { open: async () => cache, match: async () => undefined, keys: async () => [] },
    fetch: async () => response,
    URL,
  });
  const visit = async (path: string, mode = 'no-cors') => {
    let answered: Promise<unknown> | undefined;
    handlers.fetch({ request: { method: 'GET', url: `https://laras.test${path}`, mode }, respondWith: (p: Promise<unknown>) => (answered = p) });
    await answered;
    await new Promise((resolve) => setImmediate(resolve));
  };
  await visit('/media/lessons/private.png');
  await visit('/media/lessons/private.png', 'navigate');
  await visit('/other/private.webp');
  await visit('/api/files/1.png');
  assert.deepEqual(stored, []);
  await visit('/?reset=secret', 'navigate');
  await visit('/assets/app-1.js');
  assert.deepEqual(stored, ['/', '/assets/app-1.js']);
});
