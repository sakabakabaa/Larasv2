import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import {
  SECTION_NAME_MAX,
  SECTIONS_PER_COURSE_MAX,
  normalizeSectionName,
} from '../../src/shared/courseSections.ts';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

type Json = Record<string, any>;

let server: import('node:http').Server;
let base = '';
let db: ReturnType<typeof import('../db/client.ts').getDb>;
let schema: typeof import('../db/schema.ts');
let closeDatabase: () => Promise<void>;
const tokens: Record<string, string> = {};

const NOW = new Date();

function req(who: string | null, method: string, urlPath: string, body?: unknown) {
  return fetch(`${base}${urlPath}`, {
    method,
    headers: {
      'X-Requested-With': 'LarasApp',
      ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function json(res: Response): Promise<Json> {
  return (await res.json()) as Json;
}

async function enrollmentOf(courseId: string, studentId: string) {
  const [row] = await db
    .select()
    .from(schema.enrollments)
    .where(and(eq(schema.enrollments.courseId, courseId), eq(schema.enrollments.studentId, studentId)));
  return row;
}

function courseValues(id: string, lecturerId: string) {
  return {
    id,
    lecturerId,
    code: id.toUpperCase(),
    title: `Course ${id}`,
    instructor: 'Lecturer',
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
  };
}

before(async () => {
  const [{ app }, client, schemaMod, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);
  schema = schemaMod;
  closeDatabase = client.closeDatabase;
  await client.runMigrations();
  db = client.getDb();

  await db.insert(schema.users).values([
    { id: 'cs-lec', role: 'dosen', name: 'Dr Owner', email: 'cs-lec@example.test', initials: 'DO' },
    { id: 'cs-lec2', role: 'dosen', name: 'Dr Other', email: 'cs-lec2@example.test', initials: 'DX' },
    { id: 'cs-admin', role: 'admin', name: 'Admin', email: 'cs-admin@example.test', initials: 'AD' },
    ...[1, 2, 3, 4, 5].map((n) => ({
      id: `cs-stu-${n}`,
      role: 'mahasiswa' as const,
      name: `Siswa ${n}`,
      email: `cs-s${n}@example.test`,
      nim: `CS000${n}`,
      initials: `S${n}`,
    })),
    { id: 'cs-stu-free', role: 'mahasiswa', name: 'Siswa Free', email: 'cs-free@example.test', nim: 'CSFREE', initials: 'SF' },
  ]);

  await db.insert(schema.courses).values([
    courseValues('cs-c1', 'cs-lec'),
    courseValues('cs-c2', 'cs-lec2'),
    courseValues('cs-cap', 'cs-lec'),
  ]);

  // stu 1-4 in c1; stu 5 only in c2
  await db.insert(schema.enrollments).values([
    ...[1, 2, 3, 4].map((n) => ({ id: `cs-enr-${n}`, courseId: 'cs-c1', studentId: `cs-stu-${n}` })),
    { id: 'cs-enr-5', courseId: 'cs-c2', studentId: 'cs-stu-5' },
  ]);

  for (const id of ['cs-lec', 'cs-lec2', 'cs-admin', 'cs-stu-1', 'cs-stu-2', 'cs-stu-3', 'cs-stu-4', 'cs-stu-5', 'cs-stu-free']) {
    tokens[id] = (await createSession(id)).token;
  }

  server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  await closeDatabase();
});

test('normalizeSectionName enforces the name rules', () => {
  assert.equal(SECTION_NAME_MAX, 24);
  assert.equal(SECTIONS_PER_COURSE_MAX, 12);
  assert.equal(normalizeSectionName('A'), 'A');
  assert.equal(normalizeSectionName('  Kelas   Pagi  '), 'Kelas Pagi');
  assert.equal(normalizeSectionName('a_b-1'), 'a_b-1');
  assert.equal(normalizeSectionName('Éclair 2'), 'Éclair 2');
  assert.equal(normalizeSectionName(''), null);
  assert.equal(normalizeSectionName('   '), null);
  assert.equal(normalizeSectionName('x'.repeat(24)), 'x'.repeat(24));
  assert.equal(normalizeSectionName('x'.repeat(25)), null);
  assert.equal(normalizeSectionName('A/B'), null);
  assert.equal(normalizeSectionName('<b>'), null);
  assert.equal(normalizeSectionName('A.B'), null);
  assert.equal(normalizeSectionName('A\tB'), 'A B');
  assert.equal(normalizeSectionName(42), null);
  assert.equal(normalizeSectionName(null), null);
  assert.equal(normalizeSectionName(undefined), null);
  assert.equal(normalizeSectionName({ name: 'A' }), null);
});

test('sections routes reject unauthenticated callers, students and other lecturers; allow owner and admin', async () => {
  const sectionsUrl = '/api/courses/cs-c1/sections';
  assert.equal((await req(null, 'GET', sectionsUrl)).status, 401);
  assert.equal((await req(null, 'POST', sectionsUrl, { name: 'Z' })).status, 401);

  for (const who of ['cs-stu-1', 'cs-lec2']) {
    const get = await req(who, 'GET', sectionsUrl);
    assert.equal(get.status, 403, `${who} GET`);
    assert.ok((await json(get)).error);
    assert.equal((await req(who, 'POST', sectionsUrl, { name: 'Z' })).status, 403, `${who} POST`);
    assert.equal((await req(who, 'PATCH', `${sectionsUrl}/whatever`, { name: 'Z' })).status, 403, `${who} PATCH`);
    assert.equal((await req(who, 'DELETE', `${sectionsUrl}/whatever`)).status, 403, `${who} DELETE`);
    assert.equal(
      (await req(who, 'PUT', '/api/courses/cs-c1/students/section', { studentIds: ['cs-stu-1'], sectionId: null })).status,
      403
    );
    assert.equal((await req(who, 'POST', '/api/courses/cs-c1/students', { nim: 'CS0001' })).status, 403);
    assert.equal((await req(who, 'DELETE', '/api/courses/cs-c1/students/cs-stu-1')).status, 403);
  }
  const rows = await db.select().from(schema.courseSections);
  assert.equal(rows.length, 0, 'rejected callers must not create sections');

  const owner = await req('cs-lec', 'GET', sectionsUrl);
  assert.equal(owner.status, 200);
  assert.deepEqual(await json(owner), { sections: [], unassignedCount: 4 });

  const admin = await req('cs-admin', 'GET', sectionsUrl);
  assert.equal(admin.status, 200);

  assert.equal((await req('cs-lec', 'GET', '/api/courses/nope/sections')).status, 404);
});

test('create, duplicate (case-insensitive), validation, rename and delete', async () => {
  const url = '/api/courses/cs-c2/sections';
  const created = await req('cs-lec2', 'POST', url, { name: '  Kelas   A ' });
  assert.equal(created.status, 201);
  const body = await json(created);
  assert.equal(body.section.name, 'Kelas A');
  assert.equal(body.section.studentCount, 0);
  assert.equal(body.unassignedCount, 1);
  const secId = body.section.id as string;

  for (const dup of ['kelas a', 'KELAS A', 'Kelas  A']) {
    const res = await req('cs-lec2', 'POST', url, { name: dup });
    assert.equal(res.status, 409, dup);
    assert.equal((await json(res)).code, 'duplicate_name');
  }
  // Same name in another course is fine.
  assert.equal((await req('cs-lec', 'POST', '/api/courses/cs-c1/sections', { name: 'Kelas A' })).status, 201);

  for (const bad of ['', '   ', 'x'.repeat(25), 'A/B', '<script>', 'A.B', 123, null, undefined]) {
    const res = await req('cs-lec2', 'POST', url, { name: bad });
    assert.equal(res.status, 400, String(bad));
    assert.equal((await json(res)).code, 'invalid_name');
  }
  assert.equal((await req('cs-lec2', 'POST', url, { nope: 1 })).status, 400);

  // Rename keeps the id; duplicate rename is rejected.
  const second = await json(await req('cs-lec2', 'POST', url, { name: 'B' }));
  const renamed = await req('cs-lec2', 'PATCH', `${url}/${secId}`, { name: 'Pagi' });
  assert.equal(renamed.status, 200);
  assert.equal((await json(renamed)).section.id, secId);
  assert.equal((await req('cs-lec2', 'PATCH', `${url}/${secId}`, { name: 'b' })).status, 409);
  assert.equal((await req('cs-lec2', 'PATCH', `${url}/${secId}`, { name: 'bad/name' })).status, 400);
  assert.equal((await req('cs-lec2', 'PATCH', `${url}/${secId}`, { name: 'PAGI' })).status, 200, 'renaming to own name (case change) is allowed');
  assert.equal((await req('cs-lec2', 'PATCH', `${url}/does-not-exist`, { name: 'Q' })).status, 404);
  // A section of another course cannot be addressed through this course.
  assert.equal((await req('cs-lec2', 'PATCH', `/api/courses/cs-c2/sections/${(await db.select().from(schema.courseSections).where(eq(schema.courseSections.courseId, 'cs-c1')))[0].id}`, { name: 'Q' })).status, 404);

  // Delete an empty section works; non-empty returns 409 (covered below); unknown id 404.
  const del = await req('cs-lec2', 'DELETE', `${url}/${second.section.id}`);
  assert.equal(del.status, 200);
  assert.equal((await req('cs-lec2', 'DELETE', `${url}/${second.section.id}`)).status, 404);
});

test('a course allows at most 12 sections', async () => {
  const url = '/api/courses/cs-cap/sections';
  for (let i = 1; i <= SECTIONS_PER_COURSE_MAX; i++) {
    const res = await req('cs-lec', 'POST', url, { name: `Class ${i}` });
    assert.equal(res.status, 201, `section ${i}`);
  }
  const over = await req('cs-lec', 'POST', url, { name: 'One too many' });
  assert.equal(over.status, 409);
  assert.equal((await json(over)).code, 'section_limit');
  const listing = await json(await req('cs-lec', 'GET', url));
  assert.equal(listing.sections.length, 12);
});

test('bulk assign: enrolled students only, counts, unassign, delete rules', async () => {
  const sec = (await json(await req('cs-lec', 'GET', '/api/courses/cs-c1/sections'))).sections[0];
  const urlStudents = '/api/courses/cs-c1/students/section';

  // stu-5 is not enrolled in c1: whole request rejected, nothing changes.
  const bad = await req('cs-lec', 'PUT', urlStudents, { studentIds: ['cs-stu-1', 'cs-stu-5'], sectionId: sec.id });
  assert.equal(bad.status, 400);
  const badBody = await json(bad);
  assert.equal(badBody.code, 'not_enrolled');
  assert.deepEqual(badBody.invalidStudentIds, ['cs-stu-5']);
  assert.equal((await enrollmentOf('cs-c1', 'cs-stu-1')).sectionId, null);

  // Validation.
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: [], sectionId: sec.id })).status, 400);
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: 'cs-stu-1', sectionId: sec.id })).status, 400);
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: [1], sectionId: sec.id })).status, 400);
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: ['cs-stu-1'] })).status, 400, 'sectionId is required (null = Unassigned)');
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: Array.from({ length: 201 }, (_, i) => `x${i}`), sectionId: null })).status, 400);
  // A section from another course is not found.
  const otherSec = (await db.select().from(schema.courseSections).where(eq(schema.courseSections.courseId, 'cs-c2')))[0];
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: ['cs-stu-1'], sectionId: otherSec.id })).status, 404);

  const ok = await req('cs-lec', 'PUT', urlStudents, { studentIds: ['cs-stu-1', 'cs-stu-2'], sectionId: sec.id });
  assert.equal(ok.status, 200);
  const okBody = await json(ok);
  assert.equal(okBody.updated, 2);
  assert.equal(okBody.sections.find((s: Json) => s.id === sec.id).studentCount, 2);
  assert.equal(okBody.unassignedCount, 2);

  // Non-empty delete is blocked.
  const blocked = await req('cs-lec', 'DELETE', `/api/courses/cs-c1/sections/${sec.id}`);
  assert.equal(blocked.status, 409);
  assert.equal((await json(blocked)).code, 'section_not_empty');

  // Move one out (Unassigned), then the other; now deletable.
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: ['cs-stu-1', 'cs-stu-2'], sectionId: null })).status, 200);
  assert.equal((await enrollmentOf('cs-c1', 'cs-stu-1')).sectionId, null);

  // Put them back for the following tests (stu1, stu2 in "Kelas A"; stu3 in a second section "B").
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: ['cs-stu-1', 'cs-stu-2'], sectionId: sec.id })).status, 200);
  const b = await json(await req('cs-lec', 'POST', '/api/courses/cs-c1/sections', { name: 'B' }));
  assert.equal((await req('cs-lec', 'PUT', urlStudents, { studentIds: ['cs-stu-3'], sectionId: b.section.id })).status, 200);

  // An empty section can be removed.
  const tmp = await json(await req('cs-lec', 'POST', '/api/courses/cs-c1/sections', { name: 'Temp' }));
  assert.equal((await req('cs-lec', 'DELETE', `/api/courses/cs-c1/sections/${tmp.section.id}`)).status, 200);
});

