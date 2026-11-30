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
import { assignments, attendanceRecords, attendanceSessions, courseSections, courses, enrollments, gradebookColumns, gradebookEntries, gradeReleases, liveAttempts, liveSessions, submissions, users } from '../db/schema.ts';
import { listGradebookColumnsForCourses } from '../repositories/gradebookRepo.ts';
import { getLiveSessionByIdFormatted } from '../repositories/liveSessionsRepo.ts';
import { verifyUserCredentials } from '../repositories/usersRepo.ts';
import { DEFAULT_STAGES, parseStageList, runImport } from '../../scripts/import-v1/importer.ts';
import { renderReport, type ImportReport } from '../../scripts/import-v1/report.ts';
import { buildRubric, distributePoints, mapAttendanceStatus, mapColumnKind, mapLiveStatus, mapSubmissionStatus, normalizeV1SectionName, parseGradeValue, toWib, toWibHm } from '../../scripts/import-v1/transform.ts';
import { normalizeSectionExtras } from '../rpsPlanPayload.ts';
import { FIXTURE_HASH, FIXTURE_PASSWORD, buildSyntheticV1, insert } from './helpers/v1Fixture.ts';

const STAGE1 = ['users', 'courses', 'sections', 'enrollments'] as const;
let dir = '';
let snapshot = '';
let snapshot3 = ''; // the same data plus other-class rows for the same weeks

before(async () => {
  await runMigrations();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-v1-test-'));
  snapshot = path.join(dir, 'synthetic.db');
  buildSyntheticV1(snapshot);
  snapshot3 = path.join(dir, 'synthetic3.db');
  buildSyntheticV1(snapshot3, { sectionVariants: true });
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
    gradebookColumns: await db.select().from(gradebookColumns).orderBy(gradebookColumns.id),
    gradebookEntries: await db.select().from(gradebookEntries).orderBy(gradebookEntries.id),
    liveSessions: await db.select().from(liveSessions).orderBy(liveSessions.id),
    liveAttempts: await db.select().from(liveAttempts).orderBy(liveAttempts.id),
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


// ---------------------------------------------------------------- stage 3

const STAGE2 = ['weeklyplan', 'assignments', 'submissions', 'attendance'] as const;
const noChange = (r: ImportReport) => r.tables.every((x) => x.inserted === 0 && x.updated === 0 && x.failed.length === 0);
const asCounts = (b: Record<string, { count: number }>) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.count]));

test('stage 3: --stages accepts numbers; default stays stages 1 and 2', () => {
  assert.deepEqual(parseStageList(['3']).stages, ['sectionmap', 'gradebook', 'live']);
  assert.deepEqual(parseStageList(['1', '2']).stages, [...DEFAULT_STAGES]);
  assert.deepEqual(parseStageList(['stage3', 'live', 'users']).stages, ['sectionmap', 'gradebook', 'live', 'users']);
  assert.deepEqual(parseStageList(['6', 'nope']).unknown, ['6', 'nope']);
  assert.ok(!DEFAULT_STAGES.includes('gradebook' as never) && !DEFAULT_STAGES.includes('live' as never) && !DEFAULT_STAGES.includes('sectionmap' as never));
});

test('stage 3 helpers: grade values, column kinds, live status, WIB time', () => {
  assert.deepEqual(parseGradeValue(85), { kind: 'score', score: 85, status: 'normal' });
  assert.deepEqual(parseGradeValue('72.5'), { kind: 'score', score: 72.5, status: 'normal' });
  assert.deepEqual(parseGradeValue('{"value": 3}'), { kind: 'score', score: 3, status: 'normal' });
  assert.deepEqual(parseGradeValue('{"score":0,"status":"missing"}'), { kind: 'score', score: 0, status: 'missing' });
  assert.deepEqual(parseGradeValue('{"status":"excused"}'), { kind: 'excused' });
  assert.deepEqual([null, '', 'null', '{}'].map((x) => parseGradeValue(x).kind), ['empty', 'empty', 'empty', 'empty']);
  assert.deepEqual(['abc', -1, '[1]'].map((x) => parseGradeValue(x).kind), ['invalid', 'invalid', 'invalid']);
  assert.deepEqual([['exam', ''], ['UTS', ''], ['', 'attendance'], ['', 'assignment'], ['', ''], ['zzz', '']].map(([k, s]) => mapColumnKind(k, s).kind), ['exam', 'exam', 'attendance', 'assignment', 'manual', 'manual']);
  assert.equal(mapColumnKind('zzz', '').known, false);
  const now = new Date('2026-06-01T00:00:00Z');
  const past = new Date('2026-05-01T00:00:00Z');
  const future = new Date('2026-07-01T00:00:00Z');
  assert.equal(mapLiveStatus('live', past, now).status, 'completed', 'a past class is never live');
  assert.equal(mapLiveStatus('live', future, now).status, 'scheduled', 'a future class is never live either');
  assert.equal(mapLiveStatus('live', future, now).wasLive, true);
  assert.equal(mapLiveStatus('scheduled', past, now).status, 'completed');
  assert.equal(mapLiveStatus('scheduled', future, now).status, 'scheduled');
  assert.equal(mapLiveStatus('cancelled', future, now).status, 'cancelled');
  assert.equal(mapLiveStatus('draft', past, now).status, 'draft');
  assert.equal(mapLiveStatus('completed', future, now).status, 'completed');
  assert.equal(mapLiveStatus('what', future, now).known, false);
  assert.deepEqual(toWibHm(new Date('2026-03-02T02:00:00Z')), { date: '2026-03-02', time: '09:00' });
  assert.deepEqual(toWibHm(new Date('2026-03-02T17:30:00Z')), { date: '2026-03-03', time: '00:30' });
});

