// Stage 2 of the one-way LARAS v1 -> Larasv2 import: weekly plan, assignments, submissions, attendance.
// Same rules as stage 1: deterministic v1-<id> ids, fill-only on re-runs, one savepoint per row.
import { eq, like, sql } from 'drizzle-orm';
import { assignments, attendanceRecords, attendanceSessions, courses, enrollments, submissions, users } from '../../server/db/schema.ts';
import type { V1Source } from './v1Source.ts';
import type { SectionResolver } from './sectionMap.ts';
import { guarded, type Tx } from './dbUtil.ts';
import type { TableReport } from './report.ts';
import {
  V1_ID_PREFIX,
  attachmentTypeFor,
  bool,
  buildRubric,
  formatBytes,
  mapAttendanceStatus,
  mapCategory,
  mapPublished,
  mapSessionToSection,
  mapSubmissionStatus,
  num,
  parseJson,
  parsePbDate,
  relationId,
  relationIds,
  sessionDate,
  splitLines,
  str,
  targetId,
  toIso,
  toWib,
  type PlanLookups,
  type Row,
} from './transform.ts';

const v1Courses = async (tx: Tx) => new Map((await tx.select().from(courses).where(like(courses.id, `${V1_ID_PREFIX}%`))).map((c) => [c.id, c]));

const importedStudents = async (tx: Tx) =>
  (await tx.select({ id: users.id, role: users.role, nim: users.nim }).from(users).where(like(users.id, `${V1_ID_PREFIX}%`))).filter((u) => u.role === 'mahasiswa');

// ------------------------------------------------------------- weekly plan

export interface SectionAware {
  resolver: SectionResolver;
}

/** `sections` (stage 3 section mapping) turns a same-week row of another class into a note instead of a skipped duplicate. */
export async function importWeeklyPlan(tx: Tx, src: V1Source, t: TableReport, sections?: SectionAware): Promise<void> {
  const rows = src.classSessions();
  const topics = new Map(src.topics().map((r) => [str(r.id), str(r.description) || str(r.code)]));
  const cpmkRows = src.cpmk();
  const subRows = src.subCpmk();
  const asmRows = src.assessments();
  const courseMap = await v1Courses(tx);

  const forCourse = (list: Row[], v1Course: string) =>
    new Map(list.filter((r) => relationId(r.course) === v1Course).map((r) => [str(r.id), str(r.code)]));

  const byCourse = new Map<string, Array<{ row: Row; section: Record<string, unknown>; unresolved: number; specialGuessed: boolean; topicFromTopics: boolean; dateInvalid: boolean }>>();
  const seenWeeks = new Map<string, Map<number, Row>>();

  for (const r of rows) {
    t.read += 1;
    const v1Id = str(r.id);
    const v1Course = relationId(r.course);
    const course = courseMap.get(targetId(v1Course));
    if (!course) {
      t.skip('course_not_imported', v1Id);
      continue;
    }
    const week = num(r.week);
    if (!Number.isInteger(week) || week < 1) {
      t.skip('week_missing_or_invalid', v1Id);
      continue;
    }
    const weeks = seenWeeks.get(v1Course) ?? new Map<number, Row>();
    seenWeeks.set(v1Course, weeks);
    const kept = weeks.get(week);
    if (kept) {
      // v1 keeps one row per class (A/B) for the same week. v2 has one plan entry per week and no class field on it,
      // so the first row stays and the class specific differences are dropped (counted).
      const sectionKey = (row: Row) => {
        const m = sections?.resolver.resolve(v1Course, row.section);
        return m?.id ?? `raw:${str(row.section).toLowerCase()}`;
      };
      if (sections && sectionKey(kept) !== sectionKey(r)) {
        t.note('section_row_merged_into_week', v1Id);
        if (sessionDate(kept.date) !== sessionDate(r.date)) t.note('section_row_date_differs_kept_first', v1Id);
        continue;
      }
      t.skip('duplicate_week_in_course', v1Id);
      continue;
    }
    weeks.set(week, r);
    const lookups: PlanLookups = {
      cpmk: forCourse(cpmkRows, v1Course),
      sub: forCourse(subRows, v1Course),
      assessment: forCourse(asmRows, v1Course),
      topics,
      known: {
        cpmk: new Set(((course.cpmkOutcomes ?? []) as Array<{ code: string }>).map((c) => c.code)),
        sub: new Set(((course.subCpmkOutcomes ?? []) as Array<{ code: string }>).map((c) => c.code)),
        assessment: new Set(((course.assessmentComponents ?? []) as Array<{ code: string }>).map((c) => c.code)),
      },
    };
    const mapped = mapSessionToSection(r, lookups);
    byCourse.set(v1Course, [...(byCourse.get(v1Course) ?? []), { row: r, ...mapped }]);
  }

  for (const [v1Course, list] of byCourse) {
    const courseId = targetId(v1Course);
    const course = courseMap.get(courseId);
    if (!course) continue;
    const existing = (course.sections ?? []) as Array<{ id?: string }>;
    if (existing.length > 0) {
      // A plan already exists (imported earlier or built in v2): never overwrite it.
      const have = new Set(existing.map((s) => s.id));
      for (const m of list) {
        if (have.has(String(m.section.id))) t.unchanged += 1;
        else t.skip('course_plan_not_empty', str(m.row.id));
      }
      continue;
    }
    const sections = [...list].map((m) => m.section).sort((a, b) => Number(a.week) - Number(b.week));
    const ok = await guarded(tx, t, v1Course, async (sp) => {
      await sp.update(courses).set({ sections, updatedAt: new Date() }).where(eq(courses.id, courseId));
    });
    if (!ok) continue;
    t.inserted += list.length;
    for (const m of list) {
      const id = str(m.row.id);
      for (let i = 0; i < m.unresolved; i += 1) t.note('relation_code_unresolved_dropped', id);
      if (m.specialGuessed) t.note('special_week_value_guessed', id, true);
      if (m.topicFromTopics) t.note('topic_taken_from_topics_relation', id);
      if (m.dateInvalid) t.note('session_date_invalid_dropped', id);
    }
  }
}

