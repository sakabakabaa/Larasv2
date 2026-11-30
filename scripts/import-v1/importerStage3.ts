// Stage 3 of the one-way LARAS v1 -> Larasv2 import: gradebook (grade_components, grade_entries) and live classes
// (scheduled_classes, participants, activities). The section mapping of stage 2 data lives in importerStage2.ts
// (sections option). Same rules as stages 1 and 2: deterministic v1-<id> ids, fill-only on re-runs, one savepoint per row.
import { eq, like } from 'drizzle-orm';
import {
  assignments,
  courses,
  enrollments,
  gradebookColumns,
  gradebookEntries,
  liveAttempts,
  liveSessions,
  users,
} from '../../server/db/schema.ts';
import { ATTENDANCE_SOURCE_ID, inferRpsComponentCode } from '../../src/shared/gradebook.ts';
import type { AssessmentComponent } from '../../src/types/lms.ts';
import type { V1Source } from './v1Source.ts';
import { guarded, type Tx } from './dbUtil.ts';
import type { TableReport } from './report.ts';
import type { SectionResolver } from './sectionMap.ts';
import {
  V1_ID_PREFIX,
  bool,
  isAttendanceSource,
  mapColumnKind,
  mapLiveStatus,
  num,
  parseGradeValue,
  parsePbDate,
  relationId,
  str,
  targetId,
  toWibHm,
  type Row,
} from './transform.ts';

const importedStudentIds = async (tx: Tx): Promise<Set<string>> =>
  new Set((await tx.select({ id: users.id, role: users.role }).from(users).where(like(users.id, `${V1_ID_PREFIX}%`))).filter((u) => u.role === 'mahasiswa').map((u) => u.id));

const enrolledPairs = async (tx: Tx): Promise<Set<string>> =>
  new Set((await tx.select({ c: enrollments.courseId, s: enrollments.studentId }).from(enrollments)).map((e) => `${e.c}\0${e.s}`));

const clip = (v: unknown, max: number): string => str(v).slice(0, max);

// ---------------------------------------------------------------- gradebook

const norm = (v: unknown): string => str(v).toLowerCase().replace(/\s+/g, ' ');

/**
 * grade_components -> gradebook_columns and grade_entries -> gradebook_entries.
 *
 * v2 resolves one gradebook column per assignment and for attendance on its own (virtual columns), and only stores a
 * persisted column when a lecturer changes it. A v1 component bound to an imported assignment therefore becomes the
 * persisted column of that assignment (otherwise the grade would be counted twice); an attendance component becomes the
 * persisted attendance column; everything else is a manual column. Every imported column stays UNPUBLISHED (hidden from
 * students): the lecturer publishes it in v2. v1 grade_overrides, publications and releases have no v2 equivalent.
 */