test('section mapping: weekly plan keeps one entry per week, class rows are merged and counted, true duplicates still skip', async () => {
  await reset();
  const base = await runImport({ snapshotPath: snapshot3, commit: true });
  assert.equal(base.ok, true);
  assert.deepEqual(asCounts(t(base, 'class_sessions').skipped).duplicate_week_in_course, 4, 'stage 2 alone still reports every same-week row as a duplicate');

  await reset();
  const r = await runImport({ snapshotPath: snapshot3, commit: true, stages: [...STAGE1, 'sectionmap'] });
  assert.equal(r.ok, true);
  const p = t(r, 'class_sessions');
  assert.equal(p.read, 13);
  assert.equal(p.inserted, 7);
  assert.deepEqual(asCounts(p.skipped).duplicate_week_in_course, 2, 'only rows of the same class (or no class) stay duplicates');
  assert.deepEqual(p.skipped.duplicate_week_in_course.ids.sort(), ['csW16C', 'csW2dup']);
  assert.equal(asCounts(p.notes).section_row_merged_into_week, 2);
  assert.equal(asCounts(p.notes).section_row_date_differs_kept_first, 1);
  const [crs] = await getDb().select().from(courses).where(eq(courses.id, 'v1-crs1'));
  const plan = crs.sections as Array<Record<string, unknown>>;
  assert.deepEqual(plan.map((x) => x.id), ['v1-csW1', 'v1-csW2', 'v1-csNoDate', 'v1-csW8', 'v1-csW9', 'v1-csW16'], 'unchanged shape: one entry per week');
  assert.equal(plan.filter((x) => x.week === 1).length, 1);
  assert.equal((plan.find((x) => x.week === 1) as Record<string, unknown>).topic, 'Pengantar', 'the first row of the week wins');
  assert.equal(JSON.stringify(plan).includes('kelas B'), false, 'class specific text is dropped');
});