// ------------------------------------------------------------- assignments

export async function importAssignments(tx: Tx, src: V1Source, t: TableReport): Promise<void> {
  const rows = src.assignments();
  const courseIds = new Set((await v1Courses(tx)).keys());
  const existing = new Map<string, typeof assignments.$inferSelect>((await tx.select().from(assignments)).map((a) => [a.id, a]));
  const tokenOwner = new Map<string, string>();
  for (const a of existing.values()) tokenOwner.set(a.publicToken, a.id);

  const files = new Map<string, { name: string; size: string }>();
  for (const r of src.courseResources()) files.set(str(r.id), { name: str(r.title) || str(r.file), size: '' });
  for (const r of src.fileLibrary()) files.set(str(r.id), { name: str(r.title) || str(r.file), size: formatBytes(num(r.size)) });

  // Longest revision chain per assignment, so allowedAttempts never blocks a student's imported history.
  const perStudent = new Map<string, number>();
  for (const s of src.assignmentSubmissions()) {
    if (mapSubmissionStatus(s.status).draft) continue;
    const k = `${relationId(s.assignment)}\0${relationId(s.owner)}`;
    perStudent.set(k, (perStudent.get(k) ?? 0) + 1);
  }
  const maxChain = new Map<string, number>();
  for (const [k, n] of perStudent) {
    const a = k.split('\0')[0];
    maxChain.set(a, Math.max(maxChain.get(a) ?? 0, n));
  }

  for (const r of rows) {
    t.read += 1;
    const v1Id = str(r.id);
    const id = targetId(v1Id);
    const courseId = targetId(relationId(r.course));
    const title = str(r.title);
    if (!courseIds.has(courseId)) {
      t.skip('course_not_imported', v1Id);
      continue;
    }
    if (!title) {
      t.skip('missing_title', v1Id);
      continue;
    }

    const deadline = parsePbDate(r.deadline);
    const wib = deadline ? toWib(deadline) : null;
    const lines = splitLines(r.instructions);
    const extra = splitLines(r.requirements);
    if (extra.length) t.note('requirements_appended_to_instructions', v1Id);
    const instructions = [...lines, ...extra];
    const rubricBuilt = buildRubric(v1Id, r.taskConfig, r.suggestedCriteria);
    const points = rubricBuilt.rubric.reduce((s, c) => s + c.maxPoints, 0);
    const pub = mapPublished(r.status);
    const chain = maxChain.get(v1Id) ?? 0;
    const allowedAttempts = Math.max(bool(r.allowRevision) ? 2 : 1, chain);
    const attachments = relationIds(r.attachments).flatMap((aid) => {
      const f = files.get(aid);
      if (!f) {
        t.note('attachment_not_found_dropped', v1Id);
        return [];
      }
      t.note('attachment_metadata_only_blob_not_copied', v1Id);
      return [{ id: targetId(aid), name: f.name, size: f.size, type: attachmentTypeFor(f.name), content: '' }];
    });

    const cur = existing.get(id);
    if (!cur) {
      let token = str(r.publicToken);
      if (!token) t.note('public_token_generated', v1Id);
      else if (tokenOwner.has(token)) {
        t.note('public_token_collision_regenerated', v1Id);
        token = '';
      }
      if (!token) token = `tk-${id}`;
      if (!wib) t.note('no_deadline_empty_due_date', v1Id);
      if (!pub.known) t.note('status_unknown_left_unpublished', v1Id);
      if (rubricBuilt.source !== 'task_config') t.note(`rubric_from_${rubricBuilt.source}`, v1Id);
      const created = parsePbDate(r.created) ?? new Date();
      const updated = parsePbDate(r.updated) ?? created;
      const values: typeof assignments.$inferInsert = {
        id,
        courseId,
        title,
        category: mapCategory(r),
        dueDate: wib?.date ?? '',
        dueTime: wib?.time ?? '',
        points,
        allowedAttempts,
        publicToken: token,
        published: pub.published,
        brief: (lines[0] ?? title).slice(0, 280),
        instructions,
        rubric: rubricBuilt.rubric,
        attachments,
        commonErrors: [],
        createdAt: created,
        updatedAt: updated,
      };
      const ok = await guarded(tx, t, v1Id, async (sp) => {
        await sp.insert(assignments).values(values);
      });
      if (ok) {
        t.inserted += 1;
        tokenOwner.set(token, id);
        existing.set(id, values as unknown as typeof assignments.$inferSelect);
      }
      continue;
    }

    // Already imported: fill only empty fields.
    const patch: Partial<typeof assignments.$inferInsert> = {};
    if (!cur.brief.trim()) patch.brief = (lines[0] ?? title).slice(0, 280);
    if (!cur.dueDate && wib) {
      patch.dueDate = wib.date;
      patch.dueTime = wib.time;
    }
    if (((cur.instructions ?? []) as unknown[]).length === 0 && instructions.length) patch.instructions = instructions;
    if (((cur.rubric ?? []) as unknown[]).length === 0) patch.rubric = rubricBuilt.rubric;
    if (((cur.attachments ?? []) as unknown[]).length === 0 && attachments.length) patch.attachments = attachments;
    if (Object.keys(patch).length === 0) {
      t.unchanged += 1;
      continue;
    }
    const ok = await guarded(tx, t, v1Id, async (sp) => {
      await sp.update(assignments).set({ ...patch, updatedAt: new Date() }).where(eq(assignments.id, id));
    });
    if (ok) t.updated += 1;
  }
}

