import { and, eq, inArray } from 'drizzle-orm';
import { createHmac } from 'node:crypto';
import { getDb } from './db/client.ts';
import { assignments, attendanceRecords, attendanceSessions, enrollments, liveAttempts, liveSessions, submissions } from './db/schema.ts';

type Cached = { expiresAt: number; value: unknown };
const cache = new Map<string, Cached>();
const TTL_MS = 5 * 60 * 1000;

export async function courseAnalytics(courseId: string, role: string) {
  const key = `${courseId}:${role}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const db = getDb();
  const [attendance, relevantAttendance, sessions, relevantAttempts, assignmentRows, submissionRows, enrollmentRows] = await Promise.all([
    db.select().from(attendanceSessions).where(eq(attendanceSessions.courseId, courseId)),
    db
      .select({ sessionId: attendanceRecords.sessionId, studentId: attendanceRecords.studentId, status: attendanceRecords.status })
      .from(attendanceRecords)
      .where(inArray(attendanceRecords.sessionId, db.select({ id: attendanceSessions.id }).from(attendanceSessions).where(eq(attendanceSessions.courseId, courseId)))),
    db.select().from(liveSessions).where(eq(liveSessions.courseId, courseId)),
    db
      .select({ sessionId: liveAttempts.sessionId, studentId: liveAttempts.studentId, checkedInAt: liveAttempts.checkedInAt })
      .from(liveAttempts)
      .where(inArray(liveAttempts.sessionId, db.select({ id: liveSessions.id }).from(liveSessions).where(eq(liveSessions.courseId, courseId)))),
    db.select().from(assignments).where(eq(assignments.courseId, courseId)),
    db.select().from(submissions).where(eq(submissions.courseId, courseId)),
    db.select().from(enrollments).where(and(eq(enrollments.courseId, courseId), eq(enrollments.status, 'active'))),
  ]);
  const participants = new Set([...relevantAttendance.map((x) => x.studentId), ...relevantAttempts.map((x) => x.studentId)]);
  const scores = submissionRows.flatMap((x) => x.score == null ? [] : [x.score]);
  const errors = new Map<string, number>();
  for (const assignment of assignmentRows) {
    for (const error of (Array.isArray(assignment.commonErrors) ? assignment.commonErrors : [])) {
      const topic = typeof error === 'string' ? error : (error as { title?: string; topic?: string }).topic ?? (error as { title?: string }).title;
      if (topic) errors.set(topic, (errors.get(topic) ?? 0) + 1);
    }
  }
  const totalFeedback = submissionRows.filter((x) => Boolean(x.feedback)).length;
  const value = {
    participationByClass: [
      ...attendance.map((session) => ({ classId: session.id, title: session.title, participants: relevantAttendance.filter((x) => x.sessionId === session.id && x.status !== 'absent').length, enrolled: enrollmentRows.length })),
      ...sessions.map((session) => ({ classId: session.id, title: session.title, participants: relevantAttempts.filter((x) => x.sessionId === session.id && Boolean(x.checkedInAt)).length, enrolled: enrollmentRows.length })),
    ],
    scoreDistribution: { below50: scores.filter((x) => x < 50).length, from50To69: scores.filter((x) => x >= 50 && x < 70).length, from70To89: scores.filter((x) => x >= 70 && x < 90).length, from90: scores.filter((x) => x >= 90).length },
    lateSubmissionRate: submissionRows.length ? submissionRows.filter((x) => x.isLate).length / submissionRows.length : 0,
    topicsStudentsMiss: [...errors].map(([topic, misses]) => ({ topic, misses })).sort((a, b) => b.misses - a.misses),
    feedbackUptake: { feedbackCount: totalFeedback, actedOn: submissionRows.filter((x) => x.feedbackActedOn).length, rate: totalFeedback ? submissionRows.filter((x) => x.feedbackActedOn).length / totalFeedback : 0 },
    participationRate: enrollmentRows.length ? participants.size / enrollmentRows.length : 0,
  };
  cache.set(key, { expiresAt: Date.now() + TTL_MS, value });
  return value;
}

export function clearAnalyticsCache() { cache.clear(); }

function researchKey(): string {
  const key = process.env.RESEARCH_EXPORT_KEY?.trim();
  if (key) return key;
  if (process.env.NODE_ENV === 'production') throw new Error('RESEARCH_EXPORT_KEY is required for research exports.');
  return 'dev-research-key';
}
export function pseudonymizeStudentId(id: string) { return createHmac('sha256', researchKey()).update(`research-v1:${id}`).digest('hex'); }

export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^(?:[\t\r]|[\t\r ]*[=+\-@])/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function researchCsv(rows: Array<{ studentId: string; assignmentId: string; status: string; score: number | null; isLate: boolean; feedbackActedOn: boolean }>) {
  const header = ['student_id', 'assignment_id', 'status', 'score', 'is_late', 'feedback_acted_on'];
  return [header, ...rows.map((r) => [pseudonymizeStudentId(r.studentId), r.assignmentId, r.status, r.score, r.isLate, r.feedbackActedOn])]
    .map((row) => row.map(csvCell).join(',')).join('\r\n');
}
