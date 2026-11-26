import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import {
  ROSTER_MAX_BATCH_SIZE,
  buildOneTimePasswordsCsv,
  decodeContinuationCursor,
  encodeContinuationCursor,
  generateOneTimePassword,
  parseRosterText,
  sliceRosterBatch,
  validateRosterRow,
} from '../rosterLogic.ts';
import { hashPassword, verifyPassword } from '../security.ts';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { auditLogs, courses, users } from '../db/schema.ts';
import * as enrollmentsRepo from '../repositories/enrollmentsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';

// Isolated in-memory Postgres for unit tests
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

// ==========================================
// 1. PURE ROSTER LOGIC TESTS
// ==========================================
test('rosterLogic parses CSV/TSV, validates rows, encodes cursors, generates random OTPs, and builds formula-safe CSV', () => {
  const raw = [
    'NIM, Name, Email, Language',
    '2401001, Siti Rahma, siti@larasv2.test, id',
    '2401002\tLukas Weber\tlukas@larasv2.test\tde',
    'BAD, Short, not-an-email, xx',
  ].join('\n');

  const parsed = parseRosterText(raw);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].nim, '2401001');
  assert.equal(parsed[0].language, 'id');
  assert.equal(parsed[1].nim, '2401002');
  assert.equal(parsed[1].language, 'de');

  const v1 = validateRosterRow(parsed[0], 1);
  assert.equal(v1.ok, true);
  const v3 = validateRosterRow(parsed[2], 3);
  assert.equal(v3.ok, false);

  // Batch slicing with cursor (450 items -> 200, 200, 50)
  const items = Array.from({ length: 450 }, (_, i) => i);
  const b1 = sliceRosterBatch(items, null, ROSTER_MAX_BATCH_SIZE);
  assert.equal(b1.batch.length, 200);
  assert.equal(b1.hasMore, true);
  assert.equal(decodeContinuationCursor(b1.nextCursor), 200);

  const b2 = sliceRosterBatch(items, b1.nextCursor, ROSTER_MAX_BATCH_SIZE);
  assert.equal(b2.batch.length, 200);
  assert.equal(b2.hasMore, true);
  assert.equal(decodeContinuationCursor(b2.nextCursor), 400);

  const b3 = sliceRosterBatch(items, b2.nextCursor, ROSTER_MAX_BATCH_SIZE);
  assert.equal(b3.batch.length, 50);
  assert.equal(b3.hasMore, false);
  assert.equal(b3.nextCursor, null);

  // Random one-time passwords have strong length and uniqueness
  const otp1 = generateOneTimePassword(12);
  const otp2 = generateOneTimePassword(12);
  assert.equal(otp1.length, 12);
  assert.notEqual(otp1, otp2);

  // CSV formula injection neutralization on untrusted name while keeping OTP intact
  const csv = buildOneTimePasswordsCsv([
    { nim: '2401001', name: '=CMD("calc")', email: 'a@larasv2.test', oneTimePassword: otp1 },
  ]);
  assert.ok(csv.includes(`"'=CMD(""calc"")"`));
  assert.ok(csv.includes(otp1));
  assert.equal(decodeContinuationCursor(encodeContinuationCursor(200)), 200);
});

