import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

test('revision rounds: resubmission archives the full grade, a request grants one attempt, students only see released rounds', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ getDb, runMigrations, closeDatabase }, schema, subsRepo] = await Promise.all([
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/submissionsRepo.ts'),
  ]);
  await runMigrations();
  const db = getDb();

  await db.insert(schema.users).values([
    { id: 'rr-lec', role: 'dosen', name: 'Dr. Rev', email: 'rr-lec@example.test', initials: 'DR' },
    { id: 'rr-stu', role: 'mahasiswa', name: 'Siswa Rev', email: 'rr-stu@example.test', nim: '99001', initials: 'SR' },
  ]);
  await db.insert(schema.courses).values({
    id: 'rr-course',
    lecturerId: 'rr-lec',
    code: 'RR-1',
    title: 'Revision Course',
    instructor: 'Dr. Rev',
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
  await db.insert(schema.enrollments).values({ id: 'rr-enr', courseId: 'rr-course', studentId: 'rr-stu' });
  await db.insert(schema.assignments).values({
    id: 'rr-asg',
    courseId: 'rr-course',
    title: 'TP',
    category: 'Essays',
    dueDate: '',
    dueTime: '',
    points: 100,
    allowedAttempts: 1,
    publicToken: 'rr-token',
    published: true,
    brief: 'Write.',
    instructions: [],
    rubric: [{ id: 'rr-c1', title: 'C1', maxPoints: 100, levels: [] }],
    attachments: [],
    commonErrors: [],
  });

  const submit = (text: string, file?: string) =>
    subsRepo.upsertStudentSubmission({
      assignmentId: 'rr-asg',
      courseId: 'rr-course',
      studentId: 'rr-stu',
      mode: 'typed',
      textResponse: text,
      ...(file ? { attachmentName: 'a.pdf', attachmentStoragePath: file } : {}),
    });

  // Round 1
  const first = await submit('Ich wohne in Bandung seit zwei Jahre.', 'files/round1.pdf');
  assert.equal(first.revisions.length, 1);

  // Not graded yet: a revision cannot be requested.
  await assert.rejects(
    () => subsRepo.requestSubmissionRevision({ submissionId: first.id, note: 'fix', actor: { id: 'rr-lec', name: 'Dr. Rev', role: 'dosen' } }),
    /Grade the submission/
  );

  // The one allowed attempt is used up.
  await assert.rejects(() => submit('again'), /Maximum allowed attempts/);

  // Grade and release round 1 (inline comment included).
  await db
    .update(schema.submissions)
    .set({
      status: 'graded',
      score: 72,
      rubricScores: { 'rr-c1': 72 },
      feedback: 'Gut, aber seit + Dativ.',
      annotations: [{ id: 'a1', quote: 'seit zwei Jahre', comment: 'Dativ: Jahren', severity: 'major', author: 'Dr. Rev', createdAt: 'n' }],
      gradedAt: new Date().toISOString(),
      released: true,
      releasedAt: new Date(),
    })
    .where(eq(schema.submissions.id, first.id));

  // Request a revision: one extra attempt, only one open request at a time.
  const requested = await subsRepo.requestSubmissionRevision({
    submissionId: first.id,
    note: 'Please fix the dative.',
    actor: { id: 'rr-lec', name: 'Dr. Rev', role: 'dosen' },
  });
  assert.equal(requested?.extraAttempts, 1);
  assert.equal(requested?.revisionRequests?.[0].status, 'open');
  await assert.rejects(
    () => subsRepo.requestSubmissionRevision({ submissionId: first.id, note: 'again', actor: { id: 'rr-lec', name: 'Dr. Rev', role: 'dosen' } }),
    /already open/
  );

  // Cancel gives the attempt back; request again.
  const cancelled = await subsRepo.cancelSubmissionRevisionRequest({
    submissionId: first.id,
    requestId: requested!.revisionRequests![0].id,
    actor: { id: 'rr-lec', name: 'Dr. Rev', role: 'dosen' },
  });
  assert.equal(cancelled?.extraAttempts, 0);
  await assert.rejects(() => submit('blocked again'), /Maximum allowed attempts/);
  const again = await subsRepo.requestSubmissionRevision({
    submissionId: first.id,
    note: 'Please fix the dative.',
    actor: { id: 'rr-lec', name: 'Dr. Rev', role: 'dosen' },
  });
  assert.equal(again?.extraAttempts, 1);

  // Round 2: the full round 1 grade (score, rubric, feedback, comments) and its file are archived.
  const second = await submit('Ich wohne in Bandung seit zwei Jahren.', 'files/round2.pdf');
  assert.equal(second.revisions.length, 2);
  assert.deepEqual(second.revisionRequests?.map((r) => r.status), ['cancelled', 'fulfilled']);
  assert.equal(second.revisionRequests?.[1].fulfilledByRevision, 2);
  const r1 = second.revisions[0];
  assert.equal(r1.grade?.score, 72);
  assert.equal(r1.grade?.annotations[0].quote, 'seit zwei Jahre');
  assert.equal(r1.grade?.released, true);
  assert.equal(r1.attachmentStoragePath, 'files/round1.pdf');
  assert.equal(second.revisions[1].attachmentStoragePath, 'files/round2.pdf');
  // Current round starts ungraded.
  assert.equal(second.score, undefined);
  assert.deepEqual(second.annotations, []);

  // A further attempt is blocked again.
  await assert.rejects(() => submit('third'), /Maximum allowed attempts/);

  // Student view: released round 1 stays visible, no storage paths leak.
  const [studentView] = await subsRepo.listSubmissionsForCourses(['rr-course'], { studentId: 'rr-stu' });
  assert.equal(studentView.revisions[0].grade?.score, 72);
  assert.equal(studentView.revisions[0].grade?.annotations.length, 1);
  assert.equal(studentView.revisions[0].attachmentStoragePath, undefined);
  assert.equal(studentView.revisions[1].grade, undefined);

  // If round 1 had not been released, a student would not see its grade.
  await db
    .update(schema.submissions)
    .set({
      revisions: second.revisions.map((r, i) => (i === 0 ? { ...r, grade: { ...r.grade!, released: false } } : r)),
    })
    .where(eq(schema.submissions.id, first.id));
  const [hidden] = await subsRepo.listSubmissionsForCourses(['rr-course'], { studentId: 'rr-stu' });
  assert.equal(hidden.revisions[0].grade, undefined);

  // Archived assignments (and their submissions) disappear from listings.
  await db.update(schema.assignments).set({ archivedAt: new Date() }).where(eq(schema.assignments.id, 'rr-asg'));
  const rest = await subsRepo.listSubmissionsForCourses(['rr-course'], {});
  assert.equal(rest.length, 0);

  await closeDatabase();
});