// ------------------------------------------------------------- submissions

interface Candidate {
  row: Row;
  mapped: ReturnType<typeof mapSubmissionStatus>;
  files: string[];
}

const revNumber = (r: Row) => num(r.revisionNumber);
export const chainOrder = (a: Row, b: Row): number =>
  revNumber(a) - revNumber(b) || str(a.created).localeCompare(str(b.created)) || str(a.id).localeCompare(str(b.id));

export async function importSubmissions(tx: Tx, src: V1Source, t: TableReport): Promise<void> {
  const rows = src.assignmentSubmissions();
  const asgRows = new Map((await tx.select({ id: assignments.id, courseId: assignments.courseId }).from(assignments).where(like(assignments.id, `${V1_ID_PREFIX}%`))).map((a) => [a.id, a]));
  const students = new Set((await importedStudents(tx)).map((s) => s.id));
  const existing = await tx.select({ id: submissions.id, assignmentId: submissions.assignmentId, studentId: submissions.studentId }).from(submissions);
  const byId = new Set(existing.map((s) => s.id));
  const pairs = new Map(existing.map((s) => [`${s.assignmentId}\0${s.studentId}`, s.id]));

  const chains = new Map<string, Candidate[]>();
  for (const r of rows) {
    t.read += 1;
    const v1Id = str(r.id);
    const asgId = targetId(relationId(r.assignment));
    const studentId = targetId(relationId(r.owner));
    if (!asgRows.has(asgId)) {
      t.skip('assignment_not_imported', v1Id);
      continue;
    }
    if (!students.has(studentId)) {
      t.skip('student_not_imported', v1Id);
      continue;
    }
    if (str(r.group)) t.note('group_submission_kept_for_owner_only', v1Id);
    const key = `${asgId}\0${studentId}`;
    chains.set(key, [...(chains.get(key) ?? []), { row: r, mapped: mapSubmissionStatus(r.status), files: relationIds(r.files) }]);
  }

  const modeOf = (c: Candidate): 'file' | 'typed' => (c.files.length ? 'file' : 'typed');
  const answersOf = (c: Candidate): Record<string, unknown> | undefined => {
    const v = parseJson(c.row.taskAnswers);
    return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? (v as Record<string, unknown>) : undefined;
  };

  for (const [key, all] of chains) {
    const [asgId, studentId] = key.split('\0');
    const sorted = [...all].sort((a, b) => chainOrder(a.row, b.row));
    const root = sorted[0];
    const handedIn = sorted.filter((c) => !c.mapped.draft);
    const latest = handedIn.length ? handedIn[handedIn.length - 1] : sorted[sorted.length - 1];
    const r = latest.row;
    const v1Id = str(r.id);
    const id = targetId(str(root.row.id));

    // Every other row of the chain is accounted for here, not silently dropped.
    for (const c of sorted) {
      if (c === latest) continue;
      if (handedIn.length === 0) t.skip('earlier_draft_ignored', str(c.row.id), false);
      else if (c.mapped.draft) t.skip('draft_ignored_submission_exists', str(c.row.id), false);
      else t.skip('earlier_revision_merged_into_latest', str(c.row.id), false);
    }
    if (handedIn.length > 1) t.note('revision_chain_merged', v1Id);

    if (byId.has(id)) {
      t.unchanged += 1;
      continue;
    }
    if (pairs.has(key)) {
      t.skip('already_exists_under_other_id', v1Id);
      continue;
    }

    const m = latest.mapped;
    const created = parsePbDate(root.row.created) ?? new Date();
    const latestCreated = parsePbDate(r.created) ?? created;
    const updated = parsePbDate(r.updated) ?? latestCreated;
    const answers = answersOf(latest);
    if (hasStr(r.taskAnswers) && !answers) t.note('task_answers_not_an_object_dropped', v1Id);
    if (answers) t.note('task_answers_kept_v1_shape', v1Id);
    const text = str(r.content) || null;
    const link = str(r.link) || null;
    const feedback = str(r.feedback) || null;
    const grade = num(r.grade);

    const status = m.status;
    let score: number | null = null;
    let gradedAt: string | null = null;
    if (status === 'graded') {
      score = Math.round(grade);
      if (score !== grade) t.note('score_rounded_to_integer', v1Id);
      gradedAt = toIso(parsePbDate(r.gradedAt));
      t.note('graded_awaiting_release', v1Id);
    } else if (grade > 0) {
      t.note('grade_ignored_status_not_graded', v1Id);
    }
    if (m.revisionRequested) t.note('revision_requested_mapped_to_submitted', v1Id);
    if (!m.known) t.note('status_unknown_treated_as_draft', v1Id);
    if (latest.files.length) t.note('attachment_awaiting_blob_copy', v1Id);
    if (latest.files.length > 1) t.note('extra_attachment_names_not_recorded', v1Id);

    const revisions = m.draft
      ? []
      : handedIn.map((c, i) => {
          const a = answersOf(c);
          const rev: Record<string, unknown> = {
            version: i + 1,
            submittedAt: toIso(parsePbDate(c.row.created)) ?? latestCreated.toISOString(),
            mode: modeOf(c),
          };
          if (str(c.row.content)) rev.textResponse = str(c.row.content);
          if (c.files[0]) rev.attachmentName = c.files[0];
          if (a) rev.elementAnswers = a;
          return rev;
        });

    // A graded earlier revision whose grade the latest one no longer carries is kept as v2's own
    // "previous grade" snapshot (the shape v2 writes on resubmission), never as the current grade.
    let previousGradeSnapshot: Record<string, unknown> | null = null;
    if (status !== 'graded') {
      const lastGraded = [...handedIn].reverse().find((c) => c !== latest && c.mapped.status === 'graded');
      if (lastGraded) {
        const g = lastGraded.row;
        previousGradeSnapshot = {
          score: Math.round(num(g.grade)),
          ...(str(g.feedback) ? { feedback: str(g.feedback) } : {}),
          ...(parsePbDate(g.gradedAt) ? { gradedAt: toIso(parsePbDate(g.gradedAt)) } : {}),
          clearedAt: latestCreated.toISOString(),
          wasReleased: false,
        };
        t.note('earlier_grade_kept_as_previous_snapshot', v1Id);
      }
    }

    const values: typeof submissions.$inferInsert = {
      id,
      assignmentId: asgId,
      courseId: (asgRows.get(asgId) as { courseId: string }).courseId,
      studentId,
      status,
      submittedAt: m.draft ? null : latestCreated.toISOString(),
      submissionMode: m.draft ? null : modeOf(latest),
      textResponse: m.draft ? null : text,
      attachmentName: m.draft ? null : latest.files[0] ?? null,
      linkUrl: m.draft ? null : link,
      elementAnswers: m.draft ? null : answers ?? null,
      draftAnswers: m.draft ? answers ?? null : null,
      revisions,
      score,
      feedback,
      gradedAt,
      released: false,
      isLate: m.late,
      annotations: [],
      previousGradeSnapshot,
      createdAt: created,
      updatedAt: updated,
    };
    if (m.draft && (text || link)) t.note('draft_text_and_link_not_imported', v1Id);
    const ok = await guarded(tx, t, v1Id, async (sp) => {
      await sp.insert(submissions).values(values);
    });
    if (ok) {
      t.inserted += 1;
      byId.add(id);
      pairs.set(key, id);
    }
  }
}

