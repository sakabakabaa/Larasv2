import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { eq, like, sql } from 'drizzle-orm';
import { DatabaseSync } from 'node:sqlite';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { assignments, attendanceRecords, attendanceSessions, courseSections, courses, enrollments, submissions, users } from '../db/schema.ts';
import { verifyUserCredentials } from '../repositories/usersRepo.ts';
import { runImport } from '../../scripts/import-v1/importer.ts';
import { renderReport, type ImportReport } from '../../scripts/import-v1/report.ts';
import { buildRubric, distributePoints, mapAttendanceStatus, mapSubmissionStatus, normalizeV1SectionName, toWib } from '../../scripts/import-v1/transform.ts';
import { normalizeSectionExtras } from '../rpsPlanPayload.ts';
import { FIXTURE_HASH, FIXTURE_PASSWORD, buildSyntheticV1, insert } from './helpers/v1Fixture.ts';

const STAGE1 = ['users', 'courses', 'sections', 'enrollments'] as const;
let dir = '';
let snapshot = '';

before(async () => {
  await runMigrations();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-v1-test-'));
  snapshot = path.join(dir, 'synthetic.db');
  buildSyntheticV1(snapshot);
});

after(async () => {
  await closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function reset(): Promise<void> {
  const db = getDb();
  await db.execute(sql`ALTER TABLE course_sections DROP CONSTRAINT IF EXISTS zz_test_block`);
  await db.delete(attendanceRecords);
  await db.delete(attendanceSessions);
  await db.delete(submissions);
  await db.delete(assignments);
  await db.delete(enrollments);
  await db.delete(courseSections);
  await db.delete(courses);
  await db.delete(users);
}

async function seedExistingV2User(): Promise<void> {
  await getDb().insert(users).values({
    id: 'u-existing',
    role: 'dosen',
    name: 'Pre Existing',
    email: 'existing.v2@example.test',
    initials: 'PE',
  });
}

const t = (r: ImportReport, table: string) => {
  const found = r.tables.find((x) => x.v1Table === table);
  assert.ok(found, `table ${table} in report`);
  return found;
};

async function dump() {
  const db = getDb();
  return JSON.stringify({
    users: await db.select().from(users).orderBy(users.id),
    courses: await db.select().from(courses).orderBy(courses.id),
    sections: await db.select().from(courseSections).orderBy(courseSections.id),
    enrollments: await db.select().from(enrollments).orderBy(enrollments.id),
    assignments: await db.select().from(assignments).orderBy(assignments.id),
    submissions: await db.select().from(submissions).orderBy(submissions.id),
    attendanceSessions: await db.select().from(attendanceSessions).orderBy(attendanceSessions.id),
    attendanceRecords: await db.select().from(attendanceRecords).orderBy(attendanceRecords.id),
  });
}

test('dry-run does all the work, reports it, and writes nothing', async () => {
  await reset();
  await seedExistingV2User();
  const before = await dump();
  const report = await runImport({ snapshotPath: snapshot, stages: [...STAGE1] });
  assert.equal(report.mode, 'dry-run');
  assert.equal(report.committed, false);
  assert.equal(report.ok, true);
  assert.equal(t(report, 'users').inserted, 6);
  assert.equal(t(report, 'enrollments').inserted, 5);
  assert.equal(await dump(), before, 'dry-run must leave the target untouched');
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(users).where(like(users.id, 'v1-%'));
  assert.equal(n, 0);
  // The comparison is computed inside the transaction, so it still predicts the result.
  assert.deepEqual(report.comparison.map((c) => [c.label, c.actualInTarget, c.ok]), [
    ['users', 6, true],
    ['courses', 2, true],
    ['course_sections', 4, true],
    ['enrollments', 5, true],
  ]);
});

test('commit imports users with role mapping, lowercase fields and bcrypt markers', async () => {
  await reset();
  await seedExistingV2User();
  const report = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(report.committed, true);
  assert.equal(report.ok, true);
  const u = t(report, 'users');
  assert.deepEqual([u.read, u.inserted, u.updated, u.unchanged, u.skippedTotal, u.failed.length], [11, 6, 0, 0, 5, 0]);
  assert.equal(report.adminAccountsNotImported, 1);

  const all = Object.fromEntries((await getDb().select().from(users).where(like(users.id, 'v1-%'))).map((x) => [x.id, x]));
  assert.equal(all['v1-adm1'], undefined, 'admin not imported');
  assert.equal(all['v1-weird'], undefined, 'unknown role not imported');
  assert.equal(all['v1-lect1'].role, 'dosen');
  assert.equal(all['v1-lect1'].email, 'dosen.satu@example.test');
  assert.equal(all['v1-lect1'].language, 'en');
  assert.equal(all['v1-lect1'].initials, 'DS');
  assert.equal(all['v1-lect1'].passwordHash, FIXTURE_HASH);
  assert.equal(all['v1-lect1'].passwordHashAlgo, 'bcrypt');
  assert.equal(all['v1-lect1'].status, 'active');
  assert.equal(all['v1-lect2'].passwordHash, null, 'empty v1 password means no hash');
  assert.equal(all['v1-lect2'].mustChangePassword, true);
  assert.equal(all['v1-stud1'].role, 'mahasiswa');
  assert.equal(all['v1-stud1'].nim, 'S0001');
  assert.equal(all['v1-stud1'].language, 'de');
  assert.equal(all['v1-stud1'].emailVerified, true);
  assert.equal(all['v1-stud1'].mustChangePassword, true);
  assert.equal(all['v1-stud1'].recoveryEmail, 'siti.recovery@example.test');
  assert.equal(all['v1-stud1'].recoveryEmailVerified, true);
  assert.equal(all['v1-stud1'].initials, 'SA');
  assert.equal(all['v1-stud2'].emailVerified, false);
  assert.equal(all['v1-stud2'].initials, 'BU');
  assert.equal(all['v1-stud5'].email, 's0005@laraslernen.com', 'missing email falls back like roster activation');
  assert.equal(all['v1-stud5'].emailVerified, false);
  assert.equal(all['v1-stud6'].passwordHash, null, 'a non-bcrypt value is never copied');
});

test('collisions with v2 users and inside the snapshot are skipped and reported by id', async () => {
  await reset();
  await seedExistingV2User();
  const report = await runImport({ snapshotPath: snapshot, commit: true });
  const u = t(report, 'users');
  assert.deepEqual(u.skipped.email_collision.ids.sort(), ['stud3', 'stud7']);
  assert.deepEqual(u.skipped.nim_collision.ids, ['stud4']);
  assert.equal(u.skipped.admin_not_imported.count, 1);
  assert.equal(u.skipped.unknown_role.count, 1);
  const [pre] = await getDb().select().from(users).where(eq(users.id, 'u-existing'));
  assert.equal(pre.name, 'Pre Existing', 'existing v2 user untouched');
  assert.equal((await getDb().select().from(users).where(eq(users.id, 'v1-stud7'))).length, 0);
});

test('bcrypt hashes verify through the v2 login path and re-hash to scrypt; empty password cannot log in', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(await verifyUserCredentials('siti@example.test', 'wrong-password'), null);
  const byEmail = await verifyUserCredentials('SITI@example.test', FIXTURE_PASSWORD);
  assert.equal(byEmail?.id, 'v1-stud1');
  assert.equal(byEmail?.passwordHashAlgo, 'scrypt');
  const byNim = await verifyUserCredentials('s0002', FIXTURE_PASSWORD);
  assert.equal(byNim?.id, 'v1-stud2');
  const lecturer = await verifyUserCredentials('dosen.satu@example.test', FIXTURE_PASSWORD);
  assert.equal(lecturer?.role, 'dosen');
  assert.equal(await verifyUserCredentials('dosen.dua@example.test', FIXTURE_PASSWORD), null);
  assert.equal(await verifyUserCredentials('badhash@example.test', 'not-a-bcrypt-hash'), null);

  // A re-run must not put the old bcrypt hash back over the v2 (scrypt) password.
  const [rehashed] = await getDb().select().from(users).where(eq(users.id, 'v1-stud1'));
  assert.equal(rehashed.passwordHashAlgo, 'scrypt');
  const again = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(t(again, 'users').updated, 0);
  const [after] = await getDb().select().from(users).where(eq(users.id, 'v1-stud1'));
  assert.equal(after.passwordHash, rehashed.passwordHash);
  assert.equal(after.passwordHashAlgo, 'scrypt');
});

test('courses map outcomes, assessments, weights and details; lecturer must be imported', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1] });
  const c = t(report, 'courses');
  assert.deepEqual([c.read, c.inserted, c.skippedTotal], [4, 2, 2]);
  assert.deepEqual(c.skipped.lecturer_not_imported.ids, ['crs3']);
  assert.deepEqual(c.skipped.missing_code_and_title.ids, ['crs4']);
  assert.equal(t(report, 'cpl').skipped.course_skipped.count, 1);

  const [crs] = await getDb().select().from(courses).where(eq(courses.id, 'v1-crs1'));
  assert.equal(crs.lecturerId, 'v1-lect1');
  assert.equal(crs.code, 'CS101');
  assert.equal(crs.instructor, 'Dosen Satu');
  assert.equal(crs.semester, 'Ganjil 2026/2027');
  assert.deepEqual(crs.cplOutcomes, [
    { code: 'CPL-1', description: 'Learn things' },
    { code: 'CPL-2', description: 'Apply things' },
  ]);
  assert.deepEqual(crs.cpmkOutcomes, [
    { code: 'CPMK-1', cplCode: 'CPL-2', description: 'Explain', linkedSectionIds: [], taxonomy: 2, weight: 40, criteria: 'Be right' },
    { code: 'CPMK-2', cplCode: 'CPL-1', description: 'Build', linkedSectionIds: [], taxonomy: null, weight: 60 },
  ]);
  assert.deepEqual(crs.subCpmkOutcomes, [{ code: 'SUB-1', cpmkCode: 'CPMK-1', description: 'Define' }]);
  assert.deepEqual(crs.assessmentComponents, [
    { code: 'UTS', title: 'Midterm', weight: 40, kind: 'component' },
    { code: 'UAS', title: 'Final', weight: 60, kind: 'component', componentType: 'exam' },
    { code: 'BON', title: 'Bonus', weight: null, kind: 'component', bonusMax: 5 },
  ]);
  assert.deepEqual(
    (crs.weights as Array<{ category: string; weight: number }>).map((w) => [w.category, w.weight]),
    [['Midterm', 40], ['Final', 60]]
  );
  assert.deepEqual(crs.courseDetails, {
    credits: 3,
    prerequisites: 'None',
    academicYear: '2026/2027',
    strategies: 'Case study',
    reviewerName: 'Reviewer',
    workload: { lecture: 2, total: 3, breakdown: '{"a":1}' },
  });
  assert.deepEqual(crs.sections, []);
  assert.equal((await getDb().select().from(courses).where(eq(courses.id, 'v1-crs3'))).length, 0);
});