test('section mapping: attendance sessions get their class, a merged legacy session is split, re-runs change nothing', async () => {
  await reset();
  const legacy = await runImport({ snapshotPath: snapshot3, commit: true });
  assert.equal(legacy.ok, true);
  const legacySessions = await getDb().select().from(attendanceSessions).orderBy(attendanceSessions.id);
  assert.deepEqual(legacySessions.map((x) => [x.id, x.sectionId]), [
    ['v1-att-crs1-2026-03-02', null],
    ['v1-att-crs1-2026-03-09', null],
    ['v1-att-crs2-2026-03-03', null],
  ]);

  // dry run first: it reports the work and writes nothing
  const before = await dump();
  const dry = await runImport({ snapshotPath: snapshot3, stages: ['sectionmap'] });
  assert.equal(dry.mode, 'dry-run');
  assert.equal(dry.ok, true);
  assert.equal(await dump(), before, 'dry run rolls back');
  assert.ok(dry.comparison.every((c) => c.ok));

  const run = await runImport({ snapshotPath: snapshot3, commit: true, stages: ['sectionmap'] });
  assert.equal(run.ok, true);
  const sess = t(run, 'attendance (distinct course+date)');
  const rec = t(run, 'attendance');
  assert.deepEqual([sess.read, sess.inserted, sess.updated, sess.unchanged], [4, 2, 1, 1]);
  assert.deepEqual([rec.read, rec.inserted, rec.updated, rec.unchanged], [14, 0, 3, 2], 'three records move out of the merged session');
  assert.equal(sess.notes.legacy_merged_session_removed.count, 1);
  assert.equal(rec.notes.record_moved_to_class_session.count, 3);
  assert.equal(rec.notes.section_unmatched_left_whole_course, undefined);
  assert.equal(run.stages.join(','), 'sectionmap');
  assert.ok(!run.unmappedFields.find((u) => u.table === 'attendance')!.fields.some((f) => f.field === 'section'), 'attendance.section is mapped now');

  const sessions = await getDb().select().from(attendanceSessions).orderBy(attendanceSessions.id);
  assert.deepEqual(sessions.map((x) => [x.id, x.date, x.sectionId]), [
    ['v1-att-crs1-2026-03-02-v1-secA', '2026-03-02', 'v1-secA'],
    ['v1-att-crs1-2026-03-02-v1-secB', '2026-03-02', 'v1-secB'],
    ['v1-att-crs1-2026-03-09', '2026-03-09', 'v1-secA'],
    ['v1-att-crs2-2026-03-03', '2026-03-03', null],
  ]);
  const records = await getDb().select().from(attendanceRecords).orderBy(attendanceRecords.id);
  assert.deepEqual(records.map((x) => [x.id, x.sessionId, x.status]), [
    ['v1-att-crs1-2026-03-02-v1-secA-v1-stud2', 'v1-att-crs1-2026-03-02-v1-secA', 'excused'],
    ['v1-att-crs1-2026-03-02-v1-secA-v1-stud5', 'v1-att-crs1-2026-03-02-v1-secA', 'absent'],
    ['v1-att-crs1-2026-03-02-v1-secB-v1-stud1', 'v1-att-crs1-2026-03-02-v1-secB', 'late'],
    ['v1-att-crs1-2026-03-09-v1-stud1', 'v1-att-crs1-2026-03-09', 'excused'],
    ['v1-att-crs2-2026-03-03-v1-stud1', 'v1-att-crs2-2026-03-03', 'present'],
  ]);

  // idempotent, and a class somebody set in v2 is never changed
  const after = await dump();
  assert.equal(noChange(await runImport({ snapshotPath: snapshot3, commit: true, stages: ['sectionmap'] })), true);
  assert.equal(await dump(), after);
  await getDb().update(attendanceSessions).set({ sectionId: 'v1-secB' }).where(eq(attendanceSessions.id, 'v1-att-crs1-2026-03-09'));
  assert.equal(noChange(await runImport({ snapshotPath: snapshot3, commit: true, stages: ['sectionmap'] })), true);
  assert.equal((await getDb().select().from(attendanceSessions).where(eq(attendanceSessions.id, 'v1-att-crs1-2026-03-09')))[0].sectionId, 'v1-secB');

  // plain stage 2 after the mapping must not put a merged whole-course session back next to the class sessions
  await getDb().update(attendanceSessions).set({ sectionId: 'v1-secA' }).where(eq(attendanceSessions.id, 'v1-att-crs1-2026-03-09'));
  const again2 = await runImport({ snapshotPath: snapshot3, commit: true });
  assert.equal(again2.ok, true);
  assert.equal(noChange(again2), true);
  assert.equal(t(again2, 'attendance (distinct course+date)').notes.day_already_split_by_class_mapping.count, 1);
  assert.equal((await getDb().select().from(attendanceSessions)).length, 4);
  assert.equal((await getDb().select().from(attendanceRecords)).length, 5);

  // a fresh import of stages 1 to 3 ends in the same attendance data as stage 2 followed by the mapping
  await reset();
  const fresh = await runImport({ snapshotPath: snapshot3, commit: true, stages: ['1', '2', '3'].flatMap((x) => parseStageList([x]).stages) });
  assert.equal(fresh.ok, true);
  assert.equal(t(fresh, 'attendance').inserted, 5);
  const freshSessions = await getDb().select().from(attendanceSessions).orderBy(attendanceSessions.id);
  assert.deepEqual(freshSessions.map((x) => [x.id, x.sectionId]), sessions.map((x) => [x.id, x.id === 'v1-att-crs1-2026-03-09' ? 'v1-secA' : x.sectionId]));
});

