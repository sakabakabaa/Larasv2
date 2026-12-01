import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('migration 0031 adds attendance_records.note and keeps existing records', async () => {
  const journal = JSON.parse(fs.readFileSync(path.resolve('drizzle/meta/_journal.json'), 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  const at0031 = journal.entries.findIndex((e) => e.tag === '0031_attendance_record_note');
  assert.ok(at0031 >= 0, 'migration 0031 must be in the journal');
  assert.equal(journal.entries[at0031].idx, 31);
  const before = journal.entries.slice(0, at0031);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'larasv2-att-note-'));
  try {
    fs.mkdirSync(path.join(tmp, 'meta'));
    for (const e of before) {
      fs.copyFileSync(path.resolve('drizzle', `${e.tag}.sql`), path.join(tmp, `${e.tag}.sql`));
    }
    fs.writeFileSync(path.join(tmp, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries: before }));

    const pg = new PGlite();
    await migratePglite(drizzlePglite(pg), { migrationsFolder: tmp });
    await pg.exec(`
      INSERT INTO users (id, role, name, email, initials) VALUES
        ('n-lec', 'dosen', 'Note Lec', 'n-lec@example.test', 'NL'),
        ('n-stu', 'mahasiswa', 'Note Stu', 'n-stu@example.test', 'NS');
      INSERT INTO courses (id, lecturer_id, code, title, instructor, semester, cover_image, schedule_label, next_class_label, meeting, weights, cpl_outcomes, cpmk_outcomes, sections, student_ai_limits)
        VALUES ('n-course', 'n-lec', 'NOTE', 'Note', 'x', 'x', '', '', '', '{}', '[]', '[]', '[]', '[]', '{}');
      INSERT INTO attendance_sessions (id, course_id, title, session_date) VALUES ('n-sess', 'n-course', 'Old', '2030-01-01');
      INSERT INTO attendance_records (id, session_id, student_id, status) VALUES ('n-rec', 'n-sess', 'n-stu', 'late');
    `);

    await migratePglite(drizzlePglite(pg), { migrationsFolder: path.resolve('drizzle') });

    const cols = await pg.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'attendance_records' AND column_name = 'note'`
    );
    assert.equal(cols.rows.length, 1, 'note column must exist after 0031');
    const rec = await pg.query<{ status: string; note: string | null }>(
      `SELECT status, note FROM attendance_records WHERE id = 'n-rec'`
    );
    assert.deepEqual(rec.rows[0], { status: 'late', note: null });
    await pg.close();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('attendance matrix: bulk cells, batch sessions, authorization and atomic rejection', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'att-cells-test-ai-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, enrollmentsRepo] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/enrollmentsRepo.ts'),
  ]);
  await runMigrations();
  const db = getDb();

  const owner = await createTestUserWithSession({
    id: 'ac-lec',
    role: 'dosen',
    name: 'Dr. Pemilik Absensi',
    email: 'ac-lec@example.test',
    password: 'LecturerPassword123!',
  });
  const otherLec = await createTestUserWithSession({
    id: 'ac-lec-2',
    role: 'dosen',
    name: 'Dr. Lainnya Absensi',
    email: 'ac-lec2@example.test',
    password: 'LecturerPassword123!',
  });
  const studentA = await createTestUserWithSession({
    id: 'ac-stu-a',
    role: 'mahasiswa',
    name: 'Mahasiswa Alpha',
    email: 'ac-stu-a@example.test',
    nim: '24030101',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });
  const studentB = await createTestUserWithSession({
    id: 'ac-stu-b',
    role: 'mahasiswa',
    name: 'Mahasiswa Beta',
    email: 'ac-stu-b@example.test',
    nim: '24030102',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });
  // Enrolled in the course but in no section: it can appear in whole-course sessions only.
  await createTestUserWithSession({
    id: 'ac-stu-c',
    role: 'mahasiswa',
    name: 'Mahasiswa Gamma',
    email: 'ac-stu-c@example.test',
    nim: '24030103',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });
  // Not enrolled in this course at all.
  await createTestUserWithSession({
    id: 'ac-stu-x',
    role: 'mahasiswa',
    name: 'Mahasiswa Omega',
    email: 'ac-stu-x@example.test',
    nim: '24030199',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });

  await db.insert(schema.courses).values({
    id: 'ac-course',
    lecturerId: owner.id,
    code: 'AC-1',
    title: 'Attendance Matrix Course',
    instructor: 'Dr. Pemilik Absensi',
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
  await db.insert(schema.courseSections).values([
    { id: 'ac-sec-a', courseId: 'ac-course', name: 'A', sortOrder: 0 },
    { id: 'ac-sec-b', courseId: 'ac-course', name: 'B', sortOrder: 1 },
  ]);
  await db.insert(schema.enrollments).values([
    { id: 'ac-enr-a', courseId: 'ac-course', studentId: studentA.id, sectionId: 'ac-sec-a' },
    { id: 'ac-enr-b', courseId: 'ac-course', studentId: studentB.id, sectionId: 'ac-sec-b' },
    { id: 'ac-enr-c', courseId: 'ac-course', studentId: 'ac-stu-c', sectionId: null },
  ]);

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const call = (method: string, pathname: string, token: string, body?: unknown) =>
    fetch(`${base}${pathname}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  type Sess = { id: string; title: string; date: string; sectionId: string | null; records: Record<string, string>; notes?: Record<string, string> };
  const sessionRow = async (id: string) => {
    const rows = await enrollmentsRepo.listAttendanceForCourses(['ac-course']);
    return rows.find((s) => s.id === id) as Sess | undefined;
  };

  try {
    // --- Batch create: prefill present vs none, and duplicate skipping ---
    const batchRes = await call('POST', '/api/courses/ac-course/attendance/batch', owner.token, {
      sectionId: 'ac-sec-a',
      prefill: 'present',
      sessions: [
        { title: 'Pertemuan 1', date: '2026-09-03' },
        { title: 'Pertemuan 2', date: '2026-09-10' },
      ],
    });
    assert.equal(batchRes.status, 201);
    const batch = (await batchRes.json()) as { sessions: Sess[]; skipped: { title: string; date: string }[] };
    assert.equal(batch.sessions.length, 2);
    assert.deepEqual(batch.skipped, []);
    assert.ok(batch.sessions.every((s) => s.sectionId === 'ac-sec-a'));
    // Section A has one student, so prefill present marks only that student.
    assert.deepEqual(batch.sessions[0].records, { 'ac-stu-a': 'present' });
    const [p1, p2] = batch.sessions;

    const noneRes = await call('POST', '/api/courses/ac-course/attendance/batch', owner.token, {
      sectionId: 'ac-sec-a',
      prefill: 'none',
      sessions: [{ title: 'Pertemuan 3', date: '2026-09-17' }],
    });
    assert.equal(noneRes.status, 201);
    const none = (await noneRes.json()) as { sessions: Sess[] };
    assert.deepEqual(none.sessions[0].records, {});
    const p3 = none.sessions[0];
    const p3Stored = await db.select().from(schema.attendanceRecords).where(eq(schema.attendanceRecords.sessionId, p3.id));
    assert.equal(p3Stored.length, 0, 'prefill none stores zero records');

    // Same date in the same class is skipped; the whole-course session on that date is a different session.
    const dupRes = await call('POST', '/api/courses/ac-course/attendance/batch', owner.token, {
      sectionId: 'ac-sec-a',
      sessions: [
        { title: 'Dobel', date: '2026-09-03' },
        { title: 'Pertemuan 4', date: '2026-09-24' },
      ],
    });
    assert.equal(dupRes.status, 201);
    const dup = (await dupRes.json()) as { sessions: Sess[]; skipped: { title: string; date: string }[] };
    assert.deepEqual(dup.sessions.map((s) => s.date), ['2026-09-24']);
    assert.deepEqual(dup.skipped, [{ title: 'Dobel', date: '2026-09-03' }]);

    const wholeRes = await call('POST', '/api/courses/ac-course/attendance/batch', owner.token, {
      sessions: [{ title: 'Umum', date: '2026-09-03' }],
    });
    assert.equal(wholeRes.status, 201);
    const whole = (await wholeRes.json()) as { sessions: Sess[]; skipped: unknown[] };
    assert.equal(whole.sessions.length, 1);
    assert.equal(whole.sessions[0].sectionId, null);
    // Whole-course prefill present marks every active enrolled student (A, B and C).
    assert.deepEqual(Object.keys(whole.sessions[0].records).sort(), ['ac-stu-a', 'ac-stu-b', 'ac-stu-c']);

    // Batch validation: bad prefill, bad size, bad title, bad date, bad section.
    const badBatches: unknown[] = [
      { sectionId: 'ac-sec-a', prefill: 'maybe', sessions: [{ title: 'x', date: '2026-09-03' }] },
      { sessions: [] },
      { sessions: Array.from({ length: 41 }, (_, i) => ({ title: `P${i}`, date: `2026-10-${String((i % 28) + 1).padStart(2, '0')}` })) },
      { sessions: [{ title: '   ', date: '2026-09-03' }] },
      { sessions: [{ title: 'x'.repeat(161), date: '2026-09-03' }] },
      { sessions: [{ title: 'Valid', date: '2026-02-30' }] },
      { sessions: [{ title: 'Valid', date: '03-09-2026' }] },
      { sectionId: 'ac-sec-missing', sessions: [{ title: 'Valid', date: '2026-09-03' }] },
    ];
    for (const body of badBatches) {
      const res = await call('POST', '/api/courses/ac-course/attendance/batch', owner.token, body);
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body).slice(0, 80)}`);
    }

    // Single create keeps working; prefill is validated there too.
    const singleBad = await call('POST', '/api/courses/ac-course/attendance', owner.token, {
      title: 'Single',
      date: '2026-09-29',
      prefill: 'yes',
    });
    assert.equal(singleBad.status, 400);
    const singleNone = await call('POST', '/api/courses/ac-course/attendance', owner.token, {
      title: 'Single none',
      date: '2026-09-30',
      sectionId: 'ac-sec-a',
      prefill: 'none',
    });
    assert.equal(singleNone.status, 201);
    assert.deepEqual(((await singleNone.json()) as { session: Sess }).session.records, {});

    // --- Bulk cells ---
    // Set a status and a note on one cell.
    const setRes = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [{ sessionId: p1.id, studentId: 'ac-stu-a', status: 'excused', note: '  sakit  ' }],
    });
    assert.equal(setRes.status, 200);
    const setBody = (await setRes.json()) as { sessions: Sess[] };
    assert.equal(setBody.sessions.length, 1);
    assert.equal(setBody.sessions[0].id, p1.id);
    assert.equal(setBody.sessions[0].records['ac-stu-a'], 'excused');
    assert.deepEqual(setBody.sessions[0].notes, { 'ac-stu-a': 'sakit' });

    // Note-only rule: undefined keeps the note, '' clears it.
    const keepRes = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [{ sessionId: p1.id, studentId: 'ac-stu-a', status: 'late' }],
    });
    assert.equal(keepRes.status, 200);
    assert.equal((await sessionRow(p1.id))?.notes?.['ac-stu-a'], 'sakit');
    assert.equal((await sessionRow(p1.id))?.records['ac-stu-a'], 'late');

    const clearNoteRes = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [{ sessionId: p1.id, studentId: 'ac-stu-a', status: 'late', note: '' }],
    });
    assert.equal(clearNoteRes.status, 200);
    assert.equal((await sessionRow(p1.id))?.notes, undefined, 'empty note clears the note');

    // Several sessions in one request, including clearing a cell.
    const multiRes = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [
        { sessionId: p2.id, studentId: 'ac-stu-a', status: 'absent', note: 'tanpa kabar' },
        { sessionId: p1.id, studentId: 'ac-stu-a', status: null },
      ],
    });
    assert.equal(multiRes.status, 200);
    const multi = (await multiRes.json()) as { sessions: Sess[] };
    assert.deepEqual(multi.sessions.map((s) => s.id).sort(), [p1.id, p2.id].sort());
    const p1After = multi.sessions.find((s) => s.id === p1.id)!;
    assert.deepEqual(p1After.records, {});
    assert.equal(p1After.notes, undefined);
    const p2After = multi.sessions.find((s) => s.id === p2.id)!;
    assert.deepEqual(p2After.records, { 'ac-stu-a': 'absent' });
    assert.deepEqual(p2After.notes, { 'ac-stu-a': 'tanpa kabar' });

    // Atomic rejection: a student from section B in a section A session rejects the whole request.
    const beforeAtomic = await sessionRow(p2.id);
    const atomicRes = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [
        { sessionId: p2.id, studentId: 'ac-stu-a', status: 'present' },
        { sessionId: p2.id, studentId: 'ac-stu-b', status: 'present' },
      ],
    });
    assert.equal(atomicRes.status, 400);
    const atomicError = (await atomicRes.json()) as { error: string };
    assert.match(atomicError.error, /ac-stu-b/);
    assert.deepEqual(await sessionRow(p2.id), beforeAtomic, 'nothing changed after the rejected request');

    // A student who is not enrolled at all is rejected too, including on a whole-course session.
    const notEnrolledRes = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [{ sessionId: whole.sessions[0].id, studentId: 'ac-stu-x', status: 'present' }],
    });
    assert.equal(notEnrolledRes.status, 400);

    // A session id from outside the class is rejected.
    const unknownSessionRes = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [{ sessionId: 'att-does-not-exist', studentId: 'ac-stu-a', status: 'present' }],
    });
    assert.equal(unknownSessionRes.status, 400);

    // Body validation: size, shape, status, note length.
    const tooMany = Array.from({ length: 501 }, () => ({ sessionId: p2.id, studentId: 'ac-stu-a', status: 'present' }));
    const badBodies: unknown[] = [
      {},
      { changes: [] },
      { changes: tooMany },
      { changes: ['present'] },
      { changes: [{ sessionId: p2.id, studentId: 'ac-stu-a', status: 'hadir' }] },
      { changes: [{ sessionId: '', studentId: 'ac-stu-a', status: 'present' }] },
      { changes: [{ sessionId: p2.id, studentId: 'ac-stu-a', status: 'present', note: 42 }] },
      { changes: [{ sessionId: p2.id, studentId: 'ac-stu-a', status: 'present', note: 'x'.repeat(201) }] },
    ];
    for (const body of badBodies) {
      const res = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, body);
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body).slice(0, 80)}`);
    }
    // A note of exactly 200 characters after trimming is accepted.
    const maxNote = await call('PATCH', '/api/courses/ac-course/attendance/cells', owner.token, {
      changes: [{ sessionId: p2.id, studentId: 'ac-stu-a', status: 'absent', note: `  ${'n'.repeat(200)}  ` }],
    });
    assert.equal(maxNote.status, 200);

    // --- Authorization: other lecturer and students get 403 on both routes ---
    for (const token of [otherLec.token, studentA.token]) {
      const cells = await call('PATCH', '/api/courses/ac-course/attendance/cells', token, {
        changes: [{ sessionId: p2.id, studentId: 'ac-stu-a', status: 'present' }],
      });
      assert.equal(cells.status, 403);
      const batchForbidden = await call('POST', '/api/courses/ac-course/attendance/batch', token, {
        sessions: [{ title: 'Nope', date: '2026-11-01' }],
      });
      assert.equal(batchForbidden.status, 403);
    }
    const stillAbsent = await sessionRow(p2.id);
    assert.equal(stillAbsent?.records['ac-stu-a'], 'absent');
    assert.equal((await sessionRow(p2.id))?.notes?.['ac-stu-a'], 'n'.repeat(200));
  } finally {
    server.close();
  }

  // Audit: one row per successful bulk save, not one per cell.
  const audits = await db
    .select()
    .from(schema.auditLogs)
    .where(and(eq(schema.auditLogs.courseId, 'ac-course'), eq(schema.auditLogs.action, 'Updated Attendance')));
  // Successful PATCHes: set, keep, clear note, multi, max-note = 5.
  assert.equal(audits.length, 5);
  assert.ok(audits.every((a) => a.actorId === owner.id && a.category === 'grades'));
  assert.ok(audits.some((a) => a.details === '2 cells changed in 2 sessions'), JSON.stringify(audits.map((a) => a.details)));

  await closeDatabase();
});