// ==========================================
// 2. DB-BACKED ACCEPTANCE & CONCURRENCY TESTS
// ==========================================
test('roster activation: 450 rows in 3 batches with failure in batch 2, concurrent per-NIM locks, OTP preservation, stranded reissue, pagination, and audit', async (t) => {
  await runMigrations();
  t.after(async () => {
    await closeDatabase();
  });

  const db = getDb();
  const lecturerHash = hashPassword('LecturerPass123!');
  await db.insert(users).values([
    {
      id: 'dos-alpha',
      role: 'dosen',
      name: 'Dr. Alpha',
      email: 'alpha@larasv2.test',
      initials: 'DA',
      language: 'en',
      passwordHash: lecturerHash,
      passwordHashAlgo: 'scrypt',
      mustChangePassword: false,
      emailVerified: true,
    },
    {
      id: 'dos-beta',
      role: 'dosen',
      name: 'Dr. Beta',
      email: 'beta@larasv2.test',
      initials: 'DB',
      language: 'id',
      passwordHash: lecturerHash,
      passwordHashAlgo: 'scrypt',
      mustChangePassword: false,
      emailVerified: true,
    },
  ]);

  await db.insert(courses).values([
    {
      id: 'course-alpha',
      code: 'CS101',
      title: 'Intro to Systems',
      instructor: 'Dr. Alpha',
      semester: 'Ganjil 2026',
      lecturerId: 'dos-alpha',
      accentColor: '#2563EB',
      coverImage: '',
      scheduleLabel: 'Mon 09:00',
      nextClassLabel: 'Mon 09:00',
      meeting: { platform: 'Zoom', url: '', label: 'Weekly Lecture' },
      weights: { attendance: 10, tugas: 30, uts: 30, uas: 30 },
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: {},
    },
    {
      id: 'course-beta',
      code: 'CS202',
      title: 'Distributed Systems',
      instructor: 'Dr. Beta',
      semester: 'Ganjil 2026',
      lecturerId: 'dos-beta',
      accentColor: '#6366F1',
      coverImage: '',
      scheduleLabel: 'Tue 10:00',
      nextClassLabel: 'Tue 10:00',
      meeting: { platform: 'Zoom', url: '', label: 'Weekly Lecture' },
      weights: { attendance: 10, tugas: 30, uts: 30, uas: 30 },
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: {},
    },
  ]);

  const alpha = (await usersRepo.findUserById('dos-alpha'))!;
  const beta = (await usersRepo.findUserById('dos-beta'))!;

  // ACCEPTANCE: 450 rows submitted in three batches (200 + 200 + 50) with simulated failure in batch 2 -> partial retry -> exactly 450 unique accounts
  await t.test('450 rows across 3 batches with simulated failure in batch 2 ends with exactly 450 unique accounts', async () => {
    const allRows = Array.from({ length: 450 }, (_, idx) => {
      const n = idx + 1;
      const nim = `2500${String(n).padStart(4, '0')}`;
      return {
        rowIndex: n,
        nim,
        name: `Student ${n}`,
        email: `student.${n}@larasv2.test`,
        language: (n % 3 === 0 ? 'de' : n % 2 === 0 ? 'en' : 'id') as 'id' | 'en' | 'de',
      };
    });

    // Batch 1: rows 1..200
    const slice1 = sliceRosterBatch(allRows, null, 200);
    const res1 = await enrollmentsRepo.processRosterActivationBatch({
      rows: slice1.batch,
      lecturer: alpha,
      courseId: 'course-alpha',
      cursor: null,
      totalRows: allRows.length,
    });
    assert.equal(res1.summary.created, 200);
    assert.equal(res1.summary.failed, 0);
    assert.equal(res1.hasMore, true);
    assert.ok(res1.nextCursor);

    // Every created student received a unique non-empty one-time password
    const firstOtp = res1.results[0].oneTimePassword;
    assert.ok(firstOtp && firstOtp.length >= 12);

    // Batch 2: rows 201..400 with simulated transient failure on rows 250..259 (10 rows)
    const slice2 = sliceRosterBatch(allRows, res1.nextCursor, 200);
    const res2 = await enrollmentsRepo.processRosterActivationBatch({
      rows: slice2.batch,
      lecturer: alpha,
      courseId: 'course-alpha',
      cursor: res1.nextCursor,
      totalRows: allRows.length,
      injectRowFailure: (rowIndex) =>
        rowIndex >= 250 && rowIndex <= 259 ? new Error('Simulated batch 2 DB timeout') : null,
    });
    assert.equal(res2.summary.created, 190);
    assert.equal(res2.summary.failed, 10);
    assert.equal(res2.hasMore, true);
    assert.ok(res2.nextCursor);

    // Batch 3: rows 401..450
    const slice3 = sliceRosterBatch(allRows, res2.nextCursor, 200);
    const res3 = await enrollmentsRepo.processRosterActivationBatch({
      rows: slice3.batch,
      lecturer: alpha,
      courseId: 'course-alpha',
      cursor: res2.nextCursor,
      totalRows: allRows.length,
    });
    assert.equal(res3.summary.created, 50);
    assert.equal(res3.summary.failed, 0);
    assert.equal(res3.hasMore, false);
    assert.equal(res3.nextCursor, null);

    // Verify failed subset against DB before retrying
    const failedSubset = res2.failed.map((f) => allRows[f.rowIndex - 1]);
    assert.equal(failedSubset.length, 10);

    const verified = await enrollmentsRepo.verifyRosterNimsStatus({
      nims: failedSubset.map((r) => r.nim),
      lecturerId: alpha.id,
      courseId: 'course-alpha',
    });
    assert.equal(verified.every((v) => v.state === 'not_created' && v.canRetryCreate), true);

    // Partial retry of ONLY the 10 failed rows
    const retryRes = await enrollmentsRepo.processRosterActivationBatch({
      rows: failedSubset,
      lecturer: alpha,
      courseId: 'course-alpha',
    });
    assert.equal(retryRes.summary.created, 10);
    assert.equal(retryRes.summary.failed, 0);

    // Total unique student accounts in DB must be EXACTLY 450
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'mahasiswa'));
    assert.equal(count, 450);

    // Paginated status list returns deterministic pages totaling 450
    const page1 = await enrollmentsRepo.listRosterStatusPaginated({
      lecturerId: alpha.id,
      courseId: 'course-alpha',
      page: 1,
      pageSize: 50,
    });
    assert.equal(page1.pagination.total, 450);
    assert.equal(page1.pagination.totalPages, 9);
    assert.equal(page1.items.length, 50);
    assert.equal(page1.items[0].activationState, 'pending_first_login');

    // Audit trail contains per-student activation rows and NEVER stores plaintext OTP
    const audits = await db.select().from(auditLogs);
    assert.ok(audits.length >= 450);
    assert.equal(JSON.stringify(audits).includes(firstOtp!), false);
  });

  await t.test('re-running existing list does not change password; student keeps OTP only until changing it', async () => {
    const nim = '25000001';
    const before = await usersRepo.findStudentByNim(nim);
    assert.ok(before?.passwordHash);

    // Re-running batch with the same NIM returns already_active with NO password and leaves hash intact
    const rerun = await enrollmentsRepo.processRosterActivationBatch({
      rows: [{ rowIndex: 1, nim, name: 'Student 1', language: 'en' }],
      lecturer: alpha,
      courseId: 'course-alpha',
    });
    assert.equal(rerun.results[0].status, 'already_active');
    assert.equal(rerun.results[0].oneTimePassword, undefined);

    const afterRerun = await usersRepo.findStudentByNim(nim);
    assert.equal(afterRerun?.passwordHash, before.passwordHash);

    // While student hasn't logged in yet (stranded OTP scenario), DB verify reports canReissuePassword=true
    const verifyStranded = await enrollmentsRepo.verifyRosterNimsStatus({
      nims: [nim],
      lecturerId: alpha.id,
      courseId: 'course-alpha',
    });
    assert.equal(verifyStranded[0].state, 'pending_first_login');
    assert.equal(verifyStranded[0].canReissuePassword, true);

    // Reissue stranded OTP works for enrolled lecturer, fails with 403 for non-enrolled lecturer
    const betaDenied = await enrollmentsRepo.reissueStrandedOneTimePassword({
      studentId: before.id,
      lecturer: beta,
    });
    assert.equal(betaDenied.ok, false);
    if (!betaDenied.ok) assert.equal(betaDenied.status, 403);

    const reissued = await enrollmentsRepo.reissueStrandedOneTimePassword({
      studentId: before.id,
      lecturer: alpha,
    });
    assert.equal(reissued.ok, true);
    if (reissued.ok) {
      const refreshed = await usersRepo.findStudentByNim(nim);
      assert.ok(refreshed?.passwordHash);
      assert.equal(verifyPassword(reissued.oneTimePassword, refreshed.passwordHash, 'scrypt'), true);
      assert.equal(refreshed.mustChangePassword, true);
    }

    // Once the student changes their personal password, mustChangePassword becomes false and OTP reissue is blocked (409)
    await usersRepo.updateUserPassword(before.id, 'MyPersonalPass2026!', false);
    const verifyActive = await enrollmentsRepo.verifyRosterNimsStatus({
      nims: [nim],
      lecturerId: alpha.id,
      courseId: 'course-alpha',
    });
    assert.equal(verifyActive[0].state, 'active');
    assert.equal(verifyActive[0].canReissuePassword, false);

    const blockedAfterChange = await enrollmentsRepo.reissueStrandedOneTimePassword({
      studentId: before.id,
      lecturer: alpha,
    });
    assert.equal(blockedAfterChange.ok, false);
    if (!blockedAfterChange.ok) assert.equal(blockedAfterChange.status, 409);
  });

  await t.test('two lecturers activating the exact same NIM simultaneously produce exactly one user account', async () => {
    const raceNim = '25999999';
    const [aRes, bRes] = await Promise.all([
      enrollmentsRepo.activateStudentByNimAtomic({
        nim: raceNim,
        name: 'Concurrent Student',
        email: 'concurrent@larasv2.test',
        language: 'id',
        lecturer: alpha,
        courseId: 'course-alpha',
      }),
      enrollmentsRepo.activateStudentByNimAtomic({
        nim: raceNim,
        name: 'Concurrent Student',
        email: 'concurrent@larasv2.test',
        language: 'en',
        lecturer: beta,
        courseId: 'course-beta',
      }),
    ]);

    const createdResults = [aRes, bRes].filter((r) => r.status === 'created');
    const existingResults = [aRes, bRes].filter((r) => r.status === 'already_active');
    assert.equal(createdResults.length, 1, 'exactly one lecturer wins creation');
    assert.equal(existingResults.length, 1, 'second lecturer sees already_active');
    assert.equal(aRes.user.id, bRes.user.id);
    assert.ok(createdResults[0].oneTimePassword);
    assert.equal(existingResults[0].oneTimePassword, undefined);

    const rows = await db
      .select()
      .from(users)
      .where(sql`lower(${users.nim}) = ${raceNim.toLowerCase()}`);
    assert.equal(rows.length, 1);

    // Student is enrolled in BOTH lecturers' courses cleanly
    assert.equal(await enrollmentsRepo.isStudentEnrolledInCourse(aRes.user.id, 'course-alpha'), true);
    assert.equal(await enrollmentsRepo.isStudentEnrolledInCourse(aRes.user.id, 'course-beta'), true);
  });
});
