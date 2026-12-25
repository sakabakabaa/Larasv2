import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

test('graded_by_ai: survives a plain release, clears when the lecturer edits, students never get the AI feedback', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ getDb, runMigrations }, schema, gradesRepo, submissionsRepo] = await Promise.all([
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/gradesRepo.ts'),
    import('../repositories/submissionsRepo.ts'),
  ]);
  await runMigrations();
  const db = getDb();
  const at = new Date('2026-11-01T00:00:00Z');

  await db.insert(schema.users).values([
    { id: 'gba-lec', role: 'dosen', name: 'GBA Lec', email: 'gba-lec@example.test', initials: 'GL' },
    { id: 'gba-s1', role: 'mahasiswa', name: 'GBA Stu 1', email: 'gba-s1@example.test', nim: '66666661', initials: 'S1' },
    { id: 'gba-s2', role: 'mahasiswa', name: 'GBA Stu 2', email: 'gba-s2@example.test', nim: '66666662', initials: 'S2' },
  ]);
  await db.insert(schema.courses).values({
    id: 'gba-course', lecturerId: 'gba-lec', code: 'GBA-1', title: 'GBA', instructor: 'GBA Lec', semester: 'Test',
    coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: [], cplOutcomes: [], cpmkOutcomes: [],
    sections: [], studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
  });
  await db.insert(schema.assignments).values({
    id: 'gba-asg', courseId: 'gba-course', title: 'Essay', category: 'Assignments', dueDate: '2026-12-01', dueTime: '23:59',
    points: 100, publicToken: 'gba-pub-1', published: true, brief: '', instructions: [], rubric: [], attachments: [],
    commonErrors: [], elements: [], versions: [], createdAt: at, updatedAt: at,
  });
  const base = {
    assignmentId: 'gba-asg', courseId: 'gba-course', status: 'graded', score: 80, feedback: 'Imported AI feedback',
    submittedAt: at.toISOString(), revisions: [{ version: 1, submittedAt: at.toISOString(), mode: 'typed', textResponse: 'text' }],
    annotations: [], released: false, gradedByAi: true, createdAt: at, updatedAt: at,
  };
  await db.insert(schema.submissions).values([
    { ...base, id: 'gba-sub-1', studentId: 'gba-s1' },
    { ...base, id: 'gba-sub-2', studentId: 'gba-s2' },
  ]);
  const flag = async (id: string) =>
    (await db.select({ v: schema.submissions.gradedByAi }).from(schema.submissions).where(eq(schema.submissions.id, id)))[0]!.v;

  // Releasing without changing score, rubric or feedback keeps the AI attribution.
  const released = await gradesRepo.gradeSubmissionRecord({
    submissionId: 'gba-sub-1', score: 80, feedback: 'Imported AI feedback', releaseNow: true,
    releasedById: 'gba-lec', releasedByName: 'GBA Lec',
  });
  assert.ok(released);
  assert.equal(await flag('gba-sub-1'), true, 'a plain release keeps gradedByAi');

  // The lecturer changing the feedback takes the grade over.
  await gradesRepo.gradeSubmissionRecord({
    submissionId: 'gba-sub-2', score: 80, feedback: 'My own words', releaseNow: false,
    releasedById: 'gba-lec', releasedByName: 'GBA Lec',
  });
  assert.equal(await flag('gba-sub-2'), false, 'a lecturer edit clears gradedByAi');

  // Score override clears it as well.
  await db.update(schema.submissions).set({ gradedByAi: true }).where(eq(schema.submissions.id, 'gba-sub-2'));
  await gradesRepo.overrideSubmissionGradeRecord({
    submissionId: 'gba-sub-2', overrideScore: 90, reason: 'Re-marked', actorId: 'gba-lec', actorName: 'GBA Lec',
  });
  assert.equal(await flag('gba-sub-2'), false, 'a lecturer override clears gradedByAi');

  const rows = await db.select().from(schema.submissions);
  const [unreleased] = rows.filter((r) => r.id === 'gba-sub-2');
  const [releasedRow] = rows.filter((r) => r.id === 'gba-sub-1');
  // Students get the released score, but neither the AI feedback nor any trace of it.
  const seen = submissionsRepo.mapSubmissionRow(releasedRow!, true);
  assert.deepEqual([seen.score, seen.feedback, seen.aiFeedback, seen.gradedByAi], [80, undefined, undefined, undefined]);
  assert.equal(submissionsRepo.mapSubmissionRow({ ...unreleased!, gradedByAi: true }, true).gradedByAi, undefined);

  // Future AI JSON imports set gradedByAi = true and record LARAS AI in grade history.
  await gradesRepo.gradeSubmissionRecord({
    submissionId: 'gba-sub-2',
    score: 84,
    feedback: 'Re-imported AI draft',
    releaseNow: false,
    releasedById: 'gba-lec',
    releasedByName: 'GBA Lec',
    gradedByAi: true,
  });
  assert.equal(await flag('gba-sub-2'), true, 'AI import sets gradedByAi = true');
  const audits = await db
    .select()
    .from(schema.auditLogs)
    .where(eq(schema.auditLogs.targetId, 'gba-sub-2'));
  const latestImportAudit = audits.find((a) => a.action === 'Imported AI Draft Grade');
  assert.ok(latestImportAudit, 'AI import writes Imported AI Draft Grade audit row');
  assert.equal(latestImportAudit.actorName, 'LARAS AI');
  assert.equal(latestImportAudit.actorRole, 'ai');
});
