import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('course empty-cell mode: defaults to skip, lecturer owner can set zero, others get 403, invalid value 400, audit row written', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'ecm-test-ai-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, coursesRepo] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/coursesRepo.ts'),
  ]);
  await runMigrations();
  const db = getDb();

  const owner = await createTestUserWithSession({
    id: 'ecm-lec',
    role: 'dosen',
    name: 'Dr. Pemilik',
    email: 'ecm-lec@example.test',
    password: 'LecturerPassword123!',
  });
  const otherLec = await createTestUserWithSession({
    id: 'ecm-lec-2',
    role: 'dosen',
    name: 'Dr. Lainnya',
    email: 'ecm-lec2@example.test',
    password: 'LecturerPassword123!',
  });
  const student = await createTestUserWithSession({
    id: 'ecm-stu',
    role: 'mahasiswa',
    name: 'Mahasiswa Contoh',
    email: 'ecm-stu@example.test',
    nim: '24030001',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });

  await db.insert(schema.courses).values({
    id: 'ecm-course',
    lecturerId: owner.id,
    code: 'ECM-1',
    title: 'Empty Cell Mode Course',
    instructor: 'Dr. Pemilik',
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

  // Default for a course that never set the option.
  const fresh = await coursesRepo.findCourseRowById('ecm-course');
  assert.equal(fresh?.emptyCellMode, 'skip');

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const patch = (token: string, body: unknown) =>
    fetch(`${base}/api/courses/ecm-course/empty-cell-mode`, {
      method: 'PATCH',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    // Student and a non-owner lecturer are rejected.
    const studentRes = await patch(student.token, { mode: 'zero' });
    assert.equal(studentRes.status, 403);
    const otherRes = await patch(otherLec.token, { mode: 'zero' });
    assert.equal(otherRes.status, 403);

    // Anything other than 'skip' | 'zero' is a 400, and nothing is stored.
    for (const body of [{ mode: 'blank' }, { mode: '' }, { mode: null }, {}, { mode: 0 }, ['zero']]) {
      const res = await patch(owner.token, body);
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
    }
    const stillSkip = await coursesRepo.findCourseRowById('ecm-course');
    assert.equal(stillSkip?.emptyCellMode, 'skip');

    // Owner lecturer sets zero; the response and the stored value both reflect it.
    const ownerRes = await patch(owner.token, { mode: 'zero' });
    assert.equal(ownerRes.status, 200);
    const body = (await ownerRes.json()) as { course: { id: string; emptyCellMode?: string } };
    assert.equal(body.course.id, 'ecm-course');
    assert.equal(body.course.emptyCellMode, 'zero');
    const persisted = await coursesRepo.findCourseRowById('ecm-course');
    assert.equal(persisted?.emptyCellMode, 'zero');

    // Setting back to skip works too.
    const backRes = await patch(owner.token, { mode: 'skip' });
    assert.equal(backRes.status, 200);
    assert.equal((await coursesRepo.findCourseRowById('ecm-course'))?.emptyCellMode, 'skip');
  } finally {
    server.close();
  }

  // Audit: one row per successful change, attributed to the owner.
  const audits = await db
    .select()
    .from(schema.auditLogs)
    .where(and(eq(schema.auditLogs.courseId, 'ecm-course'), eq(schema.auditLogs.action, 'Updated Empty Cell Mode')));
  assert.equal(audits.length, 2);
  assert.ok(audits.every((a) => a.actorId === owner.id && a.category === 'grades'));
  assert.match(audits[0].details, /0|nothing/);

  await closeDatabase();
});
