// Stage 5 of the one-way LARAS v1 -> Larasv2 import: live class content and results.
//   livecontent  v1 activities (snapshot, materials) -> live_sessions.elements / activities / versions
//   liveresults  v1 scheduled_activity_attempts      -> live_attempts.answers / score / submitted_at
// Needs stage 3 (`live`) in the target, and stage 4 (`libraryfiles`) for the file elements. Mapping lives in liveContent.ts.
// Same rules as stages 1 to 4: deterministic ids, ids/counts/reason codes in the report, one savepoint per row, and v2 wins:
// a session a lecturer edited in v2 and an attempt a student or lecturer changed in v2 are never overwritten.
import { eq, like } from 'drizzle-orm';
import { courseFiles, liveAttempts, liveSessions, users } from '../../server/db/schema.ts';
import type { ActivityElement, ActivityMeta, ActivityVersion } from '../../src/types/lms.ts';
import type { V1Source } from './v1Source.ts';
import { guarded, type Tx } from './dbUtil.ts';
import type { LiveContentSummary, TableReport } from './report.ts';
import { uploadedLabel } from './fileMeta.ts';
import { V1_ID_PREFIX, bool, num, parseJson, parsePbDate, relationId, str, targetId, type Row } from './transform.ts';
import { addCounts, buildSessionPlan, bump, canonical, mapActivityAnswers, sessionScore, type ActivityPlan, type FileLookup, type SessionPlan } from './liveContent.ts';

/** Id of the single version-history entry the import writes. It is how a later run tells "still as imported" from "edited in v2". */
export const IMPORT_VERSION_ID = 'v1-import';

type SessionRow = typeof liveSessions.$inferSelect;

const isStage3Placeholder = (e: ActivityElement): boolean =>
  typeof e.id === 'string' && e.id.endsWith('-el') && e.type === 'text' && (e.bodyText ?? '') === '' && (e.instruction ?? '') === '';

export type ContentState = 'unchanged' | 'fill' | 'regenerate' | 'edited';

/**
 * Can the importer (re)write this session's elements?
 * - already equal to the plan: nothing to do
 * - only the stage 3 placeholders (one empty text element per activity): fill them
 * - every element id starts with `v1-` and the elements/activities still equal the imported version entry: the importer's
 *   own output, regenerate it (new files, a changed mapping)
 * - anything else (a non-`v1-` element, a changed v1 element, an emptied session): a lecturer edited it in v2, leave it
 */
export function classifySession(row: Pick<SessionRow, 'elements' | 'activities' | 'versions'>, plan: Pick<SessionPlan, 'elements' | 'activities'>): ContentState {
  const cur = (Array.isArray(row.elements) ? row.elements : []) as ActivityElement[];
  const curActs = (row.activities ?? null) as ActivityMeta[] | null;
  if (canonical(cur) === canonical(plan.elements) && canonical(curActs ?? []) === canonical(plan.activities)) return 'unchanged';
  if (cur.length === 0 || !cur.every((e) => typeof e?.id === 'string' && e.id.startsWith(V1_ID_PREFIX))) return 'edited';
  if (cur.every(isStage3Placeholder)) return 'fill';
  const entry = ((row.versions ?? []) as ActivityVersion[]).find((v) => v?.id === IMPORT_VERSION_ID);
  if (entry && canonical(entry.elements) === canonical(cur) && canonical(entry.activities ?? []) === canonical(curActs ?? [])) return 'regenerate';
  return 'edited';
}

const instant = (v: unknown): Date | null => parsePbDate(v);
const latest = (dates: Array<Date | null>): Date | null => dates.reduce<Date | null>((m, d) => (d && (!m || d.getTime() > m.getTime()) ? d : m), null);

interface Target {
  answers: Record<string, unknown>;
  revision: number;
  submittedAt: string | null;
  lastSavedAt: Date | null;
  updatedAt: Date | null;
  score: number | null;
  gradedAt: Date | null;
  mapped: number;
  dropped: Record<string, number>;
  scoresAveraged: number;
}

/**
 * livecontent + liveresults. `opts.content` writes elements, `opts.results` writes answers and scores into the check-in rows
 * stage 3 created (an attempt is only filled when its student checked in: v2 has no check-in time to invent).
 */