test('lecturer payloads carry sectionId/sectionName; student payloads never do', async () => {
  const listing = await json(await req('cs-lec', 'GET', '/api/courses/cs-c1/students'));
  const byId = Object.fromEntries(listing.students.map((s: Json) => [s.id, s]));
  assert.equal(byId['cs-stu-1'].sectionName, 'Kelas A');
  assert.ok(byId['cs-stu-1'].sectionId);
  assert.equal(byId['cs-stu-3'].sectionName, 'B');
  assert.equal(byId['cs-stu-4'].sectionId, null);
  assert.equal(byId['cs-stu-4'].sectionName, null);

  const gb = await json(await req('cs-lec', 'GET', '/api/courses/cs-c1/gradebook'));
  const rowById = Object.fromEntries(gb.ledger.rows.map((r: Json) => [r.student.id, r.student]));
  assert.equal(rowById['cs-stu-1'].sectionName, 'Kelas A');
  assert.equal(rowById['cs-stu-3'].sectionName, 'B');
  assert.equal(rowById['cs-stu-4'].sectionId, null);

  const ws = await json(await req('cs-lec', 'GET', '/api/workspace'));
  assert.ok(ws.courseSections['cs-c1'].some((s: Json) => s.name === 'Kelas A'));
  assert.equal(ws.studentSections['cs-c1']['cs-stu-3'].sectionName, 'B');

  // A student never sees the class list or a classmate's class. Their own class (and only that) is
  // carried in their workspace so the course page can show it; the gradebook carries no class data.
  for (const who of ['cs-stu-1', 'cs-stu-3', 'cs-stu-4']) {
    const gbRes = await req(who, 'GET', '/api/courses/cs-c1/gradebook');
    assert.equal(gbRes.status, 200, `${who} gradebook`);
    const gbText = await gbRes.text();
    assert.ok(!/sectionId|sectionName|Kelas A|"B"|courseSections|studentSections/.test(gbText), `${who} gradebook leaked class data`);

    const wsRes = await req(who, 'GET', '/api/workspace');
    assert.equal(wsRes.status, 200, `${who} workspace`);
    const wsBody = (await wsRes.json()) as { courseSections?: unknown; studentSections?: Record<string, Record<string, Json>> };
    assert.equal(wsBody.courseSections, undefined, `${who} must not receive the course class list`);
    for (const byStudent of Object.values(wsBody.studentSections ?? {})) {
      assert.deepEqual(Object.keys(byStudent).filter((id) => id !== who), [], `${who} received a classmate's class`);
    }
    assert.equal((await req(who, 'GET', '/api/courses/cs-c1/students')).status, 403);
    assert.equal((await req(who, 'GET', '/api/courses/cs-c1/sections')).status, 403);
  }
});

