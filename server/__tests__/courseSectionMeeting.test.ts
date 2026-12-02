import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('PATCH /api/courses/:courseId/sections/:sectionId/meeting: persists/clears per-class schedule, enforces auth/scoping/validation, and flows into /api/workspace', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'section-meeting-test-ai-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
  ]);
  await runMigrations();
  const db = getDb();

  const owner = await createTestUserWithSession({
    id: 'smtg-owner',
    role: 'dosen',
    name: 'Dr. Kelas',
    email: 'smtg-owner@example.test',
    password: 'LecturerPassword123!',
  });
  const otherLec = await createTestUserWithSession({
    id: 'smtg-other-lec',
    role: 'dosen',
    name: 'Dr. Pengampu Lain',
    email: 'smtg-other-lec@example.test',
    password: 'LecturerPassword123!',
  });
  const studentA = await createTestUserWithSession({
    id: 'smtg-stu-a',
    role: 'mahasiswa',
    name: 'Mahasiswa Kelas A',
    email: 'smtg-stu-a@example.test',
    nim: '24091001',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });
  const studentB = await createTestUserWithSession({
    id: 'smtg-stu-b',
    role: 'mahasiswa',
    name: 'Mahasiswa Kelas B',
    email: 'smtg-stu-b@example.test',
    nim: '24091002',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });

  const baseCourseRow = {
    lecturerId: owner.id,
    instructor: 'Dr. Kelas',
    semester: 'Ganjil 2026/2027',
    coverImage: '',
    scheduleLabel: 'Mon · 08:00-09:40',
    nextClassLabel: 'Next class · Ruang Umum',
    meeting: {
      daysOfWeek: [1],
      startTime: '08:00',
      endTime: '09:40',
      room: 'Ruang Umum',
    },
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    courseDetails: { credits: 3 },
    studentAILimits: {
      enabled: true,
      dailyMessageLimit: 20,
      usedToday: 0,
      hintsOnly: true,
      allowedFeatures: ['assistant'],
    },
  };

  await db.insert(schema.courses).values([
    {
      ...baseCourseRow,
      id: 'smtg-course',
      code: 'JR242',
      title: 'Per-Class Schedule Test',
    },
    {
      ...baseCourseRow,
      id: 'smtg-course-2',
      code: 'JR243',
      title: 'Sibling Course Test',
    },
  ]);

  await db.insert(schema.courseSections).values([
    { id: 'sec-a', courseId: 'smtg-course', name: 'Kelas A', sortOrder: 0 },
    { id: 'sec-b', courseId: 'smtg-course', name: 'Kelas B', sortOrder: 1 },
    { id: 'sec-other', courseId: 'smtg-course-2', name: 'Kelas X', sortOrder: 0 },
  ]);

  await db.insert(schema.enrollments).values([
    { id: 'smtg-enr-a', courseId: 'smtg-course', studentId: studentA.id, sectionId: 'sec-a' },
    { id: 'smtg-enr-b', courseId: 'smtg-course', studentId: studentB.id, sectionId: 'sec-b' },
  ]);

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const patchMeeting = (courseId: string, sectionId: string, token: string, body: unknown) =>
    fetch(`${base}/api/courses/${courseId}/sections/${sectionId}/meeting`, {
      method: 'PATCH',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  const getWorkspace = (token: string) =>
    fetch(`${base}/api/workspace`, {
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
      },
    });

  try {
    // 1. Authorization & scoping checks
    const stuRes = await patchMeeting('smtg-course', 'sec-a', studentA.token, {
      daysOfWeek: [2],
      startTime: '13:00',
      endTime: '16:30',
      room: 'R.201',
    });
    assert.equal(stuRes.status, 403);

    const otherLecRes = await patchMeeting('smtg-course', 'sec-a', otherLec.token, {
      daysOfWeek: [2],
      startTime: '13:00',
      endTime: '16:30',
      room: 'R.201',
    });
    assert.equal(otherLecRes.status, 403);

    const missingCourseRes = await patchMeeting('no-such-course', 'sec-a', owner.token, {
      daysOfWeek: [2],
      startTime: '13:00',
      endTime: '16:30',
      room: 'R.201',
    });
    assert.equal(missingCourseRes.status, 404);

    const missingSecRes = await patchMeeting('smtg-course', 'no-such-sec', owner.token, {
      daysOfWeek: [2],
      startTime: '13:00',
      endTime: '16:30',
      room: 'R.201',
    });
    assert.equal(missingSecRes.status, 404);

    // Section belongs to a DIFFERENT course (even though owner owns both) -> 404
    const wrongCourseSecRes = await patchMeeting('smtg-course', 'sec-other', owner.token, {
      daysOfWeek: [2],
      startTime: '13:00',
      endTime: '16:30',
      room: 'R.201',
    });
    assert.equal(wrongCourseSecRes.status, 404);

    // 2. Validation failures -> 400 (including rejecting credits)
    const invalidPayloads: Array<{ label: string; body: unknown }> = [
      { label: 'empty days', body: { daysOfWeek: [], startTime: '13:00', endTime: '16:30', room: '' } },
      { label: 'duplicate days', body: { daysOfWeek: [2, 2], startTime: '13:00', endTime: '16:30', room: '' } },
      { label: 'day 0', body: { daysOfWeek: [0], startTime: '13:00', endTime: '16:30', room: '' } },
      { label: 'day 8', body: { daysOfWeek: [8], startTime: '13:00', endTime: '16:30', room: '' } },
      { label: 'end equals start', body: { daysOfWeek: [2], startTime: '13:00', endTime: '13:00', room: '' } },
      { label: 'end before start', body: { daysOfWeek: [2], startTime: '16:30', endTime: '13:00', room: '' } },
      { label: 'room > 80 chars', body: { daysOfWeek: [2], startTime: '13:00', endTime: '16:30', room: 'R'.repeat(81) } },
      { label: 'credits rejected', body: { daysOfWeek: [2], startTime: '13:00', endTime: '16:30', room: 'R.201', credits: 3 } },
      { label: 'nested credits rejected', body: { meeting: { daysOfWeek: [2], startTime: '13:00', endTime: '16:30', credits: 2 } } },
      { label: 'non-object meeting', body: { meeting: 'Tuesday' } },
      { label: 'array body', body: [1, 2] },
    ];

    for (const tc of invalidPayloads) {
      const res = await patchMeeting('smtg-course', 'sec-a', owner.token, tc.body);
      assert.equal(res.status, 400, `expected 400 for ${tc.label}`);
      const errBody = (await res.json()) as { error?: string };
      assert.ok(typeof errBody.error === 'string' && errBody.error.length > 0, `expected error message for ${tc.label}`);
    }

    // 3. Persist Kelas A meeting (unsorted days with Sunday=7, trimmed room)
    const setARes = await patchMeeting('smtg-course', 'sec-a', owner.token, {
      daysOfWeek: [7, 2],
      startTime: '13:00',
      endTime: '16:30',
      room: '  Ruang A-204  ',
    });
    assert.equal(setARes.status, 200);
    const setABody = (await setARes.json()) as {
      section: {
        id: string;
        name: string;
        scheduleNote: string | null;
        meeting: { daysOfWeek: number[]; startTime: string; endTime: string; room: string } | null;
      };
      sections: Array<{ id: string; meeting: unknown; scheduleNote: string | null }>;
      unassignedCount: number;
    };
    assert.equal(setABody.section.id, 'sec-a');
    assert.deepEqual(setABody.section.meeting, {
      daysOfWeek: [2, 7],
      startTime: '13:00',
      endTime: '16:30',
      room: 'Ruang A-204',
    });
    assert.equal(setABody.section.scheduleNote, 'Tue, Sun · 13:00-16:30');
    assert.equal(setABody.sections.length, 2);

    // 4. Persist Kelas B meeting via wrapped { meeting: ... } and legacy AM/PM times
    const setBRes = await patchMeeting('smtg-course', 'sec-b', owner.token, {
      meeting: {
        daysOfWeek: [4],
        startTime: '1:00 PM',
        endTime: '4:30 PM',
        room: '   ',
      },
    });
    assert.equal(setBRes.status, 200);
    const setBBody = (await setBRes.json()) as typeof setABody;
    assert.deepEqual(setBBody.section.meeting, {
      daysOfWeek: [4],
      startTime: '13:00',
      endTime: '16:30',
      room: '',
    });
    assert.equal(setBBody.section.scheduleNote, 'Thu · 13:00-16:30');

    // Verify DB persistence
    const dbRows = await db
      .select()
      .from(schema.courseSections)
      .where(eq(schema.courseSections.courseId, 'smtg-course'));
    const dbA = dbRows.find((r) => r.id === 'sec-a');
    const dbB = dbRows.find((r) => r.id === 'sec-b');
    assert.deepEqual(dbA?.meeting, {
      daysOfWeek: [2, 7],
      startTime: '13:00',
      endTime: '16:30',
      room: 'Ruang A-204',
    });
    assert.equal(dbA?.scheduleNote, 'Tue, Sun · 13:00-16:30');
    assert.deepEqual(dbB?.meeting, {
      daysOfWeek: [4],
      startTime: '13:00',
      endTime: '16:30',
      room: '',
    });
    assert.equal(dbB?.scheduleNote, 'Thu · 13:00-16:30');

    // 5. Verify /api/workspace payloads for lecturer vs students
    const lecWsRes = await getWorkspace(owner.token);
    assert.equal(lecWsRes.status, 200);
    const lecWs = (await lecWsRes.json()) as {
      courseSections?: Record<string, Array<{ id: string; name: string; meeting: unknown }>>;
      studentSections?: Record<string, Record<string, { sectionId: string; sectionName: string; meeting?: unknown }>>;
    };
    const lecSecs = lecWs.courseSections?.['smtg-course'] ?? [];
    assert.equal(lecSecs.length, 2);
    assert.deepEqual(lecSecs.find((s) => s.id === 'sec-a')?.meeting, {
      daysOfWeek: [2, 7],
      startTime: '13:00',
      endTime: '16:30',
      room: 'Ruang A-204',
    });
    assert.deepEqual(lecSecs.find((s) => s.id === 'sec-b')?.meeting, {
      daysOfWeek: [4],
      startTime: '13:00',
      endTime: '16:30',
      room: '',
    });

    const stuAWsRes = await getWorkspace(studentA.token);
    assert.equal(stuAWsRes.status, 200);
    const stuAWs = (await stuAWsRes.json()) as typeof lecWs;
    assert.equal(stuAWs.courseSections, undefined, 'students must not receive courseSections map');
    const stuAMap = stuAWs.studentSections?.['smtg-course'] ?? {};
    assert.deepEqual(Object.keys(stuAMap), [studentA.id]);
    assert.equal(stuAMap[studentA.id].sectionId, 'sec-a');
    assert.equal(stuAMap[studentA.id].sectionName, 'Kelas A');
    assert.deepEqual(stuAMap[studentA.id].meeting, {
      daysOfWeek: [2, 7],
      startTime: '13:00',
      endTime: '16:30',
      room: 'Ruang A-204',
    });

    const stuBWsRes = await getWorkspace(studentB.token);
    assert.equal(stuBWsRes.status, 200);
    const stuBWs = (await stuBWsRes.json()) as typeof lecWs;
    const stuBMap = stuBWs.studentSections?.['smtg-course'] ?? {};
    assert.deepEqual(Object.keys(stuBMap), [studentB.id]);
    assert.deepEqual(stuBMap[studentB.id].meeting, {
      daysOfWeek: [4],
      startTime: '13:00',
      endTime: '16:30',
      room: '',
    });

    // 6. Clear Kelas B override with { meeting: null }
    const clearBRes = await patchMeeting('smtg-course', 'sec-b', owner.token, { meeting: null });
    assert.equal(clearBRes.status, 200);
    const clearBBody = (await clearBRes.json()) as typeof setABody;
    assert.equal(clearBBody.section.meeting, null);
    assert.equal(clearBBody.section.scheduleNote, null);

    // Confirm DB & student B workspace reflect cleared override (null -> falls back to course default)
    const [dbBAfter] = await db
      .select()
      .from(schema.courseSections)
      .where(eq(schema.courseSections.id, 'sec-b'));
    assert.equal(dbBAfter?.meeting, null);
    assert.equal(dbBAfter?.scheduleNote, null);

    const stuBWsAfterRes = await getWorkspace(studentB.token);
    const stuBWsAfter = (await stuBWsAfterRes.json()) as typeof lecWs;
    assert.equal(stuBWsAfter.studentSections?.['smtg-course']?.[studentB.id]?.meeting, null);

    // 7. Audit logs recorded for all 3 successful mutations (set A, set B, clear B)
    const audits = await db
      .select()
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.courseId, 'smtg-course'),
          eq(schema.auditLogs.action, 'Updated Class Weekly Schedule')
        )
      );
    assert.equal(audits.length, 3);
    assert.ok(audits.every((a) => a.actorId === owner.id && a.actorRole === 'dosen'));
  } finally {
    server.close();
    await closeDatabase();
  }
});