test('section mapping: a legacy session that still holds v2 records is kept, and an unknown class stays whole course', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot3, commit: true });
  const now = new Date();
  await getDb().insert(attendanceRecords).values({ id: 'v2-extra', sessionId: 'v1-att-crs1-2026-03-02', studentId: 'v1-stud6', status: 'present', createdAt: now, updatedAt: now });
  const run = await runImport({ snapshotPath: snapshot3, commit: true, stages: ['sectionmap'] });
  assert.equal(run.ok, true, 'the kept legacy session still counts as present');
  assert.equal(t(run, 'attendance (distinct course+date)').notes.legacy_merged_session_kept_has_other_records.count, 1);
  assert.equal((await getDb().select().from(attendanceSessions).where(eq(attendanceSessions.id, 'v1-att-crs1-2026-03-02'))).length, 1);
  assert.equal((await getDb().select().from(attendanceRecords).where(eq(attendanceRecords.id, 'v2-extra'))).length, 1);
  // second run: still nothing to do
  assert.equal(noChange(await runImport({ snapshotPath: snapshot3, commit: true, stages: ['sectionmap'] })), true);
});

test('gradebook: components and entries import unpublished, linked to assignments and attendance, with counted losses', async () => {
  await reset();
  const dryFirst = await runImport({ snapshotPath: snapshot, stages: [...STAGE1, ...STAGE2, 'gradebook'] });
  assert.equal(dryFirst.ok, true);
  const dryBefore = await dump();
  assert.equal((await getDb().select().from(gradebookColumns)).length, 0);

  const report = await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1, ...STAGE2, 'gradebook'] });
  assert.equal(report.ok, true);
  assert.notEqual(await dump(), dryBefore);
  const c = t(report, 'grade_components');
  assert.deepEqual([c.read, c.inserted, c.skippedTotal], [8, 6, 2]);
  assert.deepEqual(c.skipped.missing_name.ids, ['gc5']);
  assert.deepEqual(c.skipped.course_not_imported.ids, ['gc6']);
  assert.equal(c.notes.second_component_for_same_source_kept_manual.count, 1);
  assert.equal(c.notes.assignment_link_unresolved_kept_manual.count, 1);
  assert.equal(c.notes.kind_unknown_mapped_to_manual.count, 1);
  assert.equal(c.notes.max_score_defaulted_to_100.count, 2, 'gc7 and gc8 have no maximum');
  assert.equal(c.notes.component_published_in_v1_left_unpublished.count, 1);
  assert.equal(c.notes.attendance_credit_fractions_no_v2_field, undefined, 'the attendance column keeps v2 semantics; nothing to count there');

  const cols = Object.fromEntries((await getDb().select().from(gradebookColumns)).map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(cols).sort(), ['v1-gc1', 'v1-gc2', 'v1-gc3', 'v1-gc4', 'v1-gc7', 'v1-gc8']);
  assert.ok(Object.values(cols).every((x) => x.published === false && x.locked === false), 'nothing is released to students');
  assert.deepEqual(
    [cols['v1-gc1'].sourceType, cols['v1-gc1'].sourceId, cols['v1-gc1'].kind, cols['v1-gc1'].componentCode, cols['v1-gc1'].weight, cols['v1-gc1'].maxPoints],
    ['manual', null, 'exam', 'UTS', 40, 100]
  );
  assert.deepEqual([cols['v1-gc2'].sourceType, cols['v1-gc2'].sourceId, cols['v1-gc2'].kind, cols['v1-gc2'].maxPoints], ['assignment', 'v1-asg1', 'assignment', 50]);
  assert.deepEqual([cols['v1-gc3'].sourceType, cols['v1-gc3'].sourceId], ['manual', null], 'a second component for the same assignment would double count if it were linked');
  assert.deepEqual([cols['v1-gc4'].sourceType, cols['v1-gc4'].sourceId, cols['v1-gc4'].kind, cols['v1-gc4'].attendanceCredit], ['attendance', '__attendance__', 'attendance', 0]);
  assert.deepEqual([cols['v1-gc7'].kind, cols['v1-gc7'].maxPoints, cols['v1-gc7'].bonusMax], ['manual', 100, 5]);
  assert.deepEqual((await listGradebookColumnsForCourses(['v1-crs1'], { publishedOnly: true })).map((x) => x.id), [], 'students see no imported column');
  assert.equal((await getDb().select().from(gradeReleases)).length, 0, 'no release is logged');
  assert.ok((await getDb().select().from(submissions)).every((x) => x.released === false));

  const e = t(report, 'grade_entries');
  assert.deepEqual([e.read, e.inserted, e.skippedTotal], [12, 6, 6]);
  assert.deepEqual(asCounts(e.skipped), { value_empty: 1, student_not_imported: 2, value_unparsable: 1, component_not_imported: 2 });
  assert.deepEqual(e.skipped.value_unparsable.ids, ['ge8']);
  assert.equal(e.notes.score_above_column_max.count, 1);
  const entries = Object.fromEntries((await getDb().select().from(gradebookEntries)).map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(entries).sort(), ['v1-ge1', 'v1-ge10', 'v1-ge13', 'v1-ge2', 'v1-ge6', 'v1-ge7']);
  assert.deepEqual([entries['v1-ge1'].columnId, entries['v1-ge1'].studentId, entries['v1-ge1'].score, entries['v1-ge1'].status], ['v1-gc1', 'v1-stud1', 85, 'normal']);
  assert.deepEqual([entries['v1-ge2'].score, entries['v1-ge2'].note, entries['v1-ge2'].updatedByName, entries['v1-ge2'].updatedById], [70.5, 'catatan nilai', 'v1 import', null]);
  assert.deepEqual([entries['v1-ge7'].score, entries['v1-ge7'].status], [null, 'excused']);
  assert.deepEqual([entries['v1-ge10'].score, entries['v1-ge10'].status], [0, 'missing']);
  assert.equal(entries['v1-ge13'].score, 130);
  const unmapped = Object.fromEntries(report.unmappedFields.find((u) => u.table === 'grade_components')!.fields.map((f) => [f.field, f.rows]));
  assert.deepEqual(unmapped, { description: 1, revision: 1, attendanceLateCredit: 1, status: 1 });
  const flat = Object.fromEntries(report.notImported.flatMap((g) => g.tables.map((x) => [x.table, x.rows])));
  assert.equal(flat.grade_components, undefined);
  assert.equal(flat.grade_entries, undefined);
  assert.deepEqual([flat.grade_overrides, flat.grade_publications, flat.grade_releases], [1, 1, 1]);
});