test('sections normalize names and enrollments map through them', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot, commit: true });
  const s = t(report, 'course_sections');
  assert.deepEqual(s.notes.name_normalized.ids.sort(), ['secB', 'secBad', 'secEmpty']);
  assert.deepEqual(s.skipped.duplicate_name_in_course.ids, ['secDup']);
  assert.deepEqual(s.skipped.course_not_imported.ids, ['secOrphan']);
  const secs = await getDb().select().from(courseSections).orderBy(courseSections.sortOrder);
  assert.deepEqual(secs.map((x) => [x.id, x.name, x.sortOrder]), [
    ['v1-secA', 'A', 0],
    ['v1-secB', 'Kelas B', 1],
    ['v1-secBad', 'Kelas C-D-', 2],
    ['v1-secEmpty', '---', 3],
  ]);

  const e = t(report, 'enrollments');
  assert.deepEqual([e.read, e.inserted, e.skippedTotal], [8, 5, 3]);
  assert.deepEqual(e.skipped.student_not_imported.ids.sort(), ['en4', 'en7']);
  assert.deepEqual(e.skipped.course_not_imported.ids, ['en5']);
  assert.equal(e.notes.section_unmapped_left_unassigned.count, 1, 'en6 points at a section of another course');
  const rows = Object.fromEntries((await getDb().select().from(enrollments)).map((x) => [x.id, x]));
  assert.equal(rows['v1-en1'].sectionId, 'v1-secA');
  assert.equal(rows['v1-en1'].status, 'active');
  assert.equal(rows['v1-en1'].courseId, 'v1-crs1');
  assert.equal(rows['v1-en1'].studentId, 'v1-stud1');
  assert.equal(rows['v1-en1'].enrolledAt.toISOString(), '2026-02-15T08:00:00.000Z');
  assert.equal(rows['v1-en2'].sectionId, 'v1-secB');
  assert.equal(rows['v1-en3'].sectionId, null);
  assert.equal(rows['v1-en6'].courseId, 'v1-crs2');
  assert.equal(rows['v1-en6'].sectionId, null);
  assert.equal(rows['v1-en8'].sectionId, 'v1-secA', 'a duplicate-name section maps onto the surviving one');
});