export async function importGradebook(tx: Tx, src: V1Source, tCols: TableReport, tEntries: TableReport): Promise<void> {
  const components = src.gradeComponents();
  const entries = src.gradeEntries();
  const courseRows = new Map((await tx.select().from(courses).where(like(courses.id, `${V1_ID_PREFIX}%`))).map((c) => [c.id, c]));
  const asgRows = new Map((await tx.select({ id: assignments.id, courseId: assignments.courseId, title: assignments.title, category: assignments.category, points: assignments.points }).from(assignments).where(like(assignments.id, `${V1_ID_PREFIX}%`))).map((a) => [a.id, a]));
  const existingCols = await tx.select().from(gradebookColumns);
  const colById = new Map(existingCols.map((c) => [c.id, c]));
  const sourceOwner = new Map<string, string>(); // `${course}\0${type}\0${sourceId}` -> column id
  for (const c of existingCols) if (c.sourceId) sourceOwner.set(`${c.courseId}\0${c.sourceType}\0${c.sourceId}`, c.id);
  const students = await importedStudentIds(tx);
  const enrolled = await enrolledPairs(tx);

  // v1 component id -> v2 column (for the entries below)
  const resolved = new Map<string, { columnId: string; courseId: string; maxPoints: number }>();
  const rankInCourse = new Map<string, number>();

  for (const r of components) {
    tCols.read += 1;
    const v1Id = str(r.id);
    const id = targetId(v1Id);
    const v1Course = relationId(r.course);
    const courseId = targetId(v1Course);
    const course = courseRows.get(courseId);
    if (!course) {
      tCols.skip('course_not_imported', v1Id);
      continue;
    }
    const title = clip(r.name, 200) || clip(r.description, 200);
    if (!title) {
      tCols.skip('missing_name', v1Id);
      continue;
    }
    const rank = (rankInCourse.get(courseId) ?? 0) + 1;
    rankInCourse.set(courseId, rank);

    const cur = colById.get(id);
    if (cur) {
      tCols.unchanged += 1;
      resolved.set(v1Id, { columnId: id, courseId, maxPoints: Number(cur.maxPoints) });
      continue;
    }

    // Column source: attendance, an imported assignment of the same course, or manual.
    const v1Source = str(r.sourceType);
    let sourceType: 'assignment' | 'attendance' | 'manual' = 'manual';
    let sourceId: string | null = null;
    const asgId = relationId(r.assignment);
    const asg = asgId ? asgRows.get(targetId(asgId)) : undefined;
    if (isAttendanceSource(v1Source)) {
      sourceType = 'attendance';
      sourceId = ATTENDANCE_SOURCE_ID;
    } else if (asg && asg.courseId === courseId) {
      sourceType = 'assignment';
      sourceId = targetId(asgId);
    } else if (asgId) {
      tCols.note('assignment_link_unresolved_kept_manual', v1Id);
    }
    if (sourceId) {
      const owner = sourceOwner.get(`${courseId}\0${sourceType}\0${sourceId}`);
      if (owner && !owner.startsWith(V1_ID_PREFIX)) {
        // v2 already has its own persisted column for this source: do not add a second one.
        tCols.skip('column_exists_for_source_in_v2', v1Id);
        continue;
      }
      if (owner) {
        // A second v1 component for the same assignment or for attendance: keep it as its own manual column.
        sourceType = 'manual';
        sourceId = null;
        tCols.note('second_component_for_same_source_kept_manual', v1Id);
      }
    }

    const mappedKind = mapColumnKind(r.kind, v1Source);
    if (!mappedKind.known) tCols.note('kind_unknown_mapped_to_manual', v1Id);
    let kind = mappedKind.kind;
    if (sourceType === 'attendance') kind = 'attendance';
    else if (sourceType === 'assignment' && kind === 'manual') kind = 'assignment';

    const maxScore = num(r.maxScore);
    const maxPoints = maxScore > 0 ? maxScore : 100;
    if (!(maxScore > 0)) tCols.note('max_score_defaulted_to_100', v1Id);
    const weight = num(r.weight);
    const bonusMax = Math.max(0, num(r.bonusMax));

    // RPS component code: an exact code/title match first, else the same inference v2 uses for its own columns.
    const rps = ((course.assessmentComponents ?? []) as AssessmentComponent[]).filter((c) => c.code && c.title);
    const needle = norm(r.name);
    const direct = needle ? rps.find((c) => norm(c.code) === needle || norm(c.title) === needle) : undefined;
    let componentCode: string | null = direct?.code ?? null;
    if (!componentCode) {
      componentCode = inferRpsComponentCode(rps, sourceType, title, asg?.category);
      if (componentCode) tCols.note('component_code_inferred', v1Id);
      else tCols.note('component_code_none', v1Id);
    }
    if (['published', 'publish', 'released', 'final'].includes(str(r.status).toLowerCase())) tCols.note('component_published_in_v1_left_unpublished', v1Id);
    if (sourceType !== 'attendance' && (num(r.attendanceLateCredit) > 0 || num(r.attendanceExcusedCredit) > 0)) tCols.note('attendance_credit_fractions_no_v2_field', v1Id);

    const created = parsePbDate(r.created) ?? new Date();
    const updated = parsePbDate(r.updated) ?? created;
    const values: typeof gradebookColumns.$inferInsert = {
      id,
      courseId,
      sourceType,
      sourceId,
      title,
      componentCode,
      kind,
      weight: weight > 0 ? weight : null,
      maxPoints,
      bonusMax,
      attendanceCredit: 0,
      sortOrder: rank * 10,
      published: false,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: created,
      updatedAt: updated,
    };
    const ok = await guarded(tx, tCols, v1Id, async (sp) => {
      await sp.insert(gradebookColumns).values(values);
    });
    if (ok) {
      tCols.inserted += 1;
      colById.set(id, values as unknown as typeof gradebookColumns.$inferSelect);
      if (sourceId) sourceOwner.set(`${courseId}\0${sourceType}\0${sourceId}`, id);
      resolved.set(v1Id, { columnId: id, courseId, maxPoints });
    }
  }

  // ---- entries
  const existingEntries = await tx.select({ id: gradebookEntries.id, columnId: gradebookEntries.columnId, studentId: gradebookEntries.studentId }).from(gradebookEntries);
  const entryById = new Set(existingEntries.map((e) => e.id));
  const entryByPair = new Map(existingEntries.map((e) => [`${e.columnId}\0${e.studentId}`, e.id]));
  interface Cand { row: Row; columnId: string; courseId: string; maxPoints: number; studentId: string; parsed: Extract<ReturnType<typeof parseGradeValue>, { kind: 'score' | 'excused' }> }
  const keep: Cand[] = []; // v1 has a unique (component, student) index: no duplicates inside the snapshot
  for (const r of entries) {
    tEntries.read += 1;
    const v1Id = str(r.id);
    const comp = resolved.get(relationId(r.component));
    if (!comp) {
      tEntries.skip('component_not_imported', v1Id, false);
      continue;
    }
    const studentId = targetId(relationId(r.student));
    if (!students.has(studentId)) {
      tEntries.skip('student_not_imported', v1Id, false);
      continue;
    }
    if (!enrolled.has(`${comp.courseId}\0${studentId}`)) {
      tEntries.skip('student_not_enrolled', v1Id, false);
      continue;
    }
    const parsed = parseGradeValue(r.value);
    if (parsed.kind === 'empty') {
      tEntries.skip('value_empty', v1Id, false);
      continue;
    }
    if (parsed.kind === 'invalid') {
      tEntries.skip('value_unparsable', v1Id);
      continue;
    }
    keep.push({ row: r, columnId: comp.columnId, courseId: comp.courseId, maxPoints: comp.maxPoints, studentId, parsed });
  }

  for (const c of keep) {
    const v1Id = str(c.row.id);
    const id = targetId(v1Id);
    if (entryById.has(id)) {
      tEntries.unchanged += 1;
      continue;
    }
    if (entryByPair.has(`${c.columnId}\0${c.studentId}`)) {
      tEntries.skip('entry_exists_for_student_in_v2', v1Id);
      continue;
    }
    const excused = c.parsed.kind === 'excused';
    const score = c.parsed.kind === 'score' ? c.parsed.score : null;
    if (score !== null && score > c.maxPoints) tEntries.note('score_above_column_max', v1Id);
    const created = parsePbDate(c.row.created) ?? new Date();
    const updated = parsePbDate(c.row.updated) ?? created;
    const values: typeof gradebookEntries.$inferInsert = {
      id,
      courseId: c.courseId,
      columnId: c.columnId,
      studentId: c.studentId,
      score: excused ? null : score,
      status: excused ? 'excused' : c.parsed.kind === 'score' ? c.parsed.status : 'normal',
      note: clip(c.row.note, 500) || null,
      updatedById: null,
      updatedByName: 'v1 import',
      createdAt: created,
      updatedAt: updated,
    };
    const ok = await guarded(tx, tEntries, v1Id, async (sp) => {
      await sp.insert(gradebookEntries).values(values);
    });
    if (ok) {
      tEntries.inserted += 1;
      entryById.add(id);
      entryByPair.set(`${c.columnId}\0${c.studentId}`, id);
    }
  }
}