const hasStr = (v: unknown): boolean => str(v) !== '' && str(v) !== 'null' && str(v) !== '{}' && str(v) !== '[]';

// -------------------------------------------------------------- attendance

/**
 * With `sections` (stage 3 section mapping) the v1 `section` of each attendance row (else of its class session) is
 * matched to the v2 class of the course. A date whose rows belong to several classes becomes one v2 session per class
 * (`<legacy id>-<v2 section id>`); rows without a known class stay in the whole-course session `<legacy id>`.
 * Sessions imported earlier get their empty section_id filled, and records of a merged legacy session move to the
 * per class session. Without `sections` the behavior is exactly stage 2.
 */
export async function importAttendance(tx: Tx, src: V1Source, tSessions: TableReport, tRecords: TableReport, sections?: SectionAware): Promise<void> {
  const rows = src.attendance();
  const sessionRows = new Map(src.classSessions().map((s) => [str(s.id), s]));
  const nimByRoster = new Map(src.rosterNims().map((r) => [str(r.id), str(r.nim).toLowerCase()]));
  const courseIds = new Set((await v1Courses(tx)).keys());
  const students = await importedStudents(tx);
  const studentIds = new Set(students.map((s) => s.id));
  const studentByNim = new Map(students.filter((s) => s.nim).map((s) => [String(s.nim).toLowerCase(), s.id]));
  const enrolled = new Set((await tx.select({ c: enrollments.courseId, s: enrollments.studentId }).from(enrollments)).map((e) => `${e.c}\0${e.s}`));
  const existingSessions = new Map((await tx.select().from(attendanceSessions).where(like(attendanceSessions.id, 'v1-att-%'))).map((s) => [s.id, s]));
  const existingRecordRows = await tx.select({ id: attendanceRecords.id, sessionId: attendanceRecords.sessionId }).from(attendanceRecords).where(like(attendanceRecords.id, 'v1-att-%'));
  const existingRecords = new Set(existingRecordRows.map((r) => r.id));
  const sessionOfRecord = new Map(existingRecordRows.map((r) => [r.id, r.sessionId]));

  interface Kept { row: Row; session: Row; status: string; courseId: string; v1Course: string; date: string; studentId: string; sectionId: string }
  const kept = new Map<string, Kept>();
  const newer = (a: Row, b: Row) => (str(a.updated) || str(a.created)).localeCompare(str(b.updated) || str(b.created)) || str(a.id).localeCompare(str(b.id));

  for (const r of rows) {
    tRecords.read += 1;
    const v1Id = str(r.id);
    const session = sessionRows.get(relationId(r.session));
    if (!session) {
      tRecords.skip('session_missing', v1Id, false);
      continue;
    }
    const v1Course = relationId(session.course);
    const courseId = targetId(v1Course);
    if (!courseIds.has(courseId)) {
      tRecords.skip('course_not_imported', v1Id, false);
      continue;
    }
    const date = sessionDate(session.date);
    if (!date) {
      tRecords.skip('session_without_date', v1Id, false);
      continue;
    }
    const st = mapAttendanceStatus(r.status);
    if (!st.status) {
      tRecords.skip(str(r.status) ? 'status_unknown' : 'status_empty', v1Id, false);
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
      tRecords.skip(direct || relationId(r.roster) ? 'student_not_imported' : 'student_unresolved', v1Id, false);
      continue;
    }
    if (!enrolled.has(`${courseId}\0${studentId}`)) {
      tRecords.skip('student_not_enrolled', v1Id, false);
      continue;
    }
    const key = `${courseId}\0${date}\0${studentId}`;
    const prev = kept.get(key);
    let sectionId = '';
    if (sections) {
      const m = sections.resolver.resolve(v1Course, str(r.section) || str(session.section));
      sectionId = m.id ?? '';
      if (!m.empty && !m.id) tRecords.note('section_unmatched_left_whole_course', v1Id);
    }
    const entry: Kept = { row: r, session, status: st.status, courseId, v1Course, date, studentId, sectionId };
    if (st.viaSynonym) tRecords.note('sick_or_permission_mapped_to_excused', v1Id);
    if (prev) {
      tRecords.skip('duplicate_student_same_date', newer(prev.row, r) >= 0 ? str(prev.row.id) : v1Id, false);
      if (newer(prev.row, r) < 0) kept.set(key, entry);
    } else kept.set(key, entry);
  }

  // One v2 session per course + date (and per class when sections are mapped).
  const groups = new Map<string, Kept[]>();
  const classesOfDay = new Map<string, Set<string>>();
  for (const k of kept.values()) {
    const day = `${k.v1Course}\0${k.date}`;
    groups.set(`${day}\0${k.sectionId}`, [...(groups.get(`${day}\0${k.sectionId}`) ?? []), k]);
    classesOfDay.set(day, (classesOfDay.get(day) ?? new Set()).add(k.sectionId));
  }

  // Sessions the section mapping (stage 3) split per class: `<legacy id>-<v2 section id>`.
  const splitsOf = new Map<string, string[]>();
  for (const id of existingSessions.keys()) {
    const m = /^(v1-att-.+?-\d{4}-\d{2}-\d{2})-(.+)$/.exec(id);
    if (m) splitsOf.set(m[1], [...(splitsOf.get(m[1]) ?? []), id]);
  }

  for (const [gkey, list] of groups) {
    const [v1Course, date, groupSection] = gkey.split('\0');
    const legacyId = `${V1_ID_PREFIX}att-${v1Course}-${date}`;
    const splits = splitsOf.get(legacyId);
    if (!sections && splits) {
      // Plain stage 2 after the section mapping ran: that day now lives in per class sessions. Do not add a second,
      // merged session next to them. Records that are already there count as present; missing ones need stage 3.
      tSessions.read += 1;
      if (!groupSection) {
        tSessions.unchanged += splits.length + (existingSessions.has(legacyId) ? 1 : 0);
        tSessions.note('day_already_split_by_class_mapping', legacyId);
      }
      for (const k of list) {
        const here = [legacyId, ...splits].some((sid) => existingRecords.has(`${sid}-${k.studentId}`));
        if (here) tRecords.unchanged += 1;
        else tRecords.skip('day_split_by_class_mapping_rerun_stage_3', str(k.row.id), false);
      }
      continue;
    }
    // The legacy id stays for the whole-course group and for a day with a single class.
    const sessId = groupSection && (classesOfDay.get(`${v1Course}\0${date}`)?.size ?? 1) > 1 ? `${legacyId}-${groupSection}` : legacyId;
    tSessions.read += 1;
    const sessionsOfDay = [...new Map(list.map((k) => [str(k.session.id), k.session])).values()].sort(
      (a, b) => num(a.week) - num(b.week) || str(a.created).localeCompare(str(b.created)) || str(a.id).localeCompare(str(b.id))
    );
    const title = sessionsOfDay.map((s) => str(s.topic) || str(s.title)).find(Boolean)?.slice(0, 200);
    if (!title) tSessions.note('title_fallback_used', sessId);
    if (groupSection) tSessions.note('session_mapped_to_class', sessId);

    let ok = true;
    const cur = existingSessions.get(sessId);
    if (cur) {
      if (sections && groupSection && !cur.sectionId) {
        // Earlier import left the whole course; fill the class. A class somebody set in v2 is never changed.
        ok = await guarded(tx, tSessions, sessId, async (sp) => {
          await sp.update(attendanceSessions).set({ sectionId: groupSection, updatedAt: new Date() }).where(eq(attendanceSessions.id, sessId));
        });
        if (ok) tSessions.updated += 1;
      } else tSessions.unchanged += 1;
    } else {
      const first = list[0];
      const created = parsePbDate(sessionsOfDay[0]?.created) ?? new Date();
      ok = await guarded(tx, tSessions, sessId, async (sp) => {
        await sp.insert(attendanceSessions).values({
          id: sessId,
          courseId: first.courseId,
          title: title ?? `Pertemuan ${date}`,
          date,
          sectionId: groupSection || null,
          createdAt: created,
          updatedAt: created,
        });
      });
      if (ok) {
        tSessions.inserted += 1;
        existingSessions.set(sessId, { id: sessId, courseId: first.courseId, title: title ?? `Pertemuan ${date}`, date, sectionId: groupSection || null, createdAt: created, updatedAt: created });
      }
    }
    for (const k of list) {
      const rid = `${sessId}-${k.studentId}`;
      if (!ok) {
        tRecords.skip('session_write_failed', str(k.row.id), false);
        continue;
      }
      if (existingRecords.has(rid)) {
        tRecords.unchanged += 1;
        continue;
      }
      // A record that an earlier run put into the merged whole-course session moves to its class session.
      const legacyRid = `${legacyId}-${k.studentId}`;
      if (sections && sessId !== legacyId && sessionOfRecord.get(legacyRid) === legacyId) {
        const moved = await guarded(tx, tRecords, str(k.row.id), async (sp) => {
          await sp.update(attendanceRecords).set({ id: rid, sessionId: sessId }).where(eq(attendanceRecords.id, legacyRid));
        });
        if (moved) {
          tRecords.updated += 1;
          tRecords.note('record_moved_to_class_session', str(k.row.id));
          existingRecords.delete(legacyRid);
          existingRecords.add(rid);
          sessionOfRecord.delete(legacyRid);
          sessionOfRecord.set(rid, sessId);
        }
        continue;
      }
      const created = parsePbDate(k.row.created) ?? new Date();
      const updated = parsePbDate(k.row.updated) ?? created;
      const good = await guarded(tx, tRecords, str(k.row.id), async (sp) => {
        await sp.insert(attendanceRecords).values({ id: rid, sessionId: sessId, studentId: k.studentId, status: k.status, createdAt: created, updatedAt: updated });
      });
      if (good) {
        tRecords.inserted += 1;
        existingRecords.add(rid);
        sessionOfRecord.set(rid, sessId);
      }
    }
  }

  if (!sections) return;
  // A legacy merged session that no group uses any more: remove it when the move left it empty. It is an import
  // artifact; if somebody added records to it in v2 it stays (and still counts as present).
  const usedIds = new Set<string>();
  for (const gkey of groups.keys()) {
    const [v1Course, date, groupSection] = gkey.split('\0');
    const legacyId = `${V1_ID_PREFIX}att-${v1Course}-${date}`;
    usedIds.add(groupSection && (classesOfDay.get(`${v1Course}\0${date}`)?.size ?? 1) > 1 ? `${legacyId}-${groupSection}` : legacyId);
  }
  for (const [day, classes] of classesOfDay) {
    if (classes.size < 2) continue;
    const [v1Course, date] = day.split('\0');
    const legacyId = `${V1_ID_PREFIX}att-${v1Course}-${date}`;
    if (usedIds.has(legacyId) || !existingSessions.has(legacyId)) continue;
    const [left] = await tx.select({ n: sql<number>`count(*)::int` }).from(attendanceRecords).where(eq(attendanceRecords.sessionId, legacyId));
    if (left.n === 0) {
      const ok = await guarded(tx, tSessions, legacyId, async (sp) => {
        await sp.delete(attendanceSessions).where(eq(attendanceSessions.id, legacyId));
      });
      if (ok) tSessions.note('legacy_merged_session_removed', legacyId, true);
    } else {
      tSessions.unchanged += 1;
      tSessions.note('legacy_merged_session_kept_has_other_records', legacyId, true);
    }
  }
}