test('second run changes nothing; v2 edits survive; only empty fields are refilled', async () => {
  await reset();
  const first = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(first.ok, true);
  const afterFirst = await dump();
  const second = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(second.ok, true);
  for (const tr of second.tables) {
    assert.equal(tr.inserted, 0, `${tr.v1Table} inserted`);
    assert.equal(tr.updated, 0, `${tr.v1Table} updated`);
    assert.equal(tr.failed.length, 0);
  }
  assert.equal(await dump(), afterFirst);

  // A lecturer edits in v2, and one list is emptied.
  const db = getDb();
  await db.update(courses).set({ title: 'Renamed in v2', cplOutcomes: [] }).where(eq(courses.id, 'v1-crs1'));
  await db.update(users).set({ name: 'Renamed In V2', email: 'moved@example.test' }).where(eq(users.id, 'v1-stud2'));
  await db.update(enrollments).set({ status: 'dropped' }).where(eq(enrollments.id, 'v1-en2'));
  const third = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(t(third, 'courses').updated, 1);
  assert.equal(t(third, 'cpl').updated, 2);
  assert.equal(t(third, 'users').updated, 0);
  const [crs] = await db.select().from(courses).where(eq(courses.id, 'v1-crs1'));
  assert.equal(crs.title, 'Renamed in v2');
  assert.equal((crs.cplOutcomes as unknown[]).length, 2);
  const [stu] = await db.select().from(users).where(eq(users.id, 'v1-stud2'));
  assert.deepEqual([stu.name, stu.email], ['Renamed In V2', 'moved@example.test']);
  const [en] = await db.select().from(enrollments).where(eq(enrollments.id, 'v1-en2'));
  assert.equal(en.status, 'dropped');
});

test('the report never contains personal data or password hashes', async () => {
  await reset();
  await seedExistingV2User();
  const text = renderReport(await runImport({ snapshotPath: snapshot, commit: true }));
  assert.match(text, /email_collision/);
  assert.match(text, /stud3/);
  const banned = /example\.test|laraslernen|S000\d|\$2[aby]\$|siti|budi|dosen|aminah|tanpa|collision (mail|nim)|synthetic-pass|avatar|tk-/i;
  const hit = text.match(banned);
  assert.equal(hit, null, `report leaked: ${hit?.[0]}`);
  assert.ok(!text.includes(FIXTURE_HASH));
  assert.ok(!text.includes(FIXTURE_HASH.slice(7, 20)));
});

test('v1 data not imported is counted, and unclassified tables would be surfaced', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot });
  const flat = Object.fromEntries(report.notImported.flatMap((g) => g.tables.map((x) => [x.table, x.rows])));
  assert.equal(flat.course_roster, 5, 'two original rows plus three used by the attendance fixtures');
  assert.equal(flat.roster_audit, 1);
  assert.equal(flat.class_sessions, undefined, 'class_sessions is a stage 2 table and is imported now');
  assert.equal(flat.topics, 2, 'topics have no v2 table');
  assert.equal(flat.users, undefined);
  assert.ok(!report.notImported.some((g) => g.label.startsWith('UNCLASSIFIED')), 'every v1 table is classified');
  assert.equal(report.adminAccountsNotImported, 1);
});

