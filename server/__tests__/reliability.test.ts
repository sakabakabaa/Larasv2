import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.SUPPORT_HASH_KEY = 'reliability-test-key';
delete process.env.DATABASE_URL;
delete process.env.GEMINI_API_KEY;

const PASSWORD = 'ValidPass123!';
const now = new Date();
const ago = (ms: number) => new Date(now.getTime() - ms);
const DAY = 24 * 60 * 60 * 1000;

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out waiting for the expected state.');
}

test('reliability', async (t) => {
  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }, sessionsRepo, { eq, sql }, { createCourseRecord }, batches, live, { selfEnrollStudentInCourse }, supportRepo, { courseAnalytics }, mailer, { idempotencyMiddleware, inFlightRequestCount }] =
    await Promise.all([
      import('../../server.ts'),
      import('../db/client.ts'),
      import('../db/schema.ts'),
      import('../security.ts'),
      import('../repositories/sessionsRepo.ts'),
      import('drizzle-orm'),
      import('../repositories/coursesRepo.ts'),
      import('../batchPreGradingService.ts'),
      import('../liveAiGradingService.ts'),
      import('../repositories/selfEnrollRepo.ts'),
      import('../repositories/supportRepo.ts'),
      import('../analytics.ts'),
      import('../mailer.ts'),
      import('../middleware/idempotency.ts'),
    ]);
  await runMigrations();
  const db = getDb();
  const people = [
    { id: 'rl-lec', role: 'dosen' as const },
    { id: 'rl-lec2', role: 'dosen' as const },
    { id: 'rl-admin', role: 'admin' as const },
    ...[1, 2, 3].map((n) => ({ id: `rl-s${n}`, role: 'mahasiswa' as const, nim: `8800000${n}` })),
  ];
  await db.insert(schema.users).values(
    people.map((p) => ({
      ...p,
      name: `Name ${p.id}`,
      email: `${p.id}@example.test`,
      initials: 'RL',
      passwordHash: hashPassword(PASSWORD),
      passwordHashAlgo: 'scrypt' as const,
    }))
  );
  const makeCourse = (lecturerId: string, code: string) =>
    createCourseRecord({ lecturerId, instructorName: lecturerId, code, title: code, semester: 'Ganjil 2026/2027' });
  const course = await makeCourse('rl-lec', 'RLA101');
  const other = await makeCourse('rl-lec2', 'RLB101');
  await db.insert(schema.enrollments).values([
    { id: 'rl-e1', courseId: course.id, studentId: 'rl-s1', status: 'active' },
    { id: 'rl-e2', courseId: course.id, studentId: 'rl-s2', status: 'active' },
    { id: 'rl-e3', courseId: other.id, studentId: 'rl-s3', status: 'active' },
  ]);

  try {
    await t.test('assignment AI runs cut off by a restart finish instead of staying "running"', async () => {
      const assignment = {
        courseId: course.id, category: 'Assignments', dueDate: '2030-01-01', dueTime: '23:59', points: 100, allowedAttempts: 1,
        published: true, brief: 'Explain.', instructions: [], attachments: [], commonErrors: [], elements: [], versions: [],
        rubric: [{ id: 'r1', title: 'Concept', maxPoints: 100, levels: [] }],
      };
      await db.insert(schema.assignments).values([
        { ...assignment, id: 'rl-a1', title: 'One', publicToken: 'rl-p1' },
        { ...assignment, id: 'rl-a2', title: 'Two', publicToken: 'rl-p2' },
      ]);
      const startedAt = ago(60_000);
      const draft = { generatedAt: ago(30_000).toISOString(), generatedForRevision: 0, suggestedScore: 80, summaryFeedback: 'ok', strengths: [], improvements: [], annotations: [], approved: false, missedErrors: [], reviewStatus: 'pending', confidenceLevel: 'high', confidenceScore: 0.9 };
      const { computeSubmissionContentHash } = await import('../../src/shared/gradingRules.ts');
      const text = 'A complete typed answer about the topic.';
      await db.insert(schema.submissions).values(
        ['rl-s1', 'rl-s2'].map((studentId, i) => ({
          id: `rl-sub${i}`, assignmentId: 'rl-a1', courseId: course.id, studentId, status: 'submitted', submittedAt: startedAt.toISOString(),
          submissionMode: 'typed', textResponse: text, revisions: [], annotations: [], ...(i === 0 ? { aiDraft: draft } : {}),
        })) as never
      );
      const batch = { courseId: course.id, initiatedById: 'rl-lec', initiatedByName: 'L', initiatorRole: 'dosen', model: 'm', courseLanguage: 'en', totalItems: 2, eligibleCount: 2, usageDay: '2026-12-23', startedAt };
      await db.insert(schema.aiGradingBatches).values([
        { ...batch, id: 'rl-wave', assignmentId: 'rl-a1', status: 'running', providerBatchName: 'provider-wave:p1:rl-wave' },
        { ...batch, id: 'rl-unsent', assignmentId: 'rl-a2', status: 'queued', providerBatchName: null },
        { ...batch, id: 'rl-gemini', assignmentId: 'rl-a2', status: 'running', providerBatchName: 'batches/real' },
      ] as never);
      const contentHash = computeSubmissionContentHash({ textResponse: text });
      await db.insert(schema.aiGradingBatchItems).values(
        [0, 1].map((i) => ({ id: `rl-item${i}`, batchId: 'rl-wave', submissionId: `rl-sub${i}`, courseId: course.id, assignmentId: 'rl-a1', anonymousRef: `r${i}`, requestIndex: i, submissionRevision: 0, contentHash, status: 'running' })) as never
      );

      await batches.recoverInterruptedBatches();
      const status = async (id: string) => (await db.select().from(schema.aiGradingBatches).where(eq(schema.aiGradingBatches.id, id)))[0]!.status;
      // The first answer already had this run's draft. The second cannot be graded: no approved matrix here.
      assert.equal(await until(() => status('rl-wave'), (s) => s !== 'running'), 'partly_failed');
      const items = await db.select().from(schema.aiGradingBatchItems).where(eq(schema.aiGradingBatchItems.batchId, 'rl-wave'));
      assert.deepEqual(items.sort((a, b) => a.requestIndex - b.requestIndex).map((i) => i.status), ['succeeded', 'failed']);
      assert.equal(await status('rl-unsent'), 'failed');
      assert.equal(await status('rl-gemini'), 'running', 'jobs at Gemini are polled, not touched');
    });

    await t.test('live class AI runs cut off by a restart are continued', async () => {
      const essay = { id: 'w1', type: 'writing', title: 'Essay', instruction: 'Write', instructionDe: '', showGerman: false, points: 10 };
      await db.insert(schema.liveSessions).values({ id: 'rl-live', courseId: course.id, title: 'Live', scheduledDate: '2026-12-01', startTime: '09:00', durationMinutes: 60, joinWindowLabel: '', versions: [], status: 'completed', elements: [essay, { ...essay, id: 'w2' }] } as never);
      const answer = 'This is a long enough written answer that explains the topic with several complete sentences and details.';
      await db.insert(schema.liveAttempts).values({
        id: 'rl-att', sessionId: 'rl-live', studentId: 'rl-s1', checkedInAt: now.toISOString(), lastSavedAt: now.toISOString(), answers: { w1: answer, w2: answer },
        aiDraft: { w1: { generatedAt: now.toISOString(), suggestedScore: 8, summaryFeedback: 'ok', strengths: [], improvements: [], annotations: [], approved: false, missedErrors: [], reviewStatus: 'pending' } },
      } as never);
      await db.insert(schema.liveAiGradingBatches).values({ id: 'rl-lb', courseId: course.id, sessionId: 'rl-live', initiatedById: 'rl-lec', initiatedByName: 'L', initiatorRole: 'dosen', model: 'm', status: 'running', courseLanguage: 'en', totalItems: 2, eligibleCount: 2, usageDay: '2026-12-23' } as never);
      await db.insert(schema.liveAiGradingBatchItems).values(
        ['w1', 'w2'].map((elementId, i) => ({ id: `rl-li${i}`, batchId: 'rl-lb', courseId: course.id, sessionId: 'rl-live', studentId: 'rl-s1', elementId, anonymousRef: `l${i}`, requestIndex: i, attemptRevision: 0, contentHash: 'x', status: i === 0 ? 'running' : 'queued' })) as never
      );
      await live.resumeInterruptedLiveBatches();
      const done = await until(() => live.getLiveBatchById('rl-lb'), (b) => b?.status !== 'running' && b?.status !== 'queued');
      assert.equal(done?.status, 'partly_failed');
      assert.deepEqual(done?.items?.map((i) => i.status), ['succeeded', 'failed']);
    });

    await t.test('a request that ends without a JSON answer does not make its retry hang', async () => {
      const probe = express();
      probe.use(express.json(), idempotencyMiddleware);
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      probe.post('/empty', async (_req, res) => { await gate; res.status(204).end(); });
      const server = probe.listen(0);
      const post = () => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/empty`, { method: 'POST', headers: { 'X-Request-Id': 'rl-same', 'Content-Type': 'application/json' }, body: '{}' });
      try {
        const first = post();
        await until(async () => inFlightRequestCount(), (n) => n === 1);
        const second = post();
        await new Promise((r) => setTimeout(r, 100));
        release();
        assert.equal((await first).status, 204);
        const retry = await second;
        assert.equal(retry.status, 409);
        assert.equal((await retry.json()).code, 'request_interrupted');
        assert.equal(inFlightRequestCount(), 0);
      } finally {
        await new Promise((r) => server.close(r));
      }
    });

    await t.test('a full class refuses the next student and a double join keeps one row', async () => {
      await db.update(schema.courses).set({ selfEnrollMode: 'open', studentsChooseClass: true }).where(eq(schema.courses.id, other.id));
      await db.insert(schema.courseSections).values({ id: 'rl-sec', courseId: other.id, name: 'A', sortOrder: 0, capacity: 1 });
      const join = (studentId: string) => selfEnrollStudentInCourse({ studentId, courseId: other.id, sectionId: 'rl-sec' });
      const results = await Promise.all([join('rl-s1'), join('rl-s2'), join('rl-s1')]);
      const rows = await db.select().from(schema.enrollments).where(eq(schema.enrollments.sectionId, 'rl-sec'));
      assert.equal(rows.length, 1);
      assert.ok(results.some((r) => !r.ok && r.code === 'section_full'));
    });

    await t.test('chat and analytics only read the rows that belong to the reader', async () => {
      const thread = { title: 'T', updatedAtLabel: '', updatedAtMs: 1 };
      await db.insert(schema.chatThreads).values([
        { ...thread, id: 'rl-t1', kind: 'course', courseId: course.id, participantIds: [] },
        { ...thread, id: 'rl-t2', kind: 'course', courseId: other.id, participantIds: [] },
        { ...thread, id: 'rl-t3', kind: 'dm', studentId: 'rl-s1', participantIds: ['rl-lec', 'rl-s1'] },
        { ...thread, id: 'rl-t4', kind: 'guest', studentId: 'rl-s1', participantIds: ['rl-lec', 'rl-s1'] },
      ] as never);
      const ids = async (id: string, role: string) => (await supportRepo.listAccessibleThreadsForUser({ id, role } as never)).map((x) => x.id).sort();
      assert.deepEqual(await ids('rl-lec', 'dosen'), ['rl-t1', 'rl-t3']);
      assert.deepEqual(await ids('rl-s2', 'mahasiswa'), ['rl-t1']);
      assert.deepEqual(await ids('rl-s3', 'mahasiswa'), ['rl-t2']);
      assert.deepEqual(await ids('rl-admin', 'admin'), []);

      await db.insert(schema.attendanceSessions).values([course.id, other.id].map((courseId, i) => ({ id: `rl-as${i}`, courseId, title: `S${i}`, date: '2026-12-01' })) as never);
      await db.insert(schema.attendanceRecords).values([
        { id: 'rl-ar1', sessionId: 'rl-as0', studentId: 'rl-s1', status: 'present' },
        { id: 'rl-ar2', sessionId: 'rl-as1', studentId: 'rl-s3', status: 'present' },
      ] as never);
      const stats = (await courseAnalytics(course.id, 'dosen')) as { participationByClass: { classId: string; participants: number }[] };
      assert.deepEqual(stats.participationByClass.filter((c) => c.classId.startsWith('rl-as')).map((c) => [c.classId, c.participants]), [['rl-as0', 1]]);
    });

    await t.test('cleanup removes only what has expired', async () => {
      await db.insert(schema.sessions).values([
        { id: 'rl-old', userId: 'rl-s1', tokenHash: 'rl-old', lastRenewedAt: now, expiresAt: ago(1000) },
        { id: 'rl-new', userId: 'rl-s1', tokenHash: 'rl-new', lastRenewedAt: now, expiresAt: new Date(now.getTime() + DAY) },
      ] as never);
      const key = { actorScope: 'a', method: 'POST', path: '/x', requestHash: 'h', statusCode: 200, responseBody: {} };
      await db.insert(schema.idempotencyKeys).values([
        { ...key, id: 'rl-k1', requestId: '1', createdAt: ago(31 * DAY) },
        { ...key, id: 'rl-k2', requestId: '2', createdAt: ago(29 * DAY) },
      ] as never);
      await sessionsRepo.purgeExpiredAuthRows();
      assert.deepEqual((await db.select({ id: schema.sessions.id }).from(schema.sessions)).map((r) => r.id), ['rl-new']);
      assert.deepEqual((await db.select({ id: schema.idempotencyKeys.id }).from(schema.idempotencyKeys)).map((r) => r.id), ['rl-k2']);
    });

    await t.test('an admin still gets the temporary password when the notice email fails', async () => {
      const server = http.createServer(app).listen(0);
      const session = await sessionsRepo.createSession('rl-admin');
      const call = async (path: string, body: unknown) => {
        const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
          method: 'POST',
          headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
          body: JSON.stringify(body),
        });
        return { status: res.status, body: (await res.json()) as Record<string, unknown> };
      };
      mailer.setMailer({ sendMail: async () => { throw new Error('mail server down'); } });
      try {
        await db.update(schema.sessions).set({ stepUpVerifiedAt: new Date() }).where(eq(schema.sessions.id, session.id));
        const res = await call('/api/admin/users/rl-s2/password', { mode: 'temporary', reason: 'Student lost access to the account' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(res.body.temporaryPassword);
        assert.equal(res.body.noticeSent, false);
      } finally {
        mailer.resetMailer();
        await new Promise((r) => server.close(r));
      }
    });

    await t.test('the lookup indexes exist', async () => {
      const result = (await db.execute(sql`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`)) as unknown as { rows: { indexname: string }[] };
      const names = new Set(result.rows.map((r) => r.indexname));
      for (const name of ['course_files_folder_id_idx', 'course_folders_parent_id_idx', 'chat_threads_student_id_idx', 'attendance_sessions_section_id_idx', 'live_sessions_section_id_idx', 'ai_grading_batches_initiated_by_idx', 'live_ai_batches_initiated_by_idx']) {
        assert.ok(names.has(name), name);
      }
    });
  } finally {
    await closeDatabase();
  }
});