test('gradebook: idempotent, v2 edits and published columns survive, an existing v2 column for the assignment is respected', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1, ...STAGE2] });
  const stages = ['gradebook'] as const;
  const first = await runImport({ snapshotPath: snapshot, commit: true, stages: [...stages] });
  assert.equal(first.ok, true);
  const after = await dump();
  const second = await runImport({ snapshotPath: snapshot, commit: true, stages: [...stages] });
  assert.equal(second.ok, true);
  assert.equal(noChange(second), true);
  assert.equal(t(second, 'grade_components').unchanged, 6);
  assert.equal(t(second, 'grade_entries').unchanged, 6);
  assert.equal(await dump(), after);

  const db = getDb();
  await db.update(gradebookColumns).set({ title: 'Renamed', published: true, maxPoints: 20 }).where(eq(gradebookColumns.id, 'v1-gc1'));
  await db.update(gradebookEntries).set({ score: 10 }).where(eq(gradebookEntries.id, 'v1-ge1'));
  assert.equal(noChange(await runImport({ snapshotPath: snapshot, commit: true, stages: [...stages] })), true);
  const [col] = await db.select().from(gradebookColumns).where(eq(gradebookColumns.id, 'v1-gc1'));
  assert.deepEqual([col.title, col.published, col.maxPoints], ['Renamed', true, 20]);
  assert.equal((await db.select().from(gradebookEntries).where(eq(gradebookEntries.id, 'v1-ge1')))[0].score, 10);

  // v2 already persisted a column for that assignment: v1 does not add a second one
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1, ...STAGE2] });
  const now = new Date();
  await db.insert(gradebookColumns).values({ id: 'gbcol-own', courseId: 'v1-crs1', sourceType: 'assignment', sourceId: 'v1-asg1', title: 'Own', kind: 'assignment', maxPoints: 100, createdAt: now, updatedAt: now });
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: [...stages] });
  assert.equal(run.ok, true);
  assert.deepEqual(t(run, 'grade_components').skipped.column_exists_for_source_in_v2.ids, ['gc2', 'gc3']);
  assert.equal(t(run, 'grade_entries').skipped.component_not_imported.count, 3, 'entries of the skipped component follow it (plus the two with unknown components)');
  assert.equal((await db.select().from(gradebookColumns).where(eq(gradebookColumns.sourceId, 'v1-asg1'))).length, 1);
});

test('gradebook without its assignments: the link is dropped, the column stays manual', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1] });
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: ['gradebook'] });
  assert.equal(run.ok, true);
  assert.equal(t(run, 'grade_components').notes.assignment_link_unresolved_kept_manual.count, 3, 'gc2, gc3 and gc8');
  const [gc2] = await getDb().select().from(gradebookColumns).where(eq(gradebookColumns.id, 'v1-gc2'));
  assert.deepEqual([gc2.sourceType, gc2.sourceId], ['manual', null]);
});