export async function importLiveContent(
  tx: Tx,
  src: V1Source,
  opts: { content: boolean; results: boolean },
  tContent: TableReport,
  tAttempts: TableReport,
  summary: LiveContentSummary
): Promise<void> {
  const classes = src.scheduledClasses();
  const acts = src.scheduledClassActivities();
  const actsByClass = new Map<string, Row[]>();
  for (const a of acts) {
    const k = relationId(a.class);
    actsByClass.set(k, [...(actsByClass.get(k) ?? []), a]);
  }
  const attemptsByClass = new Map<string, Row[]>();
  // activities where some student wrote a free `text` answer: they keep a writing element (the content run needs this too)
  const activitiesWithText = new Set<string>();
  for (const r of src.scheduledActivityAttempts()) {
    const ans = parseJson(r.answers);
    if (ans && typeof ans === 'object' && typeof (ans as Record<string, unknown>).text === 'string' && ((ans as Record<string, unknown>).text as string).trim()) activitiesWithText.add(relationId(r.activity));
    if (!opts.results) continue;
    const k = relationId(r.class);
    attemptsByClass.set(k, [...(attemptsByClass.get(k) ?? []), r]);
  }
  const settings = src.scheduledGradingSettings();
  const ungradedActivity = new Set<string>();
  const ungradedClass = new Set<string>();
  const gradedActivity = new Set<string>();
  for (const s of settings) {
    const mode = str(s.mode).toLowerCase();
    const act = relationId(s.activity);
    if (act) (mode === 'ungraded' ? ungradedActivity : gradedActivity).add(act);
    else if (mode === 'ungraded') ungradedClass.add(relationId(s.class));
  }

  const sessions = new Map((await tx.select().from(liveSessions).where(like(liveSessions.id, `${V1_ID_PREFIX}%`))).map((s) => [s.id, s]));
  const files = new Map(
    (await tx.select({ id: courseFiles.id, courseId: courseFiles.courseId, name: courseFiles.name, sizeBytes: courseFiles.sizeBytes, trashed: courseFiles.trashed }).from(courseFiles).where(like(courseFiles.id, `${V1_ID_PREFIX}%`))).map((f) => [f.id, f])
  );
  const studentIds = new Set((await tx.select({ id: users.id, role: users.role }).from(users).where(like(users.id, `${V1_ID_PREFIX}%`))).filter((u) => u.role === 'mahasiswa').map((u) => u.id));
  const attemptRows = opts.results
    ? new Map((await tx.select().from(liveAttempts).where(like(liveAttempts.sessionId, `${V1_ID_PREFIX}%`))).map((a) => [`${a.sessionId}\0${a.studentId}`, a]))
    : new Map<string, typeof liveAttempts.$inferSelect>();

  // v1 participant `updated` by the id stage 3 gave the check-in row: part of the "untouched since the import" ceiling
  const participantUpdated = new Map(src.scheduledClassParticipants().map((p) => [targetId(str(p.id)), instant(p.updated)]));
  const handledClasses = new Set<string>();

  for (const cls of classes) {
    const v1Id = str(cls.id);
    const rows = actsByClass.get(v1Id) ?? [];
    const classAttempts = attemptsByClass.get(v1Id) ?? [];
    if (rows.length === 0 && classAttempts.length === 0) continue;
    handledClasses.add(v1Id);
    const sessionId = targetId(v1Id);
    const skipRow = (reason: string, id: string): void => {
      tAttempts.skip(reason, id, false);
      bump(summary.attempts.skipped, reason);
    };
    const skipAttempts = (reason: string): void => {
      for (const r of classAttempts) {
        tAttempts.read += 1;
        skipRow(reason, str(r.id));
      }
    };
    const row = sessions.get(sessionId);
    if (rows.length > 0) {
      tContent.read += 1;
      summary.sessions.considered += 1;
    }
    if (!row) {
      if (rows.length > 0) tContent.skip('session_not_in_target', v1Id);
      skipAttempts('class_not_imported');
      continue;
    }
    if (rows.length === 0) {
      skipAttempts('activity_missing_in_v1');
      continue;
    }

    const v1Course = relationId(cls.course);
    const v2Course = targetId(v1Course);
    const lookup: FileLookup = (fid) => {
      // The first linked course owns `v1-<file id>`, further courses `v1-<file id>-<v1 course id>` (stage 4).
      const hit = [files.get(targetId(fid)), files.get(`${targetId(fid)}-${v1Course}`)].find((f) => f && f.courseId === v2Course);
      if (!hit) return { ok: false, reason: 'file_not_imported' };
      if (hit.trashed) return { ok: false, reason: 'file_in_trash' };
      return { ok: true, file: { id: hit.id, name: hit.name, sizeKb: hit.sizeBytes > 0 ? Math.max(1, Math.ceil(hit.sizeBytes / 1024)) : 0 } };
    };
    const plan = buildSessionPlan(rows, {
      files: lookup,
      hasText: (aid) => activitiesWithText.has(aid),
      ungraded: (aid) => ungradedActivity.has(aid) || (ungradedClass.has(v1Id) && !gradedActivity.has(aid)),
    });
    if (plan.elements.length === 0) {
      tContent.skip('no_content_to_import', v1Id);
      skipAttempts('class_has_no_content');
      continue;
    }

    if (plan.scorable) summary.sessionsScored += 1;
    else summary.sessionsWithoutScorable += 1;

    // ---- content
    const state = classifySession(row, plan);
    let current: SessionRow = row;
    if (opts.content) {
      if (state === 'unchanged') {
        tContent.unchanged += 1;
        summary.sessions.unchanged += 1;
      } else if (state === 'edited') {
        tContent.skip('session_edited_in_v2', v1Id);
      } else {
        const entry: ActivityVersion = {
          id: IMPORT_VERSION_ID,
          savedAt: uploadedLabel(new Date()),
          label: 'Imported from LARAS v1',
          elements: JSON.parse(JSON.stringify(plan.elements)),
          activities: JSON.parse(JSON.stringify(plan.activities)),
        };
        const versions = [entry, ...(((row.versions ?? []) as ActivityVersion[]).filter((v) => v?.id !== IMPORT_VERSION_ID))];
        const ok = await guarded(tx, tContent, v1Id, async (sp) => {
          await sp.update(liveSessions).set({ elements: plan.elements, activities: plan.activities, versions, updatedAt: new Date() }).where(eq(liveSessions.id, sessionId));
        });
        if (ok) {
          tContent.updated += 1;
          summary.sessions.written += 1;
          summary.activitiesWritten += plan.activities.length;
          addCounts(summary.elementsCreated, plan.created);
          addCounts(summary.contentDropped, plan.drops);
          addCounts(summary.worksheetKeys, plan.keys);
          current = { ...row, elements: plan.elements, activities: plan.activities, versions };
          sessions.set(sessionId, current);
        }
      }
    }

    if (!opts.results) continue;

    // ---- results
    const now = classifySession(current, plan);
    if (now !== 'unchanged') {
      skipAttempts(now === 'edited' ? 'session_edited_in_v2' : 'session_content_not_imported');
      continue;
    }
    const planByActivity = new Map<string, ActivityPlan>(plan.plans.map((p) => [p.v1Id, p]));
    interface Item { row: Row; plan: ActivityPlan }
    const byStudent = new Map<string, Item[]>();
    for (const r of classAttempts) {
      tAttempts.read += 1;
      const id = str(r.id);
      const ap = planByActivity.get(relationId(r.activity));
      if (!ap) {
        skipRow('activity_missing_in_v1', id);
        continue;
      }
      const raw = relationId(r.student);
      const studentId = targetId(raw);
      if (!raw) {
        skipRow('student_unresolved', id);
        continue;
      }
      if (!studentIds.has(studentId)) {
        skipRow('student_not_imported', id);
        continue;
      }
      if (!attemptRows.has(`${sessionId}\0${studentId}`)) {
        skipRow('student_not_checked_in', id);
        continue;
      }
      byStudent.set(studentId, [...(byStudent.get(studentId) ?? []), { row: r, plan: ap }]);
    }

    for (const [studentId, items] of byStudent) {
      const live = attemptRows.get(`${sessionId}\0${studentId}`)!;
      const firstId = str(items[0].row.id);
      const mark = (kind: 'updated' | 'unchanged'): void => {
        tAttempts[kind] += items.length;
      };
      const skipAll = (reason: string): void => {
        for (const it of items) skipRow(reason, str(it.row.id));
      };

      const target = computeTarget(items, plan.scorable);
      const same =
        canonical(live.answers ?? {}) === canonical(target.answers) &&
        live.revision === target.revision &&
        (live.submittedAt ?? null) === target.submittedAt &&
        (live.score ?? null) === target.score &&
        (live.gradedAt?.getTime() ?? null) === (target.gradedAt?.getTime() ?? null);
      if (!live.id.startsWith(V1_ID_PREFIX)) {
        skipAll('attempt_created_in_v2');
        continue;
      }
      if (same) {
        mark('unchanged');
        summary.attempts.unchanged += 1;
        continue;
      }
      const pristine =
        Object.keys((live.answers ?? {}) as object).length === 0 && live.revision === 0 && live.score === null && live.submittedAt === null && live.gradedAt === null && live.feedback === null;
      // Written by an earlier run of this stage and not touched since: every v2 write (a saved answer, a grade, a submit)
      // stamps updated_at/graded_at with the current time, which is later than any v1 timestamp the importer used.
      const ceiling = latest([target.updatedAt, target.gradedAt, target.lastSavedAt, participantUpdated.get(live.id) ?? null, live.createdAt]);
      const untouchedSinceImport =
        live.feedback === null && ceiling !== null && live.updatedAt.getTime() <= ceiling.getTime() && (live.gradedAt === null || live.gradedAt.getTime() <= ceiling.getTime());
      if (!pristine && !untouchedSinceImport) {
        skipAll('attempt_changed_in_v2');
        continue;
      }
      const lastSaved = latest([target.lastSavedAt, instant(live.lastSavedAt)]);
      const ok = await guarded(tx, tAttempts, firstId, async (sp) => {
        await sp
          .update(liveAttempts)
          .set({
            answers: target.answers,
            revision: target.revision,
            submittedAt: target.submittedAt,
            score: target.score,
            gradedAt: target.gradedAt,
            ...(lastSaved ? { lastSavedAt: lastSaved.toISOString() } : {}),
            updatedAt: latest([target.updatedAt, live.updatedAt]) ?? live.updatedAt,
          })
          .where(eq(liveAttempts.id, live.id));
      });
      if (ok) {
        mark('updated');
        summary.attempts.filled += 1;
        summary.answersMapped += target.mapped;
        addCounts(summary.answersDropped, target.dropped);
        if (target.score !== null) {
          summary.scoresSet += 1;
          summary.activityScoresAveraged += target.scoresAveraged;
        }
        attemptRows.set(`${sessionId}\0${studentId}`, { ...live, answers: target.answers, revision: target.revision, submittedAt: target.submittedAt, score: target.score, gradedAt: target.gradedAt });
      }
    }
  }

  // attempts of classes that do not exist in v1 at all
  if (opts.results) {
    for (const [k, list] of attemptsByClass) {
      if (handledClasses.has(k)) continue;
      for (const r of list) {
        tAttempts.read += 1;
        tAttempts.skip('class_missing_in_v1', str(r.id), false);
        bump(summary.attempts.skipped, 'class_missing_in_v1');
      }
    }
  }
}

