/**
 * Test helper: AI grading now requires an approved grading context matrix (or an explicit
 * "rubric only" approval). Tests that exercise /api/ai/draft-evaluation call this first.
 * Imports are dynamic so the helper runs after the test has set its PGlite environment.
 */
export async function approveRubricOnlyForSubmission(submissionId: string): Promise<void> {
  const [{ getDb }, schema, { eq }, matrixRepo] = await Promise.all([
    import('../../db/client.ts'),
    import('../../db/schema.ts'),
    import('drizzle-orm'),
    import('../../repositories/gradingContextMatrixRepo.ts'),
  ]);
  const db = getDb();
  const [submission] = await db
    .select({ courseId: schema.submissions.courseId, assignmentId: schema.submissions.assignmentId })
    .from(schema.submissions)
    .where(eq(schema.submissions.id, submissionId));
  if (!submission) throw new Error(`approveRubricOnlyForSubmission: submission ${submissionId} not found`);
  const [lecturer] = await db
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.courses)
    .innerJoin(schema.users, eq(schema.users.id, schema.courses.lecturerId))
    .where(eq(schema.courses.id, submission.courseId));
  if (!lecturer) throw new Error(`approveRubricOnlyForSubmission: lecturer for ${submission.courseId} not found`);
  await matrixRepo.approveContextMatrix({
    courseId: submission.courseId,
    assignmentId: submission.assignmentId,
    mode: 'rubric_only',
    actor: { id: lecturer.id, name: lecturer.name, role: 'dosen' },
  });
}