// -------------------------------------------------------------- live classes

const MIN_DURATION = 15;
const MAX_DURATION = 240;

/**
 * scheduled_classes -> live_sessions (+ activities as title and minutes only), scheduled_class_participants ->
 * live_attempts (check-in only). A class is never imported as `live`: past classes are `completed`, future ones
 * `scheduled`. Activity answers, scores and grading (scheduled_activity_attempts, scheduled_assessments, ...) have
 * no clean v2 shape and are reported as not imported.
 */
export async function importLive(
  tx: Tx,
  src: V1Source,
  resolver: SectionResolver,
  tSessions: TableReport,
  tAttempts: TableReport,
  tActivities: TableReport,
  now: Date = new Date()
): Promise<void> {
  const classes = src.scheduledClasses();
  const activities = src.scheduledClassActivities();
  const participants = src.scheduledClassParticipants();
  const weekOfSession = new Map(src.classSessions().map((s) => [str(s.id), Math.round(num(s.week))]));
  const nimByRoster = new Map(src.rosterNims().map((r) => [str(r.id), str(r.nim).toLowerCase()]));
  const courseIds = new Set((await tx.select({ id: courses.id }).from(courses).where(like(courses.id, `${V1_ID_PREFIX}%`))).map((c) => c.id));
  const existing = new Map((await tx.select().from(liveSessions).where(like(liveSessions.id, `${V1_ID_PREFIX}%`))).map((s) => [s.id, s]));
  const userRows = (await tx.select({ id: users.id, role: users.role, nim: users.nim }).from(users).where(like(users.id, `${V1_ID_PREFIX}%`))).filter((u) => u.role === 'mahasiswa');
  const studentIds = new Set(userRows.map((u) => u.id));
  const studentByNim = new Map(userRows.filter((u) => u.nim).map((u) => [String(u.nim).toLowerCase(), u.id]));
  const enrolled = await enrolledPairs(tx);

  const actsByClass = new Map<string, Row[]>();
  for (const a of activities) {
    const k = relationId(a.class);
    actsByClass.set(k, [...(actsByClass.get(k) ?? []), a]);
  }
  const classIds = new Set(classes.map((c) => str(c.id)));
  for (const a of activities) {
    if (!classIds.has(relationId(a.class))) {
      tActivities.read += 1;
      tActivities.skip('class_missing_in_v1', str(a.id));
    }
  }

  // v1 class id -> v2 session (imported now or earlier)
  const sessionOf = new Map<string, { id: string; courseId: string }>();

  for (const r of classes) {
    tSessions.read += 1;
    const v1Id = str(r.id);
    const id = targetId(v1Id);
    const v1Course = relationId(r.course);
    const courseId = targetId(v1Course);
    const acts = actsByClass.get(v1Id) ?? [];
    const skipActs = (reason: string) => {
      for (const a of acts) {
        tActivities.read += 1;
        tActivities.skip(reason, str(a.id), false);
      }
    };
    if (!courseIds.has(courseId)) {
      tSessions.skip('course_not_imported', v1Id);
      skipActs('class_not_imported');
      continue;
    }
    const startsAt = parsePbDate(r.startsAt);
    if (!startsAt) {
      tSessions.skip('starts_at_missing_or_invalid', v1Id);
      skipActs('class_not_imported');
      continue;
    }
    const wib = toWibHm(startsAt);
    const v1Ends = parsePbDate(r.endsAt);
    let duration = 60;
    if (v1Ends && v1Ends.getTime() > startsAt.getTime()) {
      const raw = Math.round((v1Ends.getTime() - startsAt.getTime()) / 60_000);
      duration = Math.max(MIN_DURATION, Math.min(MAX_DURATION, raw));
      if (duration !== raw) tSessions.note('duration_clamped_to_v2_range', v1Id);
    } else tSessions.note('duration_defaulted_to_60', v1Id);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    const v1Join = parsePbDate(r.joinUntil);
    const joinUntil = v1Join && v1Join.getTime() >= startsAt.getTime() ? v1Join : new Date(startsAt.getTime() + 15 * 60_000);

    const st = mapLiveStatus(r.status, endsAt, now);
    if (!st.known) tSessions.note('status_unknown_mapped_by_time', v1Id);
    if (st.wasLive) tSessions.note('live_status_imported_as_scheduled', v1Id);
    const releaseFlag = bool(r.releaseResults);
    const released = releaseFlag && st.status === 'completed';
    if (releaseFlag && !released) tSessions.note('release_flag_ignored_class_not_completed', v1Id);
    const created = parsePbDate(r.created) ?? new Date();
    const updated = parsePbDate(r.updated) ?? created;
    const week = weekOfSession.get(relationId(r.session));
    const rpsWeek = week && week >= 1 ? week : null;
    const sec = resolver.resolve(v1Course, r.section);
    if (!sec.empty && !sec.id) tSessions.note('section_unmatched_left_whole_course', v1Id);

    const cur = existing.get(id);
    if (cur) {
      // Already imported: only fill an empty class or week. Status, schedule, results and content are never touched.
      const patch: Partial<typeof liveSessions.$inferInsert> = {};
      if (!cur.sectionId && sec.id) patch.sectionId = sec.id;
      if (cur.rpsWeek == null && rpsWeek) patch.rpsWeek = rpsWeek;
      sessionOf.set(v1Id, { id, courseId });
      if (Object.keys(patch).length === 0) {
        tSessions.unchanged += 1;
      } else {
        const ok = await guarded(tx, tSessions, v1Id, async (sp) => {
          await sp.update(liveSessions).set({ ...patch, updatedAt: new Date() }).where(eq(liveSessions.id, id));
        });
        if (ok) tSessions.updated += 1;
      }
      for (const a of acts) {
        tActivities.read += 1;
        tActivities.unchanged += 1;
      }
      continue;
    }

    const metas = acts.map((a, i) => {
      const aid = targetId(str(a.id));
      const title = clip(a.title, 200) || `Activity ${i + 1}`;
      const minutes = Math.round(num(a.minutes));
      return { aid, title, minutes: minutes > 0 ? minutes : undefined };
    });
    const values: typeof liveSessions.$inferInsert = {
      id,
      courseId,
      title: clip(r.title, 200) || `Live class ${wib.date}`,
      scheduledDate: wib.date,
      startTime: wib.time,
      rpsWeek,
      durationMinutes: duration,
      joinWindowLabel: `Check-in until 15 min after ${wib.time}`,
      joinWindowOpen: false,
      joinUntil,
      endsAt,
      status: st.status,
      sectionId: sec.id,
      resultsReleasedAt: released ? updated : null,
      elements: metas.map((m) => ({
        id: `${m.aid}-el`,
        activityId: m.aid,
        type: 'text',
        title: m.title,
        instruction: '',
        instructionDe: '',
        showGerman: false,
        ...(m.minutes ? { plannedMinutes: m.minutes } : {}),
        points: 0,
        bodyText: '',
      })),
      activities: metas.length ? metas.map((m) => ({ id: m.aid, title: m.title, ...(m.minutes ? { plannedMinutes: m.minutes } : {}) })) : null,
      versions: [],
      createdAt: created,
      updatedAt: updated,
    };
    const ok = await guarded(tx, tSessions, v1Id, async (sp) => {
      await sp.insert(liveSessions).values(values);
    });
    if (ok) {
      tSessions.inserted += 1;
      existing.set(id, values as unknown as typeof liveSessions.$inferSelect);
      sessionOf.set(v1Id, { id, courseId });
      if (released) tSessions.note('results_released_per_v1_flag', v1Id);
      for (const a of acts) {
        tActivities.read += 1;
        tActivities.inserted += 1;
        if (str(a.title) === '') tActivities.note('title_missing_placeholder_used', str(a.id));
      }
    } else skipActs('class_write_failed');
  }

  // ---- participants -> live_attempts (check-in only)
  const existingAttempts = await tx.select({ id: liveAttempts.id, sessionId: liveAttempts.sessionId, studentId: liveAttempts.studentId }).from(liveAttempts);
  const attemptById = new Set(existingAttempts.map((a) => a.id));
  const attemptByPair = new Set(existingAttempts.map((a) => `${a.sessionId}\0${a.studentId}`));

  interface P { row: Row; sessionId: string; studentId: string; checkedIn: Date }
  const keep = new Map<string, P>();
  for (const r of participants) {
    tAttempts.read += 1;
    const v1Id = str(r.id);
    const sess = sessionOf.get(relationId(r.class));
    if (!sess) {
      tAttempts.skip('class_not_imported', v1Id, false);
      continue;
    }
    let studentId = '';
    const direct = relationId(r.student);
    if (direct && studentIds.has(targetId(direct))) studentId = targetId(direct);
    else {
      const nim = nimByRoster.get(relationId(r.roster));
      if (nim) studentId = studentByNim.get(nim) ?? '';
    }
    if (!studentId) {
      tAttempts.skip(direct || relationId(r.roster) ? 'student_not_imported' : 'student_unresolved', v1Id, false);
      continue;
    }
    if (!enrolled.has(`${sess.courseId}\0${studentId}`)) {
      tAttempts.skip('student_not_enrolled', v1Id, false);
      continue;
    }
    const checkedIn = parsePbDate(r.checkedInAt);
    if (!checkedIn) {
      tAttempts.skip('not_checked_in', v1Id, false);
      continue;
    }
    const key = `${sess.id}\0${studentId}`;
    const prev = keep.get(key);
    if (prev) {
      // Earliest check-in wins.
      const earlier = prev.checkedIn.getTime() <= checkedIn.getTime();
      tAttempts.skip('duplicate_student_in_class', earlier ? v1Id : str(prev.row.id), false);
      if (!earlier) keep.set(key, { row: r, sessionId: sess.id, studentId, checkedIn });
    } else keep.set(key, { row: r, sessionId: sess.id, studentId, checkedIn });
  }

  for (const p of keep.values()) {
    const v1Id = str(p.row.id);
    const id = targetId(v1Id);
    if (attemptById.has(id)) {
      tAttempts.unchanged += 1;
      continue;
    }
    if (attemptByPair.has(`${p.sessionId}\0${p.studentId}`)) {
      tAttempts.skip('already_exists_under_other_id', v1Id);
      continue;
    }
    const seen = parsePbDate(p.row.lastSeenAt);
    const created = parsePbDate(p.row.created) ?? p.checkedIn;
    const updated = parsePbDate(p.row.updated) ?? created;
    const ok = await guarded(tx, tAttempts, v1Id, async (sp) => {
      await sp.insert(liveAttempts).values({
        id,
        sessionId: p.sessionId,
        studentId: p.studentId,
        checkedInAt: p.checkedIn.toISOString(),
        submittedAt: null,
        lastSavedAt: (seen && seen.getTime() >= p.checkedIn.getTime() ? seen : p.checkedIn).toISOString(),
        answers: {},
        revision: 0,
        feedback: null,
        score: null,
        gradedAt: null,
        createdAt: created,
        updatedAt: updated,
      });
    });
    if (ok) {
      tAttempts.inserted += 1;
      attemptById.add(id);
      attemptByPair.add(`${p.sessionId}\0${p.studentId}`);
    }
  }
}
