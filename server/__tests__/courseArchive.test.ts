import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('course archive: defaults to null, enforces role/owner/payload guards, persists archive & restore with audit rows, and hides from catalog', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'arc-test-ai-key';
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
    id: 'arc-lec-owner',
    role: 'dosen',
    name: 'Dr. Pemilik Arsip',
    email: 'arc-owner@example.test',
    password: 'LecturerPassword123!',
  });
  const otherLec = await createTestUserWithSession({
    id: 'arc-lec-other',
    role: 'dosen',
    name: 'Dr. Dosen Lain',
    email: 'arc-other@example.test',
    password: 'LecturerPassword123!',
  });
  const admin = await createTestUserWithSession({
    id: 'arc-admin',
    role: 'admin',
    name: 'Admin Arsip',
    email: 'arc-admin@example.test',
    password: 'AdminPassword123!',
  });
  const student = await createTestUserWithSession({
    id: 'arc-stu-1',
    role: 'mahasiswa',
    name: 'Mahasiswa Arsip',
    email: 'arc-stu1@example.test',
    nim: '24040001',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });

  await db.insert(schema.courses).values({
    id: 'arc-course',
    lecturerId: owner.id,
    code: 'ARC-101',
    title: 'Archive Lifecycle Course',
    instructor: 'Dr. Pemilik Arsip',
    semester: 'Ganjil 2026/2027',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    selfEnrollMode: 'open',
    studentAILimits: {
      enabled: true,
      dailyMessageLimit: 20,
      usedToday: 0,
      hintsOnly: true,
      allowedFeatures: ['assistant'],
    },
  });

  await db.insert(schema.enrollments).values({
    id: 'arc-enr-1',
    courseId: 'arc-course',
    studentId: student.id,
    status: 'active',
  });

  // Default state: not archived
  const fresh = await coursesRepo.findCourseRowById('arc-course');
  assert.equal(fresh?.archivedAt ?? null, null);

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const patchArchive = (token: string | null, body: unknown) =>
    fetch(`${base}/api/courses/arc-course/archive`, {
      method: 'PATCH',
      headers: {
        'X-Requested-With': 'LarasApp',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    // Auth & role guards
    assert.equal((await patchArchive(null, { archived: true })).status, 401);
    assert.equal((await patchArchive(student.token, { archived: true })).status, 403);
    assert.equal((await patchArchive(otherLec.token, { archived: true })).status, 403);
    // Admins may archive/restore any course (admin course cleanup); restore so later assertions start unarchived.
    assert.equal((await patchArchive(admin.token, { archived: true })).status, 200);
    assert.equal((await patchArchive(admin.token, { archived: false })).status, 200);

    // Payload validation: must be strictly boolean
    for (const bad of [{ archived: 'true' }, { archived: 1 }, { archived: null }, {}, ['true']]) {
      const res = await patchArchive(owner.token, bad);
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(bad)}`);
    }
    assert.equal((await coursesRepo.findCourseRowById('arc-course'))?.archivedAt ?? null, null);

    // Owner archives the course
    const archiveRes = await patchArchive(owner.token, { archived: true });
    assert.equal(archiveRes.status, 200);
    const archiveBody = (await archiveRes.json()) as {
      course: { id: string; archivedAt?: string | null };
    };
    assert.equal(archiveBody.course.id, 'arc-course');
    assert.ok(typeof archiveBody.course.archivedAt === 'string' && archiveBody.course.archivedAt.length > 0);
    assert.ok((await coursesRepo.findCourseRowById('arc-course'))?.archivedAt instanceof Date);

    // Archived course still appears in student workspace with archivedAt populated (for Past tab)
    const wsRes = await fetch(`${base}/api/workspace`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(wsRes.status, 200);
    const wsBody = (await wsRes.json()) as {
      courses: Array<{ id: string; archivedAt?: string | null }>;
    };
    const wsCourse = wsBody.courses.find((c) => c.id === 'arc-course');
    assert.ok(wsCourse);
    assert.ok(typeof wsCourse.archivedAt === 'string' && wsCourse.archivedAt.length > 0);

    // Archived course is hidden from open catalog & rejects self-enrollment
    const catRes = await fetch(`${base}/api/courses/catalog`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(catRes.status, 200);
    const catBody = (await catRes.json()) as { courses: Array<{ id: string }> };
    assert.equal(catBody.courses.some((c) => c.id === 'arc-course'), false);

    const selfEnrollArchived = await fetch(`${base}/api/courses/arc-course/self-enroll`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${student.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(selfEnrollArchived.status, 403);
    assert.equal(((await selfEnrollArchived.json()) as { code: string }).code, 'course_archived');

    // Owner restores the course
    const restoreRes = await patchArchive(owner.token, { archived: false });
    assert.equal(restoreRes.status, 200);
    const restoreBody = (await restoreRes.json()) as {
      course: { id: string; archivedAt?: string | null };
    };
    assert.equal(restoreBody.course.archivedAt, null);
    assert.equal((await coursesRepo.findCourseRowById('arc-course'))?.archivedAt ?? null, null);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }

  // Transactional audit rows recorded for both Archive and Restore
  const archivedAudits = await db
    .select()
    .from(schema.auditLogs)
    .where(and(eq(schema.auditLogs.courseId, 'arc-course'), eq(schema.auditLogs.action, 'Archived Course')));
  const restoredAudits = await db
    .select()
    .from(schema.auditLogs)
    .where(and(eq(schema.auditLogs.courseId, 'arc-course'), eq(schema.auditLogs.action, 'Restored Course')));
  const ownerArchived = archivedAudits.filter((a) => a.actorId === owner.id);
  const ownerRestored = restoredAudits.filter((a) => a.actorId === owner.id);
  assert.equal(ownerArchived.length, 1);
  assert.equal(ownerRestored.length, 1);
  assert.equal(archivedAudits.filter((a) => a.actorId === admin.id).length, 1);
  assert.equal(restoredAudits.filter((a) => a.actorId === admin.id).length, 1);

  await closeDatabase();
});