test('live classes: past classes are completed, nothing is live, class and week are mapped, only check-ins become attempts', async () => {
  await reset();
  const before = await dump();
  const stages = [...STAGE1, ...STAGE2, 'live'] as const;
  const dry = await runImport({ snapshotPath: snapshot, stages: [...stages] });
  assert.equal(dry.ok, true);
  assert.equal(await dump(), before);

  const report = await runImport({ snapshotPath: snapshot, commit: true, stages: [...stages] });
  assert.equal(report.ok, true);
  const s = t(report, 'scheduled_classes');
  assert.deepEqual([s.read, s.inserted, s.skippedTotal], [7, 5, 2]);
  assert.deepEqual(s.skipped.course_not_imported.ids, ['sc4']);
  assert.deepEqual(s.skipped.starts_at_missing_or_invalid.ids, ['sc5']);
  assert.equal(s.notes.live_status_imported_as_scheduled.count, 1);
  assert.equal(s.notes.release_flag_ignored_class_not_completed.count, 1);
  assert.equal(s.notes.results_released_per_v1_flag.count, 1);
  assert.equal(s.notes.status_unknown_mapped_by_time.count, 1);
  assert.equal(s.notes.duration_clamped_to_v2_range.count, 1);
  assert.equal(s.notes.duration_defaulted_to_60.count, 1);
  assert.equal(s.notes.section_unmatched_left_whole_course.count, 1);

  const rows = Object.fromEntries((await getDb().select().from(liveSessions)).map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(rows).sort(), ['v1-sc1', 'v1-sc2', 'v1-sc3', 'v1-sc6', 'v1-sc7']);
  assert.ok(Object.values(rows).every((x) => x.status !== 'live' && x.joinWindowOpen === false), 'an import never opens check-in');
  const sc1 = rows['v1-sc1'];
  assert.deepEqual([sc1.status, sc1.scheduledDate, sc1.startTime, sc1.durationMinutes, sc1.rpsWeek, sc1.sectionId], ['completed', '2026-03-02', '09:00', 100, 1, 'v1-secA']);
  assert.equal(sc1.endsAt.toISOString(), '2026-03-02T03:40:00.000Z');
  assert.equal(sc1.joinUntil.toISOString(), '2026-03-02T02:15:00.000Z');
  assert.ok(sc1.resultsReleasedAt, 'v1 released the results of a completed class');
  assert.equal(sc1.joinWindowLabel, 'Check-in until 15 min after 09:00');
  assert.deepEqual(sc1.activities, [{ id: 'v1-sa1', title: 'Kuis awal', plannedMinutes: 10 }, { id: 'v1-sa2', title: 'Activity 2' }]);
  const els = sc1.elements as Array<Record<string, unknown>>;
  assert.deepEqual(els.map((x) => [x.activityId, x.type, x.title, x.points]), [['v1-sa1', 'text', 'Kuis awal', 0], ['v1-sa2', 'text', 'Activity 2', 0]]);
  assert.deepEqual([rows['v1-sc2'].status, rows['v1-sc2'].scheduledDate, rows['v1-sc2'].resultsReleasedAt, rows['v1-sc2'].sectionId], ['scheduled', '2099-01-01', null, 'v1-secB'], 'a future v1 "live" class is scheduled; section "b" matches "Kelas B"');
  assert.deepEqual([rows['v1-sc3'].status, rows['v1-sc3'].title, rows['v1-sc3'].durationMinutes, rows['v1-sc3'].sectionId], ['cancelled', 'Live class 2026-03-09', 60, 'v1-secA']);
  assert.deepEqual([rows['v1-sc6'].status, rows['v1-sc6'].durationMinutes, rows['v1-sc6'].sectionId, rows['v1-sc6'].courseId], ['completed', 240, null, 'v1-crs2']);
  assert.equal(rows['v1-sc7'].status, 'draft');
  const formatted = await getLiveSessionByIdFormatted('v1-sc1');
  assert.equal(formatted?.joinWindowOpen, false);
  assert.equal(formatted?.classWindowOpen, false);

  const a = t(report, 'scheduled_class_activities');
  assert.deepEqual([a.read, a.inserted, a.skippedTotal], [4, 2, 2]);
  assert.deepEqual(a.skipped.class_missing_in_v1.ids, ['sa3']);
  assert.equal(a.skipped.class_not_imported.count, 1);
  const p = t(report, 'scheduled_class_participants');
  assert.deepEqual([p.read, p.inserted, p.skippedTotal], [9, 3, 6]);
  assert.deepEqual(asCounts(p.skipped), { duplicate_student_in_class: 1, not_checked_in: 1, student_not_imported: 1, class_not_imported: 1, student_not_enrolled: 1, student_unresolved: 1 });
  const attempts = Object.fromEntries((await getDb().select().from(liveAttempts)).map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(attempts).sort(), ['v1-sp1', 'v1-sp2', 'v1-sp3b']);
  assert.deepEqual([attempts['v1-sp1'].sessionId, attempts['v1-sp1'].studentId, attempts['v1-sp1'].checkedInAt, attempts['v1-sp1'].lastSavedAt], ['v1-sc1', 'v1-stud1', '2026-03-02T02:05:00.000Z', '2026-03-02T03:30:00.000Z']);
  assert.equal(attempts['v1-sp2'].studentId, 'v1-stud2', 'resolved through the roster NIM');
  assert.equal(attempts['v1-sp2'].lastSavedAt, '2026-03-02T02:06:00.000Z');
  assert.equal(attempts['v1-sp3b'].checkedInAt, '2026-03-09T02:05:00.000Z', 'the earliest check-in of a student wins');
  assert.ok(Object.values(attempts).every((x) => x.submittedAt === null && x.score === null && x.feedback === null && x.gradedAt === null && Object.keys(x.answers as object).length === 0), 'no answers or scores are invented');

  const unmapped = Object.fromEntries(report.unmappedFields.find((u) => u.table === 'scheduled_classes')!.fields.map((f) => [f.field, f.rows]));
  assert.deepEqual(unmapped, { instructions: 1, lateAfterMin: 1, revision: 1 });
  const actUnmapped = Object.fromEntries(report.unmappedFields.find((u) => u.table === 'scheduled_class_activities')!.fields.map((f) => [f.field, f.rows]));
  assert.deepEqual(actUnmapped, { kind: 1, required: 1, snapshot: 1, materials: 1 });
  const flat = Object.fromEntries(report.notImported.flatMap((g) => g.tables.map((x) => [x.table, x.rows])));
  assert.equal(flat.scheduled_classes, undefined);
  assert.deepEqual(
    [flat.scheduled_activity_attempts, flat.scheduled_assessments, flat.scheduled_class_events, flat.scheduled_grading_settings],
    [1, 1, 1, 1]
  );
  assert.deepEqual(report.comparison.filter((x) => x.label.startsWith('live_')).map((x) => [x.label, x.actualInTarget, x.ok]), [['live_sessions', 5, true], ['live_attempts', 3, true]]);
});