test('a failing row fails the stage, rolls back by default, and --allow-partial keeps the rest', async () => {
  await reset();
  await getDb().execute(sql`ALTER TABLE course_sections ADD CONSTRAINT zz_test_block CHECK (name <> 'Kelas C-D-')`);
  const blocked = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.committed, false);
  assert.deepEqual(t(blocked, 'course_sections').failed.map((f) => f.id), ['secBad']);
  assert.match(t(blocked, 'course_sections').failed[0].reason, /^db_error_/);
  assert.equal(blocked.stageFailures.sections, 1);
  assert.equal((await getDb().select().from(users)).length, 0, 'everything rolled back');
  assert.ok(!renderReport(blocked).includes('Kelas C'), 'no driver message or value in the report');

  const partial = await runImport({ snapshotPath: snapshot, commit: true, allowPartial: true });
  assert.equal(partial.ok, false, 'still non-zero');
  assert.equal(partial.committed, true);
  assert.equal((await getDb().select().from(courseSections)).length, 3);
  await reset();
});

test('section name normalization rules', () => {
  assert.deepEqual(normalizeV1SectionName('A'), { name: 'A', changed: false });
  assert.deepEqual(normalizeV1SectionName('  Kelas   B '), { name: 'Kelas B', changed: true });
  assert.deepEqual(normalizeV1SectionName('Kelas A/B'), { name: 'Kelas A-B', changed: true });
  assert.equal(normalizeV1SectionName('x'.repeat(40)).name?.length, 24);
  assert.equal(normalizeV1SectionName('   ').name, null);
});

test('CLI: dry-run by default, commit flag, usage errors and unreachable-target guard', () => {
  const run = (args: string[], env: Record<string, string | undefined> = {}) =>
    spawnSync('npx', ['tsx', 'scripts/import-v1/run.ts', ...args], {
      cwd: path.resolve(import.meta.dirname, '../..'),
      env: { ...process.env, NODE_ENV: 'test', PGLITE_DATA_DIR: 'memory://', DATABASE_URL: '', ...env },
      encoding: 'utf8',
      timeout: 120_000,
    });
  const dry = run(['--snapshot', snapshot]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /mode: dry-run \(rolled back, nothing written\)/);
  assert.match(dry.stdout, /RESULT: OK/);
  assert.doesNotMatch(dry.stdout, /example\.test|\$2[aby]\$/);
  const live = run(['--snapshot', snapshot, '--commit', '--stages', 'users,courses']);
  assert.equal(live.status, 0, live.stderr);
  assert.match(live.stdout, /COMMITTED/);
  assert.match(live.stdout, /stages: users, courses/);
  assert.equal(run([]).status, 2);
  assert.equal(run(['--snapshot', snapshot, '--stages', 'nope']).status, 2);
  assert.equal(run(['--snapshot', path.join(dir, 'missing.db')]).status, 2);
  const noTarget = run(['--snapshot', snapshot], { PGLITE_DATA_DIR: '' });
  assert.equal(noTarget.status, 2);
  assert.match(noTarget.stderr, /Set DATABASE_URL/);
});

// ---------------------------------------------------------------- stage 2

const sorted = <T,>(xs: T[]): T[] => [...xs].sort();

test('stage 2 dry-run writes nothing, and its source-vs-target comparison predicts the commit', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1] });
  const before = await dump();
  const report = await runImport({ snapshotPath: snapshot, stages: ['weeklyplan', 'assignments', 'submissions', 'attendance'] });
  assert.equal(report.mode, 'dry-run');
  assert.equal(report.committed, false);
  assert.equal(report.ok, true);
  assert.equal(await dump(), before, 'rolled back');
  assert.deepEqual(report.comparison.map((c) => [c.label, c.actualInTarget, c.ok]), [
    ['courses.sections (weekly plan entries)', 7, true],
    ['assignments', 5, true],
    ['submissions', 6, true],
    ['attendance_sessions', 3, true],
    ['attendance_records', 5, true],
  ]);
  assert.equal((await getDb().select().from(assignments)).length, 0);
});

