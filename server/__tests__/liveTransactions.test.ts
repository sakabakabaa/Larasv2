import test from 'node:test';
import assert from 'node:assert/strict';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { courses, liveAttempts, liveSessions, users } from '../db/schema.ts';
import * as liveRepo from '../repositories/liveSessionsRepo.ts';
import { parseLiveStart } from '../liveClassTime.ts';

test('submit is idempotent under concurrent calls and late autosave is rejected', async (t) => {
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  await runMigrations();
  t.after(async () => closeDatabase());
  const db = getDb();
  const now = new Date();
  await db.insert(users).values([
    { id: 'transaction-lecturer', role: 'dosen', name: 'Lecturer', email: 'transaction-lecturer@example.test', initials: 'L', passwordHash: 'hash', emailVerified: true },
    { id: 'transaction-student', role: 'mahasiswa', name: 'Student', email: 'transaction-student@example.test', nim: 'T-1', initials: 'S', passwordHash: 'hash', emailVerified: true },
  ]);
  await db.insert(courses).values({ id: 'transaction-course', lecturerId: 'transaction-lecturer', code: 'TRANS', title: 'Transaction', instructor: 'Lecturer', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
  await db.insert(liveSessions).values({
    id: 'transaction-session', courseId: 'transaction-course', title: 'Live',
    scheduledDate: now.toISOString().slice(0, 10), startTime: '00:00', joinWindowLabel: 'Open',
    joinWindowOpen: true, joinUntil: new Date(now.getTime() + 60_000), endsAt: new Date(now.getTime() + 3_600_000),
    status: 'live', elements: [{ id: 'q', type: 'writing', title: 'Q', points: 10 }], versions: [],
  });
  await db.insert(liveAttempts).values({
    id: 'transaction-attempt', sessionId: 'transaction-session', studentId: 'transaction-student',
    checkedInAt: '10:00 AM', lastSavedAt: '10:00 AM', answers: { q: 'answer' }, revision: 1,
  });
  const [first, second] = await Promise.all([
    liveRepo.submitLiveAttemptRecord('transaction-session', 'transaction-student'),
    liveRepo.submitLiveAttemptRecord('transaction-session', 'transaction-student'),
  ]);
  assert.ok(first && !('issue' in first));
  assert.ok(second && !('issue' in second));
  assert.equal(first.revision, 2);
  assert.equal(second.revision, 2);
  assert.equal(second.score, first.score);
  const lateSave = await liveRepo.saveLiveAnswerRecord('transaction-session', 'transaction-student', { q: 'late' }, 2);
  assert.equal(lateSave.final, true);
  assert.deepEqual(lateSave.attempt.answers, { q: 'answer' });
});


test('live class window uses configured timezone and explicit end instant', () => {
  const start = parseLiveStart('2026-11-26', '10:30 AM', 'Asia/Jakarta');
  assert.equal(start?.toISOString(), '2026-11-26T03:30:00.000Z');
  assert.equal(parseLiveStart('2026-02-30', '10:30 AM', 'Asia/Jakarta'), null);
  const session = { endsAt: new Date('2026-11-26T04:30:00.000Z') };
  assert.equal(liveRepo.liveSessionEnded(session, new Date('2026-11-26T04:29:59.999Z')), false);
  assert.equal(liveRepo.liveSessionEnded(session, new Date('2026-11-26T04:30:00.000Z')), true);
});

test('check-in, autosave and submit store real ISO timestamps (not display labels)', async (t) => {
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  await runMigrations();
  t.after(async () => closeDatabase());
  const db = getDb();
  const now = new Date();
  await db.insert(users).values([
    { id: 'iso-lecturer', role: 'dosen', name: 'Lecturer', email: 'iso-lecturer@example.test', initials: 'L', passwordHash: 'hash', emailVerified: true },
    { id: 'iso-student', role: 'mahasiswa', name: 'Student', email: 'iso-student@example.test', nim: 'I-1', initials: 'S', passwordHash: 'hash', emailVerified: true },
  ]);
  await db.insert(courses).values({ id: 'iso-course', lecturerId: 'iso-lecturer', code: 'ISO', title: 'Iso', instructor: 'Lecturer', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
  await db.insert(liveSessions).values({
    id: 'iso-session', courseId: 'iso-course', title: 'Live',
    scheduledDate: now.toISOString().slice(0, 10), startTime: '00:00', joinWindowLabel: 'Open',
    joinWindowOpen: true, joinUntil: new Date(now.getTime() + 60_000), endsAt: new Date(now.getTime() + 3_600_000),
    status: 'live', elements: [{ id: 'q', type: 'writing', title: 'Q', points: 10 }], versions: [],
  });
  const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
  const checkedIn = await liveRepo.checkInLiveAttemptRecord('iso-session', 'iso-student');
  assert.match(checkedIn.checkedInAt, ISO);
  assert.match(checkedIn.lastSavedAt, ISO);
  const saved = await liveRepo.saveLiveAnswerRecord('iso-session', 'iso-student', { q: 'a' }, 0);
  assert.match(saved.attempt.lastSavedAt, ISO);
  const submitted = await liveRepo.submitLiveAttemptRecord('iso-session', 'iso-student');
  assert.ok(submitted && !('issue' in submitted));
  assert.match(String(submitted.submittedAt), ISO);
});