test('live classes: idempotent, only an empty class or week is filled, v2 edits survive', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1, ...STAGE2] });
  const first = await runImport({ snapshotPath: snapshot, commit: true, stages: ['live'] });
  assert.equal(first.ok, true);
  const after = await dump();
  const second = await runImport({ snapshotPath: snapshot, commit: true, stages: ['live'] });
  assert.equal(noChange(second), true);
  assert.equal(t(second, 'scheduled_classes').unchanged, 5);
  assert.equal(t(second, 'scheduled_class_participants').unchanged, 3);
  assert.equal(await dump(), after);

  const db = getDb();
  await db.update(liveSessions).set({ title: 'Edited in v2', status: 'live', sectionId: null, rpsWeek: null }).where(eq(liveSessions.id, 'v1-sc1'));
  await db.update(liveSessions).set({ sectionId: 'v1-secA' }).where(eq(liveSessions.id, 'v1-sc2'));
  const third = await runImport({ snapshotPath: snapshot, commit: true, stages: ['live'] });
  assert.equal(t(third, 'scheduled_classes').updated, 1);
  const [one] = await db.select().from(liveSessions).where(eq(liveSessions.id, 'v1-sc1'));
  assert.deepEqual([one.title, one.status, one.sectionId, one.rpsWeek], ['Edited in v2', 'live', 'v1-secA', 1]);
  assert.equal((await db.select().from(liveSessions).where(eq(liveSessions.id, 'v1-sc2')))[0].sectionId, 'v1-secA', 'a class set in v2 is not changed');
});

