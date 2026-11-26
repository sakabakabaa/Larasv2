import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { isAiDraftStale } from '../repositories/gradesRepo.ts';

test('isAiDraftStale treats unparseable or NaN timestamps as stale', () => {
  const rubricUpdatedAt = new Date('2026-01-01T00:00:00Z');
  const now = new Date('2026-01-03T00:00:00Z');
  assert.equal(
    isAiDraftStale({ generatedAt: 'Just now', generatedForRevision: 1 } as never, 1, rubricUpdatedAt, now),
    true
  );
  assert.equal(
    isAiDraftStale({ generatedAt: '', generatedForRevision: 1 } as never, 1, rubricUpdatedAt, now),
    true
  );
  assert.equal(
    isAiDraftStale({ generatedAt: 'not-a-timestamp', generatedForRevision: 1 } as never, 1, rubricUpdatedAt, now),
    true
  );
  assert.equal(
    isAiDraftStale({ generatedAt: '2026-01-02T00:00:00Z', generatedForRevision: Number.NaN } as never, 1, rubricUpdatedAt, now),
    true
  );
});

test('POST .../ai-draft sets server metadata and release/release-batch reject stale AI drafts with 409', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const past = new Date('2026-01-01T00:00:00Z');
  const newer = new Date('2026-01-05T00:00:00Z');

  await db.insert(schema.users).values([
    { id: 'sd-lec', role: 'dosen', name: 'SD Lec', email: 'sd-lec@example.test', initials: 'SL' },
    { id: 'sd-stu-1', role: 'mahasiswa', name: 'SD Stu 1', email: 'sd-s1@example.test', nim: '55555551', initials: 'S1' },
    { id: 'sd-stu-2', role: 'mahasiswa', name: 'SD Stu 2', email: 'sd-s2@example.test', nim: '55555552', initials: 'S2' },
  ]);

  await db.insert(schema.courses).values({
    id: 'sd-course',
    lecturerId: 'sd-lec',
    code: 'SD-101',
    title: 'Stale Draft Course',
    instructor: 'SD Lec',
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

  await db.insert(schema.assignments).values({
    id: 'sd-asg',
    courseId: 'sd-course',
    title: 'Stale Draft Asg',
    category: 'Assignments',
    dueDate: '2026-12-01',
    dueTime: '23:59',
    points: 100,
    publicToken: 'sd-pub-tok-1',
    published: true,
    brief: '',
    instructions: [],
    rubric: [],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: past,
    updatedAt: newer,
  });

  await db.insert(schema.submissions).values([
    {
      id: 'sd-sub-1',
      assignmentId: 'sd-asg',
      courseId: 'sd-course',
      studentId: 'sd-stu-1',
      status: 'graded',
      score: 85,
      submittedAt: past.toISOString(),
      revisions: [{ version: 1, submittedAt: past.toISOString(), mode: 'text', textResponse: 'Answer 1' }],
      annotations: [],
      aiDraft: {
        generatedAt: 'Just now',
        generatedForRevision: 1,
        suggestedScore: 85,
        summaryFeedback: 'Good',
        strengths: [],
        improvements: [],
        annotations: [],
        approved: true,
        missedErrors: [],
      },
      released: false,
      createdAt: past,
      updatedAt: past,
    },
    {
      id: 'sd-sub-2',
      assignmentId: 'sd-asg',
      courseId: 'sd-course',
      studentId: 'sd-stu-2',
      status: 'graded',
      score: 90,
      submittedAt: past.toISOString(),
      revisions: [{ version: 1, submittedAt: past.toISOString(), mode: 'text', textResponse: 'Answer 2' }],
      annotations: [],
      aiDraft: null,
      released: false,
      createdAt: past,
      updatedAt: past,
    },
  ]);

  const lecSession = await createSession('sd-lec');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const call = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${lecSession.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    // Single release of sd-sub-1 fails with 409 because generatedAt is 'Just now' (NaN)
    const singleStale = await call('/api/submissions/sd-sub-1/release', {});
    assert.equal(singleStale.status, 409);
    const singleBody = (await singleStale.json()) as { error: string };
    assert.match(singleBody.error, /stale/i);

    // Batch release also fails with 409 and leaves sd-sub-2 unreleased too
    const batchStale = await call('/api/grades/release-batch', { courseId: 'sd-course', assignmentId: 'sd-asg' });
    assert.equal(batchStale.status, 409);
    const [sub2AfterStale] = await db.select().from(schema.submissions).where(eq(schema.submissions.id, 'sd-sub-2'));
    assert.equal(sub2AfterStale?.released, false);

    // POST .../ai-draft ignores spoofed client generatedAt and generatedForRevision
    const draftRes = await call('/api/submissions/sd-sub-1/ai-draft', {
      draft: {
        generatedAt: 'Just now',
        generatedForRevision: 999,
        suggestedScore: 88,
        summaryFeedback: 'Fresh draft',
        strengths: [],
        improvements: [],
        annotations: [],
        approved: false,
        missedErrors: [],
      },
    });
    assert.equal(draftRes.status, 200);
    const draftBody = (await draftRes.json()) as {
      submission: { aiDraft: { generatedAt: string; generatedForRevision: number } };
    };
    assert.equal(draftBody.submission.aiDraft.generatedForRevision, 1);
    assert.ok(Number.isFinite(Date.parse(draftBody.submission.aiDraft.generatedAt)));
    assert.notEqual(draftBody.submission.aiDraft.generatedAt, 'Just now');

    // Now single release succeeds (200)
    const singleOk = await call('/api/submissions/sd-sub-1/release', {});
    assert.equal(singleOk.status, 200);

    // And batch release succeeds for remaining sd-sub-2 (200)
    const batchOk = await call('/api/grades/release-batch', { courseId: 'sd-course', assignmentId: 'sd-asg' });
    assert.equal(batchOk.status, 200);
    const batchOkBody = (await batchOk.json()) as { count: number };
    assert.equal(batchOkBody.count, 1);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