test('weekly plan: class_sessions become CourseSections with codes, special weeks and details', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(report.ok, true);
  const p = t(report, 'class_sessions');
  assert.deepEqual([p.read, p.inserted, p.skippedTotal], [10, 7, 3]);
  assert.deepEqual(p.skipped.week_missing_or_invalid.ids, ['csW0']);
  assert.deepEqual(p.skipped.course_not_imported.ids, ['csOther']);
  assert.deepEqual(p.skipped.duplicate_week_in_course.ids, ['csW2dup']);
  assert.equal(p.notes.relation_code_unresolved_dropped.count, 2, 'a code of another course and an unknown id are dropped');
  assert.deepEqual(p.notes.special_week_value_guessed.ids, ['csW9']);

  const [crs] = await getDb().select().from(courses).where(eq(courses.id, 'v1-crs1'));
  const plan = crs.sections as Array<Record<string, unknown>>;
  assert.deepEqual(plan.map((x) => x.week), [1, 2, 3, 8, 9, 16], 'ordered by week');
  assert.deepEqual(plan[0], {
    id: 'v1-csW1',
    week: 1,
    title: 'Pertemuan 1',
    topic: 'Pengantar',
    cpmkCodes: ['CPMK-1', 'CPMK-2'],
    learningActivity: 'Tatap muka',
    assessmentNote: 'Kuis',
    subCpmkCodes: ['SUB-1'],
    assessmentCodes: ['UTS'],
    date: '2026-03-02',
    details: {
      learningIndicator: 'Indikator 1',
      learningMaterial: 'Bab 1',
      duration: '2 x 50 menit',
      synchronousMethod: 'Tatap muka',
      asynchronousMethod: 'LMS',
      assessmentMethod: 'Kuis',
      references: 'Buku A',
      assessmentWeight: 10,
    },
  });
  // week 2: empty topic falls back to the v1 topics relation; foreign and unknown relation ids are dropped
  assert.equal(plan[1].topic, 'Pokok bahasan satu; Pokok bahasan dua');
  assert.deepEqual(plan[1].cpmkCodes, ['CPMK-1']);
  assert.deepEqual(plan[1].assessmentCodes, ['UTS', 'UAS']);
  assert.equal(plan[2].date, undefined, 'a session without a date stays undated');
  assert.equal(plan[3].specialWeek, 'uts');
  assert.equal(plan[5].specialWeek, 'uas', 'value comparison ignores case');
  assert.equal(plan[4].specialWeek, 'khusus');
  assert.equal(plan[4].date, undefined, 'an unparsable date is dropped');
  assert.equal((plan[0] as Record<string, unknown>).specialWeek, undefined, 'normal weeks carry no specialWeek');
  // every imported section passes the validator the v2 RPS editor uses
  const known = new Set((crs.cpmkOutcomes as Array<{ code: string }>).map((c) => c.code));
  for (const sec of plan) {
    const ok = normalizeSectionExtras(sec, `week ${sec.week}`);
    assert.equal(ok.ok, true, `week ${sec.week} valid`);
    for (const c of sec.cpmkCodes as string[]) assert.ok(known.has(c));
  }
  const [c2] = await getDb().select().from(courses).where(eq(courses.id, 'v1-crs2'));
  assert.deepEqual((c2.sections as Array<{ id: string }>).map((x) => x.id), ['v1-csC2']);
  // lessons are never created by this stage
  const unmapped = Object.fromEntries(report.unmappedFields.find((u) => u.table === 'class_sessions')!.fields.map((f) => [f.field, f.rows]));
  assert.equal(unmapped.cpls, 1);
  assert.equal(unmapped.attendanceClosed, 1);
  assert.equal(unmapped.section, 2);
});

test('weekly plan never overwrites a plan that already exists in v2', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1] });
  await getDb().update(courses).set({ sections: [{ id: 'sec-v2', week: 1, title: 'Mine', topic: '', cpmkCodes: [], learningActivity: '', assessmentNote: '' }] }).where(eq(courses.id, 'v1-crs1'));
  const report = await runImport({ snapshotPath: snapshot, commit: true, stages: ['weeklyplan'] });
  const p = t(report, 'class_sessions');
  assert.equal(p.inserted, 1, 'only course 2 is filled');
  assert.equal(p.skipped.course_plan_not_empty.count, 6);
  const [crs] = await getDb().select().from(courses).where(eq(courses.id, 'v1-crs1'));
  assert.deepEqual((crs.sections as Array<{ id: string }>).map((x) => x.id), ['sec-v2']);
});

test('assignments: WIB deadline, status, category, rubric, token, attachments and skip reasons', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(report.ok, true);
  const a = t(report, 'assignments');
  assert.deepEqual([a.read, a.inserted, a.skippedTotal], [7, 5, 2]);
  assert.deepEqual(a.skipped.course_not_imported.ids, ['asg4']);
  assert.deepEqual(a.skipped.missing_title.ids, ['asg5']);
  const rows = Object.fromEntries((await getDb().select().from(assignments)).map((x) => [x.id, x]));
  assert.deepEqual(sorted(Object.keys(rows)), ['v1-asg1', 'v1-asg2', 'v1-asg3', 'v1-asg6', 'v1-asg7']);

  const a1 = rows['v1-asg1'];
  assert.equal(a1.courseId, 'v1-crs1');
  assert.equal(a1.dueDate, '2026-03-10', '16:59Z is 23:59 in Jakarta, same day');
  assert.equal(a1.dueTime, '11:59 PM');
  assert.equal(a1.published, true);
  assert.equal(a1.category, 'Assignments');
  assert.deepEqual(a1.instructions, ['Baca bab 1.', 'Tulis ringkasan.', 'Maks 2 halaman']);
  assert.equal(a1.brief, 'Baca bab 1.');
  assert.equal(a1.publicToken, 'pubtok1', 'a unique v1 token is kept');
  assert.equal(a1.allowedAttempts, 2);
  assert.equal(a1.points, 100);
  assert.deepEqual((a1.rubric as Array<{ title: string; maxPoints: number }>).map((c) => [c.title, c.maxPoints]), [['Isi', 67], ['Bahasa', 33]], 'real criteria (taskConfig) win over suggestions');
  assert.deepEqual(a1.attachments, [
    { id: 'v1-fl1', name: 'Panduan.pdf', size: '2 KB', type: 'pdf', content: '' },
    { id: 'v1-cr1', name: 'Data latihan.csv', size: '', type: 'dataset', content: '' },
  ]);

  const a2 = rows['v1-asg2'];
  assert.equal(a2.dueDate, '2026-03-11', '17:00Z is already the next day in Jakarta');
  assert.equal(a2.dueTime, '12:00 AM');
  assert.equal(a2.published, false, 'draft stays hidden');
  assert.equal(a2.category, 'Midterm');
  assert.equal(a2.publicToken, 'tk-v1-asg2', 'a duplicate v1 token is replaced by a deterministic one');
  assert.equal(a2.brief, 'Tugas Dua', 'no instructions: the title is the brief');
  assert.deepEqual(a2.instructions, []);
  assert.deepEqual((a2.rubric as Array<{ maxPoints: number }>).map((c) => c.maxPoints), [60, 20, 20]);
  assert.equal(a2.allowedAttempts, 1);

  const a3 = rows['v1-asg3'];
  assert.deepEqual([a3.dueDate, a3.dueTime], ['', ''], 'no deadline is never invented');
  assert.equal(a3.published, false, 'unknown status is not published');
  assert.equal(a3.category, 'Quizzes');
  assert.equal(a3.publicToken, 'tk-v1-asg3');
  assert.equal((a3.rubric as unknown[]).length, 1);
  assert.equal(rows['v1-asg6'].dueDate, '2027-01-01', '20:30Z on Dec 31 crosses into the next Jakarta day');
  assert.equal(rows['v1-asg6'].dueTime, '3:30 AM');
  assert.equal(rows['v1-asg6'].published, true, 'closed is still visible');
  assert.equal(rows['v1-asg6'].category, 'Essays');
  assert.equal(rows['v1-asg7'].category, 'Final');
  assert.equal(rows['v1-asg7'].dueTime, '12:00 PM');
  assert.equal(rows['v1-asg7'].published, false, 'archived');

  for (const row of Object.values(rows)) {
    assert.ok(['Assignments', 'Quizzes', 'Midterm', 'Final', 'Labs', 'Essays'].includes(row.category));
    const rubric = row.rubric as Array<{ id: string; title: string; maxPoints: number; levels: Array<{ label: string; points: number; description: string }> }>;
    assert.equal(rubric.reduce((s, c) => s + c.maxPoints, 0), row.points);
    for (const c of rubric) {
      assert.ok(c.id && c.title && c.maxPoints > 0 && c.levels.length >= 1);
      for (const l of c.levels) assert.ok(l.label && Number.isInteger(l.points) && l.points <= c.maxPoints && typeof l.description === 'string');
    }
  }
  assert.equal(a.notes.public_token_collision_regenerated.count, 1);
  assert.equal(a.notes.attachment_not_found_dropped.count, 1);
  assert.equal(a.notes.rubric_from_suggestions.count, 1);
  const unmapped = Object.fromEntries(report.unmappedFields.find((u) => u.table === 'assignments')!.fields.map((f) => [f.field, f.rows]));
  assert.deepEqual(unmapped, { groupInfo: 1, mode: 1, shape: 2, taskConfig: 1, publicEnabled: 1, aiPolicy: 1, assessmentGroup: 2, assessmentWeight: 1 });
});