test('stage 3 rows follow their dependencies: no courses means nothing is imported', async () => {
  await reset();
  const run = await runImport({ snapshotPath: snapshot3, commit: true, stages: ['3'].flatMap((x) => parseStageList([x]).stages) });
  assert.equal(run.ok, true);
  assert.equal(t(run, 'grade_components').inserted, 0);
  assert.equal(t(run, 'grade_components').skipped.course_not_imported.count, 8);
  assert.equal(t(run, 'scheduled_classes').skipped.course_not_imported.count, 7);
  assert.equal((await getDb().select().from(liveSessions)).length, 0);
  assert.equal((await getDb().select().from(gradebookColumns)).length, 0);
  assert.equal((await getDb().select().from(attendanceSessions)).length, 0);
});

test('a failing stage 3 row is recorded by v1 id and rolls everything back by default', async () => {
  await reset();
  await getDb().execute(sql`ALTER TABLE gradebook_columns ADD CONSTRAINT zz_test_block3 CHECK (title <> 'Bonus')`);
  try {
    const blocked = await runImport({ snapshotPath: snapshot, commit: true, stages: [...STAGE1, ...STAGE2, 'gradebook', 'live'] });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.committed, false);
    assert.deepEqual(t(blocked, 'grade_components').failed.map((f) => f.id), ['gc7']);
    assert.match(t(blocked, 'grade_components').failed[0].reason, /^db_error_/);
    assert.equal(blocked.stageFailures.gradebook, 1);
    assert.equal((await getDb().select().from(liveSessions)).length, 0);
    assert.equal((await getDb().select().from(courses)).length, 0);
    assert.ok(!renderReport(blocked).includes('Bonus'));
  } finally {
    await getDb().execute(sql`ALTER TABLE gradebook_columns DROP CONSTRAINT IF EXISTS zz_test_block3`);
  }
});

test('stage 3 report text contains only ids, counts and reason codes', async () => {
  await reset();
  await seedExistingV2User();
  const text = renderReport(await runImport({ snapshotPath: snapshot3, commit: true, stages: ['1', '2', '3'].flatMap((x) => parseStageList([x]).stages) }));
  assert.match(text, /stage: sectionmap/);
  assert.match(text, /stage: gradebook/);
  assert.match(text, /stage: live/);
  assert.match(text, /grade_components -> gradebook_columns: read 8, inserted 6/);
  assert.match(text, /scheduled_classes -> live_sessions: read 7, inserted 5/);
  assert.match(text, /RESULT: OK/);
  const banned =
    /example\.test|laraslernen|S000\d|\$2[aby]\$|siti|budi|aminah|tanpa|pengantar|pokok bahasan|kelas (pembuka|mendatang|b\b)|kuis awal|catatan|bawa laptop|panjang|tugas (satu|dua)|linked ghost|verwaist|future draft|no start|course not imported|ujian|https?:/i;
  const hit = text.match(banned);
  assert.equal(hit, null, `report leaked: ${hit?.[0]}`);
});

test('CLI: stage 3 by number, dry-run by default, second commit changes nothing', () => {
  const cwd = path.resolve(import.meta.dirname, '../..');
  const pg = path.join(dir, 'cli-pg3');
  const run = (args: string[]) =>
    spawnSync('npx', ['tsx', 'scripts/import-v1/run.ts', ...args], {
      cwd,
      env: { ...process.env, NODE_ENV: 'test', PGLITE_DATA_DIR: pg, DATABASE_URL: '' },
      encoding: 'utf8',
      timeout: 180_000,
    });
  const dry = run(['--snapshot', snapshot3, '--stages', '1,2,3']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /dry-run \(rolled back/);
  assert.match(dry.stdout, /stages: users, courses, sections, enrollments, weeklyplan, assignments, submissions, attendance, sectionmap, gradebook, live/);
  const live = run(['--snapshot', snapshot3, '--stages', '1,2,3', '--commit']);
  assert.equal(live.status, 0, live.stderr);
  assert.match(live.stdout, /COMMITTED/);
  assert.match(live.stdout, /scheduled_classes -> live_sessions: read 7, inserted 5/);
  const again = run(['--snapshot', snapshot3, '--stages', '3', '--commit']);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /stages: sectionmap, gradebook, live/);
  assert.doesNotMatch(again.stdout, /inserted [1-9]/);
  assert.doesNotMatch(again.stdout, /updated [1-9]/);
  assert.match(again.stdout, /RESULT: OK/);
  assert.equal(run(['--snapshot', snapshot3, '--stages', '4']).status, 2);
  // the default run still stops after stage 2
  const def = run(['--snapshot', snapshot3]);
  assert.equal(def.status, 0, def.stderr);
  assert.doesNotMatch(def.stdout, /stage: (gradebook|live|sectionmap)/);
});