test('section-scoped attendance only records that section; whole-course keeps today\'s behavior', async () => {
  const secA = (await db.select().from(schema.courseSections).where(eq(schema.courseSections.name, 'Kelas A')))[0];
  const scoped = await req('cs-lec', 'POST', '/api/courses/cs-c1/attendance', {
    title: 'Class A meeting',
    date: '2030-03-01',
    sectionId: secA.id,
  });
  assert.equal(scoped.status, 201);
  const session = (await json(scoped)).session;
  assert.equal(session.sectionId, secA.id);
  assert.deepEqual(Object.keys(session.records).sort(), ['cs-stu-1', 'cs-stu-2']);

  const whole = await req('cs-lec', 'POST', '/api/courses/cs-c1/attendance', { title: 'All', date: '2030-03-02' });
  assert.equal(whole.status, 201);
  const wholeSession = (await json(whole)).session;
  assert.equal(wholeSession.sectionId, null);
  assert.deepEqual(Object.keys(wholeSession.records).sort(), ['cs-stu-1', 'cs-stu-2', 'cs-stu-3', 'cs-stu-4']);

  // Section from another course, or garbage, is rejected.
  const foreign = (await db.select().from(schema.courseSections).where(eq(schema.courseSections.courseId, 'cs-c2')))[0];
  assert.equal(
    (await req('cs-lec', 'POST', '/api/courses/cs-c1/attendance', { title: 'x', date: '2030-03-03', sectionId: foreign.id })).status,
    400
  );
  assert.equal(
    (await req('cs-lec', 'POST', '/api/courses/cs-c1/attendance', { title: 'x', date: '2030-03-03', sectionId: 'nope' })).status,
    400
  );
  assert.equal(
    (await req('cs-lec', 'POST', '/api/courses/cs-c1/attendance', { title: 'x', date: '2030-03-03', sectionId: 7 })).status,
    400
  );

  // Lecturer payload exposes sectionId; student payload hides it and hides other classes' sessions.
  const lecWs = await json(await req('cs-lec', 'GET', '/api/workspace'));
  const lecAtt = lecWs.attendance.find((a: Json) => a.id === session.id);
  assert.equal(lecAtt.sectionId, secA.id);
  const stu3Ws = await json(await req('cs-stu-3', 'GET', '/api/workspace'));
  assert.ok(!stu3Ws.attendance.some((a: Json) => a.id === session.id), 'class B student does not see class A session');
  assert.ok(stu3Ws.attendance.some((a: Json) => a.id === wholeSession.id));
  const stu1Ws = await json(await req('cs-stu-1', 'GET', '/api/workspace'));
  const stu1Att = stu1Ws.attendance.find((a: Json) => a.id === session.id);
  assert.ok(stu1Att);
  assert.ok(!('sectionId' in stu1Att));

  // Dropping a student from the section later does not delete the section while a session is tied to it.
  assert.equal(
    (await req('cs-lec', 'PUT', '/api/courses/cs-c1/students/section', { studentIds: ['cs-stu-1', 'cs-stu-2'], sectionId: null })).status,
    200
  );
  const inUse = await req('cs-lec', 'DELETE', `/api/courses/cs-c1/sections/${secA.id}`);
  assert.equal(inUse.status, 409);
  assert.equal((await json(inUse)).code, 'section_in_use');
  assert.equal(
    (await req('cs-lec', 'PUT', '/api/courses/cs-c1/students/section', { studentIds: ['cs-stu-1', 'cs-stu-2'], sectionId: secA.id })).status,
    200
  );
});