test('submissions: latest revision wins, earlier ones go to revisions, no grade is invented', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(report.ok, true);
  const s = t(report, 'assignment_submissions');
  assert.deepEqual([s.read, s.inserted, s.skippedTotal], [11, 6, 5]);
  assert.deepEqual(sorted(s.skipped.student_not_imported.ids), ['sub5', 'sub9']);
  assert.deepEqual(s.skipped.assignment_not_imported.ids, ['sub6']);
  assert.equal(s.skipped.earlier_revision_merged_into_latest.count, 1);
  assert.equal(s.skipped.draft_ignored_submission_exists.count, 1);
  assert.equal(s.notes.attachment_awaiting_blob_copy.count, 1);
  assert.equal(s.notes.graded_awaiting_release.count, 1);

  const rows = Object.fromEntries((await getDb().select().from(submissions)).map((x) => [x.id, x]));
  assert.deepEqual(sorted(Object.keys(rows)), ['v1-sub1', 'v1-sub2', 'v1-sub3', 'v1-sub4', 'v1-sub7', 'v1-sub8']);
  // id comes from the first row of the chain, so it stays stable when more revisions appear later
  const one = rows['v1-sub1'];
  assert.deepEqual([one.assignmentId, one.courseId, one.studentId], ['v1-asg1', 'v1-crs1', 'v1-stud1']);
  assert.equal(one.status, 'submitted');
  assert.equal(one.textResponse, 'revised text', 'the latest revision is the row');
  assert.equal(one.attachmentName, 'b_1.pdf');
  assert.equal(one.attachmentStoragePath, null, 'blob copy is a later stage');
  assert.equal(one.submissionMode, 'file');
  assert.equal(one.submittedAt, '2026-02-18T08:00:00.000Z');
  assert.deepEqual(one.elementAnswers, { q1: 'x' });
  assert.equal(one.score, null, 'the latest revision is not graded, so no score is carried over');
  assert.equal(one.released, false);
  assert.equal(one.isLate, false);
  assert.deepEqual(one.revisions, [
    { version: 1, submittedAt: '2026-02-16T08:00:00.000Z', mode: 'file', textResponse: 'first try', attachmentName: 'a_1.pdf' },
    { version: 2, submittedAt: '2026-02-18T08:00:00.000Z', mode: 'file', textResponse: 'revised text', attachmentName: 'b_1.pdf', elementAnswers: { q1: 'x' } },
  ]);
  assert.deepEqual(one.previousGradeSnapshot, { score: 81, feedback: 'Bagus', gradedAt: '2026-02-20T10:00:00.000Z', clearedAt: '2026-02-18T08:00:00.000Z', wasReleased: false });

  assert.equal(rows['v1-sub2'].isLate, true);
  assert.equal(rows['v1-sub2'].status, 'submitted');
  assert.equal(rows['v1-sub2'].linkUrl, 'https://example.test/work');
  assert.equal(rows['v1-sub2'].submissionMode, 'typed');
  assert.equal(rows['v1-sub3'].status, 'submitted', 'revision requested is not graded');
  assert.equal(rows['v1-sub3'].score, null, 'a grade on a non-graded status is never published');
  assert.equal(rows['v1-sub3'].feedback, 'Perlu revisi');
  assert.equal(rows['v1-sub4'].status, 'not_started');
  assert.deepEqual(rows['v1-sub4'].draftAnswers, { q1: 'draft' });
  assert.equal(rows['v1-sub4'].textResponse, null);
  assert.deepEqual(rows['v1-sub4'].revisions, []);
  assert.equal(rows['v1-sub7'].status, 'graded');
  assert.equal(rows['v1-sub7'].score, 91);
  assert.equal(rows['v1-sub7'].gradedAt, null, 'no date in v1: none invented');
  assert.equal(rows['v1-sub7'].released, false, 'students see grades only after a lecturer releases them in v2');
  assert.equal(rows['v1-sub8'].status, 'not_started', 'unknown status is not treated as handed in');
  for (const row of Object.values(rows)) {
    assert.ok(['not_started', 'missing', 'submitted', 'graded'].includes(row.status));
    assert.ok(row.submissionMode === null || ['typed', 'file', 'audio', 'paper_scan'].includes(row.submissionMode));
    assert.ok(row.score === null || Number.isInteger(row.score));
    if (row.status !== 'graded') assert.equal(row.score, null);
  }
  const unmapped = Object.fromEntries(report.unmappedFields.find((u) => u.table === 'assignment_submissions')!.fields.map((f) => [f.field, f.rows]));
  assert.deepEqual(unmapped, { gradedBy: 1, group: 1, revisionReflection: 1 });
});

