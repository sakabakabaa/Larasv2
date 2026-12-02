import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('PATCH /api/courses/:courseId/meeting: persists schedule, credits, labels, preserves courseDetails, enforces auth & validation', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'meeting-test-ai-key';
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
    id: 'mtg-owner',
    role: 'dosen',
    name: 'Dr. Jadwal',
    email: 'mtg-owner@example.test',
    password: 'LecturerPassword123!',
  });
  const otherLec = await createTestUserWithSession({
    id: 'mtg-other',
    role: 'dosen',
    name: 'Dr. Lainnya',
    email: 'mtg-other@example.test',
    password: 'LecturerPassword123!',
  });
  const student = await createTestUserWithSession({
    id: 'mtg-stu',
    role: 'mahasiswa',
    name: 'Mahasiswa Contoh',
    email: 'mtg-stu@example.test',
    nim: '24090001',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });

  await db.insert(schema.courses).values({
    id: 'mtg-course',
    lecturerId: owner.id,
    code: 'MTG-101',
    title: 'Weekly Schedule Test Course',
    instructor: 'Dr. Jadwal',
    semester: 'Ganjil 2026/2027',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    courseDetails: {
      academicYear: '2026/2027',
      prerequisites: 'Basic Foundation',
    },
    studentAILimits: {
      enabled: true,
      dailyMessageLimit: 20,
      usedToday: 0,
      hintsOnly: true,
      allowedFeatures: ['assistant'],
    },
  });

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const patch = (courseId: string, token: string, body: unknown) =>
    fetch(`${base}/api/courses/${courseId}/meeting`, {
      method: 'PATCH',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    // Authorization: student -> 403, non-owner lecturer -> 403, missing course -> 404
    const stuRes = await patch('mtg-course', student.token, {
      daysOfWeek: [1, 3],
      startTime: '09:00',
      endTime: '10:20',
      room: 'R.201',
    });
    assert.equal(stuRes.status, 403);

    const otherRes = await patch('mtg-course', otherLec.token, {
      daysOfWeek: [1, 3],
      startTime: '09:00',
      endTime: '10:20',
      room: 'R.201',
    });
    assert.equal(otherRes.status, 403);

    const missingRes = await patch('does-not-exist', owner.token, {
      daysOfWeek: [1, 3],
      startTime: '09:00',
      endTime: '10:20',
      room: 'R.201',
    });
    assert.equal(missingRes.status, 404);

    // Validation failures -> 400
    const invalidPayloads: Array<{ label: string; body: unknown }> = [
      { label: 'empty days', body: { daysOfWeek: [], startTime: '09:00', endTime: '10:00', room: '' } },
      { label: 'duplicate days', body: { daysOfWeek: [1, 1], startTime: '09:00', endTime: '10:00', room: '' } },
      { label: 'day 0', body: { daysOfWeek: [0], startTime: '09:00', endTime: '10:00', room: '' } },
      { label: 'day 8', body: { daysOfWeek: [8], startTime: '09:00', endTime: '10:00', room: '' } },
      { label: 'non-integer day', body: { daysOfWeek: [1.5], startTime: '09:00', endTime: '10:00', room: '' } },
      { label: 'string day', body: { daysOfWeek: ['1'], startTime: '09:00', endTime: '10:00', room: '' } },
      { label: 'end equals start', body: { daysOfWeek: [1], startTime: '10:00', endTime: '10:00', room: '' } },
      { label: 'end before start', body: { daysOfWeek: [1], startTime: '14:00', endTime: '13:30', room: '' } },
      { label: 'bad start time', body: { daysOfWeek: [1], startTime: '25:00', endTime: '26:00', room: '' } },
      { label: 'empty times', body: { daysOfWeek: [1], startTime: '', endTime: '', room: '' } },
      { label: 'room over 80 chars', body: { daysOfWeek: [1], startTime: '09:00', endTime: '10:00', room: 'R'.repeat(81) } },
      { label: 'room non-string', body: { daysOfWeek: [1], startTime: '09:00', endTime: '10:00', room: 101 } },
      { label: 'negative credits', body: { daysOfWeek: [1], startTime: '09:00', endTime: '10:00', room: '', credits: -1 } },
      { label: 'credits > 24', body: { daysOfWeek: [1], startTime: '09:00', endTime: '10:00', room: '', credits: 25 } },
      { label: 'fractional credits', body: { daysOfWeek: [1], startTime: '09:00', endTime: '10:00', room: '', credits: 2.5 } },
      { label: 'non-numeric credits', body: { daysOfWeek: [1], startTime: '09:00', endTime: '10:00', room: '', credits: 'three' } },
      { label: 'array body', body: [1, 2] },
    ];

    for (const tc of invalidPayloads) {
      const res = await patch('mtg-course', owner.token, tc.body);
      assert.equal(res.status, 400, `expected 400 for ${tc.label}`);
      const errBody = (await res.json()) as { error?: string };
      assert.ok(typeof errBody.error === 'string' && errBody.error.length > 0, `expected clear error message for ${tc.label}`);
    }

    // Happy path 1: unsorted days including Sunday (7), trimmed room, numeric string credits, preserves other courseDetails
    const res1 = await patch('mtg-course', owner.token, {
      daysOfWeek: [7, 3, 1],
      startTime: '09:00',
      endTime: '10:20',
      room: '  Ruang 204  ',
      credits: '3',
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as {
      course: {
        id: string;
        meeting: { daysOfWeek: number[]; startTime: string; endTime: string; room: string };
        scheduleLabel: string;
        nextClassLabel: string;
        courseDetails: { credits?: number; academicYear?: string; prerequisites?: string };
      };
    };
    assert.deepEqual(body1.course.meeting, {
      daysOfWeek: [1, 3, 7],
      startTime: '09:00',
      endTime: '10:20',
      room: 'Ruang 204',
    });
    assert.equal(body1.course.scheduleLabel, 'Mon, Wed, Sun · 09:00-10:20');
    assert.equal(body1.course.nextClassLabel, 'Next class · Ruang 204');
    assert.equal(body1.course.courseDetails.credits, 3);
    assert.equal(body1.course.courseDetails.academicYear, '2026/2027');
    assert.equal(body1.course.courseDetails.prerequisites, 'Basic Foundation');

    // Verify persisted in DB
    const row1 = await coursesRepo.findCourseRowById('mtg-course');
    assert.deepEqual(row1?.meeting, {
      daysOfWeek: [1, 3, 7],
      startTime: '09:00',
      endTime: '10:20',
      room: 'Ruang 204',
    });
    assert.equal(row1?.scheduleLabel, 'Mon, Wed, Sun · 09:00-10:20');
    assert.equal(row1?.nextClassLabel, 'Next class · Ruang 204');
    assert.deepEqual(row1?.courseDetails, {
      academicYear: '2026/2027',
      prerequisites: 'Basic Foundation',
      credits: 3,
    });

    // Happy path 2: omitting credits keeps existing credits; empty room -> "Next class"; legacy 12h time normalized to 24h
    const res2 = await patch('mtg-course', owner.token, {
      daysOfWeek: [2, 4],
      startTime: '1:30 PM',
      endTime: '3:00 PM',
      room: '   ',
    });
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as typeof body1;
    assert.deepEqual(body2.course.meeting, {
      daysOfWeek: [2, 4],
      startTime: '13:30',
      endTime: '15:00',
      room: '',
    });
    assert.equal(body2.course.scheduleLabel, 'Tue, Thu · 13:30-15:00');
    assert.equal(body2.course.nextClassLabel, 'Next class');
    assert.equal(body2.course.courseDetails.credits, 3);
    assert.equal(body2.course.courseDetails.academicYear, '2026/2027');

    // Happy path 3: empty string credits clears credits while keeping other courseDetails
    const res3 = await patch('mtg-course', owner.token, {
      daysOfWeek: [5],
      startTime: '08:00',
      endTime: '09:40',
      room: 'Lab 1',
      credits: '',
    });
    assert.equal(res3.status, 200);
    const body3 = (await res3.json()) as typeof body1;
    assert.equal(body3.course.courseDetails.credits, undefined);
    assert.equal(body3.course.courseDetails.academicYear, '2026/2027');
    assert.equal(body3.course.courseDetails.prerequisites, 'Basic Foundation');
  } finally {
    server.close();
  }

  // Audit entries recorded for all 3 successful updates
  const audits = await db
    .select()
    .from(schema.auditLogs)
    .where(
      and(
        eq(schema.auditLogs.courseId, 'mtg-course'),
        eq(schema.auditLogs.action, 'Updated Course Weekly Schedule')
      )
    );
  assert.equal(audits.length, 3);
  assert.ok(audits.every((a) => a.actorId === owner.id && a.actorRole === 'dosen'));

  await closeDatabase();
});