test('section-scoped live class: only that section may check in; whole-course live class stays open to all', async () => {
  const secA = (await db.select().from(schema.courseSections).where(eq(schema.courseSections.name, 'Kelas A')))[0];
  const today = new Date().toISOString().slice(0, 10);
  // The sessions are moved to yesterday below so their 10:00 AM start is past at any time of day.
  const liveDay = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const mk = async (sectionId?: string) => {
    const res = await req('cs-lec', 'POST', '/api/courses/cs-c1/live-sessions', {
      title: sectionId ? 'Live A' : 'Live all',
      scheduledDate: today,
      startTime: '10:00 AM',
      ...(sectionId ? { sectionId } : {}),
    });
    assert.equal(res.status, 201);
    const session = (await json(res)).session;
    await db
      .update(schema.liveSessions)
      .set({
        status: 'live',
        scheduledDate: liveDay,
        joinUntil: new Date(Date.now() + 3_600_000),
        endsAt: new Date(Date.now() + 7_200_000),
      })
      .where(eq(schema.liveSessions.id, session.id));
    return session;
  };

  const foreign = (await db.select().from(schema.courseSections).where(eq(schema.courseSections.courseId, 'cs-c2')))[0];
  assert.equal(
    (await req('cs-lec', 'POST', '/api/courses/cs-c1/live-sessions', { scheduledDate: today, sectionId: foreign.id })).status,
    400
  );

  const liveA = await mk(secA.id);
  assert.equal(liveA.sectionId, secA.id);
  const liveAll = await mk();
  assert.equal(liveAll.sectionId, null);

  // stu-1 is in class A, stu-3 in B, stu-4 unassigned.
  const ok = await req('cs-stu-1', 'POST', `/api/live-sessions/${liveA.id}/check-in`);
  assert.equal(ok.status, 200);
  for (const who of ['cs-stu-3', 'cs-stu-4']) {
    const res = await req(who, 'POST', `/api/live-sessions/${liveA.id}/check-in`);
    assert.equal(res.status, 403, who);
    const body = await json(res);
    assert.equal(body.code, 'wrong_section');
    assert.ok(body.error);
    assert.ok(!/Kelas A/.test(JSON.stringify(body)), 'error must not reveal the other class name');
    assert.equal((await req(who, 'GET', `/api/live-sessions/${liveA.id}`)).status, 403);
  }

  // Attendance for the class-A live session lands in a class-A attendance session only.
  const attRows = await db.select().from(schema.attendanceSessions).where(eq(schema.attendanceSessions.date, liveDay));
  const scopedAtt = attRows.filter((r) => r.sectionId === secA.id);
  assert.equal(scopedAtt.length, 1);
  const recs = await db.select().from(schema.attendanceRecords).where(eq(schema.attendanceRecords.sessionId, scopedAtt[0].id));
  assert.deepEqual(recs.map((r) => r.studentId), ['cs-stu-1']);

  // Whole-course live class: every enrolled student may check in; its attendance is whole-course.
  for (const who of ['cs-stu-3', 'cs-stu-4']) {
    assert.equal((await req(who, 'POST', `/api/live-sessions/${liveAll.id}/check-in`)).status, 200, who);
  }
  const wholeAtt = (await db.select().from(schema.attendanceSessions).where(eq(schema.attendanceSessions.date, liveDay))).filter(
    (r) => r.sectionId === null
  );
  assert.equal(wholeAtt.length, 1);

  // Students never see sectionId on live payloads; class-B student does not even see the class-A live class.
  const stu1Ws = await json(await req('cs-stu-1', 'GET', '/api/workspace'));
  const stu1Live = stu1Ws.liveSessions.find((s: Json) => s.id === liveA.id);
  assert.ok(stu1Live);
  assert.ok(!('sectionId' in stu1Live));
  const stu3Ws = await json(await req('cs-stu-3', 'GET', '/api/workspace'));
  assert.ok(!stu3Ws.liveSessions.some((s: Json) => s.id === liveA.id));
  assert.ok(stu3Ws.liveSessions.some((s: Json) => s.id === liveAll.id));
  const lecWs = await json(await req('cs-lec', 'GET', '/api/workspace'));
  assert.equal(lecWs.liveSessions.find((s: Json) => s.id === liveA.id).sectionId, secA.id);

  // Lecturer manual live attendance is limited to that class's students.
  const manual = await req('cs-lec', 'POST', `/api/live-sessions/${liveA.id}/attendance`, { studentId: 'cs-stu-3', status: 'present' });
  assert.equal(manual.status, 400);
  assert.equal((await req('cs-lec', 'POST', `/api/live-sessions/${liveA.id}/attendance`, { studentId: 'cs-stu-2', status: 'late' })).status, 200);
});