/** What the v2 check-in row should hold for one student, from that student's v1 activity attempts in one class. */
function computeTarget(items: Array<{ row: Row; plan: ActivityPlan }>, scorable: boolean): Target {
  const answers: Record<string, unknown> = {};
  let mapped = 0;
  const dropped: Record<string, number> = {};
  const percents: number[] = [];
  let revision = 0;
  const finals: Array<Date | null> = [];
  const saves: Array<Date | null> = [];
  const updates: Array<Date | null> = [];
  const gradedFrom: Array<Date | null> = [];
  for (const { row, plan } of items) {
    const m = mapActivityAnswers(plan, row.answers);
    Object.assign(answers, m.answers);
    mapped += m.mapped;
    addCounts(dropped, m.dropped);
    revision = Math.max(revision, Math.max(0, Math.round(num(row.revision))));
    const fin = instant(row.finalizedAt);
    const complete = bool(row.complete) && str(row.status).toLowerCase() !== 'expired';
    if (complete) finals.push(fin ?? instant(row.savedAt) ?? instant(row.updated));
    saves.push(fin, instant(row.savedAt), instant(row.updated));
    updates.push(instant(row.updated));
    if (plan.scored) {
      percents.push(Math.min(100, Math.max(0, num(row.score))));
      gradedFrom.push(fin ?? instant(row.updated) ?? instant(row.savedAt));
    }
  }
  const submitted = latest(finals);
  const score = scorable ? sessionScore(percents) : null;
  return {
    answers,
    revision,
    submittedAt: submitted ? submitted.toISOString() : null,
    lastSavedAt: latest(saves),
    updatedAt: latest(updates),
    score,
    gradedAt: score !== null ? latest(gradedFrom) ?? submitted ?? latest(saves) : null,
    mapped,
    dropped,
    scoresAveraged: score !== null ? percents.length : 0,
  };
}
