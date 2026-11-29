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
import { courseSections, courses, enrollments, users } from '../db/schema.ts';
import { verifyUserCredentials } from '../repositories/usersRepo.ts';
import { runImport } from '../../scripts/import-v1/importer.ts';
import { renderReport, type ImportReport } from '../../scripts/import-v1/report.ts';
import { normalizeV1SectionName } from '../../scripts/import-v1/transform.ts';
import { FIXTURE_HASH, FIXTURE_PASSWORD, buildSyntheticV1, insert } from './helpers/v1Fixture.ts';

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
  });
}

test('dry-run does all the work, reports it, and writes nothing', async () => {
  await reset();
  await seedExistingV2User();
  const before = await dump();
  const report = await runImport({ snapshotPath: snapshot });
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
  const report = await runImport({ snapshotPath: snapshot, commit: true });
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
  assert.equal(flat.course_roster, 2);
  assert.equal(flat.roster_audit, 1);
  assert.equal(flat.class_sessions, 1);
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