test('add by NIM, drop and re-add a student', async () => {
  const url = '/api/courses/cs-c1/students';
  const secB = (await db.select().from(schema.courseSections).where(eq(schema.courseSections.name, 'B')))[0];

  // Unknown NIM: clear 404, never creates an account.
  const missing = await req('cs-lec', 'POST', url, { nim: 'NOPE9999' });
  assert.equal(missing.status, 404);
  assert.equal((await json(missing)).code, 'no_account');
  assert.equal((await db.select().from(schema.users).where(eq(schema.users.nim, 'NOPE9999'))).length, 0);

  assert.equal((await req('cs-lec', 'POST', url, { nim: '' })).status, 400);
  assert.equal((await req('cs-lec', 'POST', url, { nim: 'a b' })).status, 400);
  assert.equal((await req('cs-lec', 'POST', url, {})).status, 400);
  assert.equal((await req('cs-lec', 'POST', url, { nim: 'CSFREE', sectionId: 'nope' })).status, 400);

  // Add an existing account that is not enrolled, directly into class B.
  const added = await req('cs-lec', 'POST', url, { nim: 'csfree', sectionId: secB.id });
  assert.equal(added.status, 201);
  const addedBody = await json(added);
  assert.equal(addedBody.status, 'enrolled');
  assert.equal(addedBody.student.id, 'cs-stu-free');
  assert.equal(addedBody.student.sectionName, 'B');
  assert.ok(!('passwordHash' in addedBody.student));

  // Adding again is idempotent.
  const again = await req('cs-lec', 'POST', url, { nim: 'CSFREE' });
  assert.equal(again.status, 200);
  assert.equal((await json(again)).status, 'already_enrolled');
  assert.equal((await enrollmentOf('cs-c1', 'cs-stu-free')).sectionId, secB.id);

  // Drop: status 'dropped', class cleared, gone from roster; a second drop is a 404.
  const drop = await req('cs-lec', 'DELETE', `${url}/cs-stu-free`);
  assert.equal(drop.status, 200);
  const row = await enrollmentOf('cs-c1', 'cs-stu-free');
  assert.equal(row.status, 'dropped');
  assert.equal(row.sectionId, null);
  const roster = await json(await req('cs-lec', 'GET', url));
  assert.ok(!roster.students.some((s: Json) => s.id === 'cs-stu-free'));
  assert.equal((await req('cs-lec', 'DELETE', `${url}/cs-stu-free`)).status, 404);
  // A dropped student cannot be put in a class.
  assert.equal(
    (await req('cs-lec', 'PUT', `${url}/section`, { studentIds: ['cs-stu-free'], sectionId: secB.id })).status,
    400
  );
  // And lost access to the course.
  assert.equal((await req('cs-stu-free', 'GET', '/api/courses/cs-c1/gradebook')).status, 403);

  // Re-add sets status back to active (same row, no duplicate).
  const readd = await req('cs-lec', 'POST', url, { nim: 'CSFREE' });
  assert.equal(readd.status, 201);
  assert.equal((await json(readd)).status, 'reactivated');
  assert.equal((await enrollmentOf('cs-c1', 'cs-stu-free')).status, 'active');
  const all = await db.select().from(schema.enrollments).where(and(eq(schema.enrollments.courseId, 'cs-c1'), eq(schema.enrollments.studentId, 'cs-stu-free')));
  assert.equal(all.length, 1);

  // Other lecturers cannot add or drop.
  assert.equal((await req('cs-lec2', 'POST', url, { nim: 'CS0005' })).status, 403);
  assert.equal((await req('cs-lec2', 'DELETE', `${url}/cs-stu-free`)).status, 403);
  // Admin can.
  assert.equal((await req('cs-admin', 'DELETE', `${url}/cs-stu-free`)).status, 200);
});