test('attendance: one v2 session per course and date, roster-linked students, mapped statuses', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(report.ok, true);
  const sess = t(report, 'attendance (distinct course+date)');
  const rec = t(report, 'attendance');
  assert.deepEqual([sess.read, sess.inserted], [3, 3]);
  assert.deepEqual([rec.read, rec.inserted, rec.skippedTotal], [14, 5, 9]);
  assert.deepEqual(
    Object.fromEntries(Object.entries(rec.skipped).map(([k, v]) => [k, v.count])),
    { student_not_enrolled: 1, session_missing: 1, student_unresolved: 1, duplicate_student_same_date: 1, status_unknown: 1, status_empty: 1, student_not_imported: 1, session_without_date: 1, course_not_imported: 1 }
  );
  assert.equal(rec.notes.sick_or_permission_mapped_to_excused.count, 1);

  const sessions = await getDb().select().from(attendanceSessions).orderBy(attendanceSessions.id);
  assert.deepEqual(sessions.map((x) => [x.id, x.courseId, x.title, x.date, x.sectionId]), [
    ['v1-att-crs1-2026-03-02', 'v1-crs1', 'Pengantar', '2026-03-02', null],
    ['v1-att-crs1-2026-03-09', 'v1-crs1', 'Pertemuan 2026-03-09', '2026-03-09', null],
    ['v1-att-crs2-2026-03-03', 'v1-crs2', 'Course two', '2026-03-03', null],
  ]);
  const records = await getDb().select().from(attendanceRecords).orderBy(attendanceRecords.id);
  assert.deepEqual(records.map((x) => [x.sessionId, x.studentId, x.status]), [
    ['v1-att-crs1-2026-03-02', 'v1-stud1', 'late'], // two meetings on one date: the newer mark wins
    ['v1-att-crs1-2026-03-02', 'v1-stud2', 'excused'], // v1 "sick" through the roster NIM link
    ['v1-att-crs1-2026-03-02', 'v1-stud5', 'absent'],
    ['v1-att-crs1-2026-03-09', 'v1-stud1', 'excused'],
    ['v1-att-crs2-2026-03-03', 'v1-stud1', 'present'],
  ]);
  const unmapped = Object.fromEntries(report.unmappedFields.find((u) => u.table === 'attendance')!.fields.map((f) => [f.field, f.rows]));
  assert.equal(unmapped.note, 1);
  assert.equal(unmapped.section, 1);
});

test('stage 2 is idempotent: a second run inserts and updates nothing, v2 edits survive', async () => {
  await reset();
  const first = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(first.ok, true);
  const afterFirst = await dump();
  const second = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(second.ok, true);
  for (const tr of second.tables) {
    assert.equal(tr.inserted, 0, `${tr.v1Table} inserted`);
    assert.equal(tr.updated, 0, `${tr.v1Table} updated`);
  }
  assert.equal(t(second, 'assignment_submissions').unchanged, 6);
  assert.equal(await dump(), afterFirst);

  // a lecturer grades in v2 and edits an assignment: neither is touched by another run
  const db = getDb();
  await db.update(submissions).set({ status: 'graded', score: 55 }).where(eq(submissions.id, 'v1-sub2'));
  await db.update(assignments).set({ title: 'Edited in v2', dueDate: '2030-01-01' }).where(eq(assignments.id, 'v1-asg1'));
  await db.update(attendanceRecords).set({ status: 'excused' }).where(eq(attendanceRecords.id, 'v1-att-crs1-2026-03-02-v1-stud1'));
  const third = await runImport({ snapshotPath: snapshot, commit: true });
  assert.equal(third.tables.reduce((n, x) => n + x.updated + x.inserted, 0), 0);
  assert.equal((await db.select().from(submissions).where(eq(submissions.id, 'v1-sub2')))[0].score, 55);
  assert.equal((await db.select().from(assignments).where(eq(assignments.id, 'v1-asg1')))[0].title, 'Edited in v2');
  assert.equal((await db.select().from(attendanceRecords).where(eq(attendanceRecords.id, 'v1-att-crs1-2026-03-02-v1-stud1')))[0].status, 'excused');
});