test('bulk roster activation accepts per-row class names', async () => {
  // Fresh course so we control the sections.
  await db.insert(schema.courses).values(courseValues('cs-roster', 'cs-lec'));
  const existing = await json(await req('cs-lec', 'POST', '/api/courses/cs-roster/sections', { name: 'Reg A' }));

  const rows = [
    { nim: 'R1001', name: 'Roster One', section: 'reg a' }, // matches existing (case-insensitive)
    { nim: 'R1002', name: 'Roster Two', section: 'Evening' }, // created
    { nim: 'R1003', name: 'Roster Three', section: 'bad/name' }, // invalid -> per-row failure
    { nim: 'R1004', name: 'Roster Four' }, // no class
    { nim: 'CS0001', name: 'Siswa 1', section: 'EVENING' }, // existing account gets enrolled + classed
  ];
  const res = await req('cs-admin', 'POST', '/api/roster/bulk-activate', { courseId: 'cs-roster', rows });
  assert.equal(res.status, 200);
  const body = await json(res);
  const byNim = Object.fromEntries(body.results.map((r: Json) => [r.nim, r]));
  assert.equal(byNim.R1001.status, 'created');
  assert.equal(byNim.R1001.sectionName, 'Reg A');
  assert.equal(byNim.R1002.status, 'created');
  assert.equal(byNim.R1003.status, 'invalid');
  assert.match(byNim.R1003.reason, /class name/i);
  assert.equal(byNim.R1004.status, 'created');
  assert.equal(byNim.CS0001.status, 'already_active');
  assert.equal(body.summary.invalid, 1);
  // The invalid row did not create an account or enrollment.
  assert.equal((await db.select().from(schema.users).where(eq(schema.users.nim, 'R1003'))).length, 0);

  const list = await json(await req('cs-lec', 'GET', '/api/courses/cs-roster/sections'));
  const names = list.sections.map((s: Json) => s.name).sort();
  assert.deepEqual(names, ['Evening', 'Reg A']);
  assert.equal(list.sections.find((s: Json) => s.name === 'Reg A').id, existing.section.id);
  assert.equal(list.sections.find((s: Json) => s.name === 'Reg A').studentCount, 1);
  assert.equal(list.sections.find((s: Json) => s.name === 'Evening').studentCount, 2);
  assert.equal(list.unassignedCount, 1);

  // Without a single courseId the section column is ignored (no sections created).
  const multi = await req('cs-admin', 'POST', '/api/roster/bulk-activate', {
    courseIds: ['cs-roster', 'cs-c1'],
    rows: [{ nim: 'R2001', name: 'Roster Multi', section: 'Ignored' }],
  });
  assert.equal(multi.status, 200);
  assert.equal((await json(multi)).results[0].status, 'created');
  const after = await json(await req('cs-lec', 'GET', '/api/courses/cs-roster/sections'));
  assert.ok(!after.sections.some((s: Json) => s.name === 'Ignored'));
  const noCourse = await req('cs-admin', 'POST', '/api/roster/bulk-activate', {
    rows: [{ nim: 'R3001', name: 'Roster None', section: 'Ignored2' }],
  });
  assert.equal(noCourse.status, 200);

  // The cap turns into a per-row failure, not a crash.
  await db.insert(schema.courses).values(courseValues('cs-roster-cap', 'cs-lec'));
  for (let i = 1; i <= SECTIONS_PER_COURSE_MAX; i++) {
    await req('cs-lec', 'POST', '/api/courses/cs-roster-cap/sections', { name: `C${i}` });
  }
  const capped = await json(
    await req('cs-admin', 'POST', '/api/roster/bulk-activate', {
      courseId: 'cs-roster-cap',
      rows: [
        { nim: 'R4001', name: 'Cap One', section: 'C1' },
        { nim: 'R4002', name: 'Cap Two', section: 'C13' },
      ],
    })
  );
  assert.equal(capped.results[0].status, 'created');
  assert.equal(capped.results[1].status, 'invalid');
});

test('creating a course no longer enrolls every student in the system', async () => {
  const res = await req('cs-lec', 'POST', '/api/courses', { code: 'NEW-101', title: 'Brand New Course' });
  assert.equal(res.status, 201);
  const course = (await json(res)).course;
  assert.equal(course.enrolledCount ?? 0, 0);
  const rows = await db.select().from(schema.enrollments).where(eq(schema.enrollments.courseId, course.id));
  assert.equal(rows.length, 0);
  // There are students in the system, so the old behavior would have enrolled them.
  const students = await db.select().from(schema.users).where(eq(schema.users.role, 'mahasiswa'));
  assert.ok(students.length >= 6);
});

test('section changes are audited without secrets', async () => {
  const logs = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.courseId, 'cs-c1'));
  const actions = new Set(logs.map((l) => l.action));
  for (const a of ['Created Class Section', 'Assigned Students To Class', 'Added Student To Course', 'Dropped Student From Course', 'Re-added Student To Course']) {
    assert.ok(actions.has(a), `missing audit: ${a}`);
  }
  assert.ok(logs.every((l) => l.category === 'roster'));
  const dump = JSON.stringify(logs);
  assert.ok(!/password|token|secret/i.test(dump.replace(/passwordHash/g, '')), 'audit rows must not carry credentials');
});