test('stage 2 rows follow their dependencies: no course means no plan, assignment or attendance', async () => {
  await reset();
  const report = await runImport({ snapshotPath: snapshot, commit: true, stages: ['weeklyplan', 'assignments', 'submissions', 'attendance'] });
  assert.equal(report.ok, true);
  assert.equal(t(report, 'class_sessions').skipped.course_not_imported.count, 10);
  assert.equal(t(report, 'assignments').skipped.course_not_imported.count, 7);
  assert.equal(t(report, 'assignment_submissions').skipped.assignment_not_imported.count, 11);
  assert.equal((await getDb().select().from(submissions)).length, 0);
  assert.equal((await getDb().select().from(attendanceRecords)).length, 0);
});

test('a failing stage 2 row is recorded by v1 id and rolls everything back by default', async () => {
  await reset();
  await getDb().execute(sql`ALTER TABLE assignments ADD CONSTRAINT zz_test_block2 CHECK (title <> 'Tugas Dua')`);
  try {
    const blocked = await runImport({ snapshotPath: snapshot, commit: true });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.committed, false);
    assert.deepEqual(t(blocked, 'assignments').failed.map((f) => f.id), ['asg2']);
    assert.match(t(blocked, 'assignments').failed[0].reason, /^db_error_/);
    assert.equal(blocked.stageFailures.assignments, 1);
    assert.equal((await getDb().select().from(courses)).length, 0);
    assert.ok(!renderReport(blocked).includes('Tugas Dua'));
  } finally {
    await getDb().execute(sql`ALTER TABLE assignments DROP CONSTRAINT IF EXISTS zz_test_block2`);
  }
});

test('stage 2 report text contains only ids, counts and reason codes', async () => {
  await reset();
  await seedExistingV2User();
  const text = renderReport(await runImport({ snapshotPath: snapshot, commit: true }));
  assert.match(text, /stage: weeklyplan/);
  assert.match(text, /stage: attendance/);
  assert.match(text, /assignments columns with no v2 field: .*aiPolicy=1/);
  const banned = /example\.test|laraslernen|S000\d|\$2[aby]\$|siti|budi|aminah|tanpa|pengantar|pokok bahasan|panduan|data latihan|first try|revised text|a_1|b_1\.pdf|needs work|only a draft|tugas (satu|dua)|kuis|argumen|course two|pubtok|tk-v1|flu\b|refleksi|https?:/i;
  const hit = text.match(banned);
  assert.equal(hit, null, `report leaked: ${hit?.[0]}`);
});

test('stage 2 value mapping helpers', () => {
  assert.deepEqual(toWib(new Date('2026-03-10T16:59:00Z')), { date: '2026-03-10', time: '11:59 PM' });
  assert.deepEqual(toWib(new Date('2026-03-10T17:00:00Z')), { date: '2026-03-11', time: '12:00 AM' });
  assert.deepEqual(toWib(new Date('2026-03-10T05:00:00Z')), { date: '2026-03-10', time: '12:00 PM' });
  assert.deepEqual(toWib(new Date('2026-12-31T23:59:00Z')), { date: '2027-01-01', time: '6:59 AM' });
  assert.deepEqual(distributePoints([1, 1, 1], 100), [34, 33, 33]);
  assert.deepEqual(distributePoints([0, 0], 100), [50, 50]);
  assert.equal(buildRubric('x', null, null).rubric[0].maxPoints, 100);
  assert.equal(buildRubric('x', JSON.stringify({ speaking: { criteria: [{ label: 'A', weight: 1 }] } }), null).source, 'task_config');
  assert.deepEqual(['graded', 'late', 'revision', 'draft', '', 'weird'].map((x) => mapSubmissionStatus(x).status), ['graded', 'submitted', 'submitted', 'not_started', 'not_started', 'not_started']);
  assert.deepEqual(['present', 'late', 'absent', 'excused', 'sick', 'izin', 'x', ''].map((x) => mapAttendanceStatus(x).status), ['present', 'late', 'absent', 'excused', 'excused', 'excused', null, null]);
});

test('CLI: stage 2 stages run after stage 1, dry-run then commit then commit again', () => {
  const cwd = path.resolve(import.meta.dirname, '../..');
  const pg = path.join(dir, 'cli-pg');
  const run = (args: string[]) =>
    spawnSync('npx', ['tsx', 'scripts/import-v1/run.ts', ...args], {
      cwd,
      env: { ...process.env, NODE_ENV: 'test', PGLITE_DATA_DIR: pg, DATABASE_URL: '' },
      encoding: 'utf8',
      timeout: 180_000,
    });
  const dry = run(['--snapshot', snapshot]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /dry-run \(rolled back/);
  const live = run(['--snapshot', snapshot, '--commit']);
  assert.equal(live.status, 0, live.stderr);
  assert.match(live.stdout, /class_sessions -> courses\.sections: read 10, inserted 7/);
  assert.match(live.stdout, /attendance -> attendance_records: read 14, inserted 5/);
  const again = run(['--snapshot', snapshot, '--commit']);
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /inserted [1-9]/);
  assert.doesNotMatch(again.stdout, /updated [1-9]/);
  assert.match(again.stdout, /RESULT: OK/);
  assert.equal(run(['--snapshot', snapshot, '--stages', 'weeklyplan,bogus']).status, 2);
});