test('migration 0027 applies on a populated database and existing enrollments keep working', async () => {
  const journal = JSON.parse(fs.readFileSync(path.resolve('drizzle/meta/_journal.json'), 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  const at0027 = journal.entries.findIndex((e) => e.tag.startsWith('0027_'));
  assert.ok(at0027 >= 0, 'migration 0027 must exist in the journal');
  // Everything before 0027; later migrations are applied together with 0027 below.
  const before0027 = journal.entries.slice(0, at0027);

  // Build a copy of the drizzle folder WITHOUT 0027 and later ones, migrate, populate, then apply the real folder.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'larasv2-mig-'));
  try {
    fs.mkdirSync(path.join(tmp, 'meta'));
    for (const e of before0027) {
      fs.copyFileSync(path.resolve('drizzle', `${e.tag}.sql`), path.join(tmp, `${e.tag}.sql`));
    }
    fs.writeFileSync(
      path.join(tmp, 'meta', '_journal.json'),
      JSON.stringify({ ...journal, entries: before0027 })
    );

    const pg = new PGlite();
    const mdb = drizzlePglite(pg);
    await migratePglite(mdb, { migrationsFolder: tmp });

    await pg.exec(`
      INSERT INTO users (id, role, name, email, initials) VALUES
        ('m-lec', 'dosen', 'Mig Lec', 'm-lec@example.test', 'ML'),
        ('m-stu', 'mahasiswa', 'Mig Stu', 'm-stu@example.test', 'MS');
      INSERT INTO courses (id, lecturer_id, code, title, instructor, semester, cover_image, schedule_label, next_class_label, meeting, weights, cpl_outcomes, cpmk_outcomes, sections, student_ai_limits)
        VALUES ('m-course', 'm-lec', 'MIG', 'Mig', 'x', 'x', '', '', '', '{}', '[]', '[]', '[]', '[]', '{}');
      INSERT INTO enrollments (id, course_id, student_id, status) VALUES ('m-enr', 'm-course', 'm-stu', 'active');
      INSERT INTO attendance_sessions (id, course_id, title, session_date) VALUES ('m-att', 'm-course', 'Old', '2030-01-01');
      INSERT INTO attendance_records (id, session_id, student_id, status) VALUES ('m-rec', 'm-att', 'm-stu', 'present');
    `);

    const realFolder = path.resolve('drizzle');
    await migratePglite(mdb, { migrationsFolder: realFolder });

    const enr = await pg.query<{ status: string; section_id: string | null }>(
      `SELECT status, section_id FROM enrollments WHERE id = 'm-enr'`
    );
    assert.deepEqual(enr.rows[0], { status: 'active', section_id: null });
    const att = await pg.query<{ section_id: string | null }>(`SELECT section_id FROM attendance_sessions WHERE id = 'm-att'`);
    assert.equal(att.rows[0].section_id, null);
    const rec = await pg.query(`SELECT status FROM attendance_records WHERE id = 'm-rec'`);
    assert.equal(rec.rows.length, 1);

    // New table works, unique is case-insensitive, FK sets null on delete.
    await pg.exec(`INSERT INTO course_sections (id, course_id, name, sort_order) VALUES ('m-sec', 'm-course', 'A', 0)`);
    await assert.rejects(pg.exec(`INSERT INTO course_sections (id, course_id, name, sort_order) VALUES ('m-sec2', 'm-course', 'a', 1)`));
    await pg.exec(`UPDATE enrollments SET section_id = 'm-sec' WHERE id = 'm-enr'`);
    await pg.exec(`DELETE FROM course_sections WHERE id = 'm-sec'`);
    const after = await pg.query<{ section_id: string | null }>(`SELECT section_id FROM enrollments WHERE id = 'm-enr'`);
    assert.equal(after.rows[0].section_id, null);
    await pg.close();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
