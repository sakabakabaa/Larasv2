// One-way LARAS v1 -> Larasv2 import. Stage 1: users, courses, class sections, enrollments (this file).
// Stage 2: weekly plan, assignments, submissions, attendance (importerStage2.ts).
// Stage 3: section mapping of stage 2 data, gradebook, live classes (importerStage3.ts, sectionMap.ts). Opt-in.
// Stage 4: library files and submission attachments, with their blobs (importerStage4.ts, filesSource.ts, blobStore.ts). Opt-in.
// Stage 5: live class content (activity elements) and results (answers, scores) (importerStage5.ts, liveContent.ts). Opt-in.
import { eq, like, sql } from 'drizzle-orm';
import { courseSections, courses, enrollments, users } from '../../server/db/schema.ts';
import { checkDatabaseHealth, closeDatabase, getDb, getDriverKind, runMigrations } from '../../server/db/client.ts';
import { V1Source } from './v1Source.ts';
import { ImportAbort } from './abort.ts';
import { dbReason, guarded, type Tx } from './dbUtil.ts';
import { UNMAPPED_STAGE2, UNMAPPED_STAGE3, UNMAPPED_STAGE4, UNMAPPED_STAGE5, classifyNotImported } from './notImported.ts';
import { importAssignments, importAttendance, importSubmissions, importWeeklyPlan } from './importerStage2.ts';
import { importGradebook, importLive } from './importerStage3.ts';
import { importLiveContent } from './importerStage5.ts';
import { buildSectionResolver } from './sectionMap.ts';
import { planFiles, runBlobs, writeFiles, type FilesContext } from './importerStage4.ts';
import { FileSource } from './filesSource.ts';
import { createV2BlobStore, type BlobStore } from './blobStore.ts';
import { TableReport, emptyBlobSummary, emptyLiveContentSummary, type Comparison, type ImportReport, type UnmappedFields } from './report.ts';
import {
  DEFAULT_ACCENT,
  DEFAULT_COVER_IMAGE,
  V1_ID_PREFIX,
  buildCourseDetails,
  computeInitials,
  deriveWeights,
  isValidEmail,
  mapAssessments,
  mapCpl,
  mapCpmk,
  mapLanguage,
  mapPassword,
  mapRole,
  mapSubCpmk,
  mergeMissing,
  normalizeV1SectionName,
  parsePbDate,
  relationId,
  semesterLabel,
  str,
  bool,
  countUnmapped,
  targetId,
  type Row,
} from './transform.ts';

export const ALL_STAGES = [
  'users', 'courses', 'sections', 'enrollments',
  'weeklyplan', 'assignments', 'submissions', 'attendance',
  'sectionmap', 'gradebook', 'live',
  'libraryfiles', 'submissionfiles',
  'livecontent', 'liveresults',
] as const;
export type Stage = (typeof ALL_STAGES)[number];

/** Stage numbers usable in --stages: `1` users..enrollments, `2` weeklyplan..attendance, `3` sectionmap, gradebook, live, `4` libraryfiles, submissionfiles, `5` livecontent, liveresults. */
export const STAGE_GROUPS: Record<string, readonly Stage[]> = {
  '1': ['users', 'courses', 'sections', 'enrollments'],
  '2': ['weeklyplan', 'assignments', 'submissions', 'attendance'],
  '3': ['sectionmap', 'gradebook', 'live'],
  '4': ['libraryfiles', 'submissionfiles'],
  '5': ['livecontent', 'liveresults'],
};

/** Without --stages: stages 1 and 2. Stage 3 changes data stage 2 wrote earlier, so it is opt-in (`--stages 3`). */
export const DEFAULT_STAGES: readonly Stage[] = [...STAGE_GROUPS['1'], ...STAGE_GROUPS['2']];

/** Expands stage numbers (`3`) and stage names into a list of stage names, or returns the unknown tokens. */
export function parseStageList(list: string[]): { stages: Stage[]; unknown: string[] } {
  const out: Stage[] = [];
  const unknown: string[] = [];
  for (const raw of list) {
    const t = raw.trim().toLowerCase().replace(/^stage/, '');
    if (STAGE_GROUPS[t]) out.push(...STAGE_GROUPS[t]);
    else if ((ALL_STAGES as readonly string[]).includes(t)) out.push(t as Stage);
    else unknown.push(raw);
  }
  return { stages: [...new Set(out)], unknown };
}


export interface ImportOptions {
  snapshotPath: string;
  stages?: Stage[];
  commit?: boolean;
  /** Commit even when some rows failed (default: any failure rolls everything back). */
  allowPartial?: boolean;
  /** Skip running migrations first (the server runs them at startup). */
  skipMigrations?: boolean;
  /** Stage 4: the PocketBase `storage` directory (<collectionId>/<recordId>/<file>). Required for stage 4. */
  v1FilesDir?: string;
  /** Stage 4: v1 table -> PocketBase collection id, for when `_collections` of the snapshot does not give it. */
  v1Collections?: Record<string, string>;
  /** Stage 4: object storage. Default: the v2 storage service (Supabase private bucket). Tests inject an in-memory store. */
  blobStore?: BlobStore;
  /** Stage 4: parallel uploads (default 4). */
  uploadConcurrency?: number;
}

export const DEFAULT_UPLOAD_CONCURRENCY = 4;

class Rollback extends Error {}

export { dbReason, ImportAbort };

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ users

type ExistingUser = typeof users.$inferSelect;

async function importUsers(tx: Tx, src: V1Source, rep: { t: TableReport; admins: number }): Promise<void> {
  const t = rep.t;
  const rows = src.users();
  const existing = await tx.select().from(users);
  const byId = new Map<string, ExistingUser>();
  const emailIdx = new Map<string, string>();
  const nimIdx = new Map<string, string>();
  for (const u of existing) {
    byId.set(u.id, u);
    emailIdx.set(u.email.toLowerCase(), u.id);
    if (u.nim) nimIdx.set(u.nim.toLowerCase(), u.id);
  }

  for (const r of rows) {
    t.read += 1;
    const v1Id = str(r.id);
    const id = targetId(v1Id);
    const role = mapRole(r.role);
    if (role === 'admin') {
      rep.admins += 1;
      t.skip('admin_not_imported', v1Id, false);
      continue;
    }
    if (!role) {
      t.skip('unknown_role', v1Id);
      continue;
    }

    const nim = str(r.nim) || null;
    let email = str(r.email).toLowerCase();
    let emailSynthesized = false;
    if (!isValidEmail(email)) {
      if (role === 'mahasiswa' && nim) {
        // Same fallback the v2 roster activation uses.
        email = `${nim.toLowerCase()}@laraslernen.com`;
        emailSynthesized = true;
      } else {
        t.skip(email ? 'invalid_email' : 'missing_email', v1Id);
        continue;
      }
    }
    let name = str(r.name);
    if (!name) {
      name = nim ?? email.split('@')[0];
      t.note('name_missing_fallback', v1Id);
    }
    const pw = mapPassword(r.password);
    const recovery = str(r.recoveryEmail).toLowerCase();
    const recoveryEmail = recovery && isValidEmail(recovery) ? recovery : null;
    const created = parsePbDate(r.created) ?? new Date();
    const updated = parsePbDate(r.updated) ?? created;

    const cur = byId.get(id);
    if (!cur) {
      const emailOwner = emailIdx.get(email);
      if (emailOwner && emailOwner !== id) {
        t.skip('email_collision', v1Id);
        continue;
      }
      const nimOwner = nim ? nimIdx.get(nim.toLowerCase()) : undefined;
      if (nimOwner && nimOwner !== id) {
        t.skip('nim_collision', v1Id);
        continue;
      }
      if (pw.kind === 'empty') t.note('empty_password_pending_activation', v1Id);
      if (pw.kind === 'unrecognized') t.note('unrecognized_password_hash_dropped', v1Id);
      if (emailSynthesized) t.note('email_synthesized_from_nim', v1Id);
      const values: typeof users.$inferInsert = {
        id,
        role,
        name,
        email,
        nim,
        initials: computeInitials(name),
        language: mapLanguage(r.language),
        passwordHash: pw.kind === 'bcrypt' ? pw.hash : null,
        passwordHashAlgo: pw.kind === 'bcrypt' ? 'bcrypt' : 'scrypt',
        mustChangePassword: bool(r.mustChangePassword),
        emailVerified: emailSynthesized ? false : bool(r.verified),
        recoveryEmail,
        recoveryEmailVerified: recoveryEmail ? bool(r.recoveryEmailVerified) : false,
        status: 'active',
        createdAt: created,
        updatedAt: updated,
      };
      const ok = await guarded(tx, t, v1Id, async (sp) => {
        await sp.insert(users).values(values);
      });
      if (ok) {
        t.inserted += 1;
        byId.set(id, values as unknown as ExistingUser);
        emailIdx.set(email, id);
        if (nim) nimIdx.set(nim.toLowerCase(), id);
      }
      continue;
    }

    // Already imported: only fill what is still empty. Never touch passwords that exist,
    // email, role, language, flags or anything a person may have changed in v2.
    const patch: Partial<typeof users.$inferInsert> = {};
    if (!cur.name.trim() && name) patch.name = name;
    if (!cur.initials.trim()) patch.initials = computeInitials(cur.name.trim() || name);
    if (!cur.nim && nim) {
      const owner = nimIdx.get(nim.toLowerCase());
      if (owner && owner !== id) t.note('nim_fill_blocked_by_collision', v1Id);
      else patch.nim = nim;
    }
    if (!cur.passwordHash && pw.kind === 'bcrypt') {
      patch.passwordHash = pw.hash;
      patch.passwordHashAlgo = 'bcrypt';
    }
    if (!cur.recoveryEmail && recoveryEmail) {
      patch.recoveryEmail = recoveryEmail;
      patch.recoveryEmailVerified = bool(r.recoveryEmailVerified);
    }
    if (Object.keys(patch).length === 0) {
      t.unchanged += 1;
      continue;
    }
    const ok = await guarded(tx, t, v1Id, async (sp) => {
      await sp.update(users).set({ ...patch, updatedAt: new Date() }).where(eq(users.id, id));
    });
    if (ok) {
      t.updated += 1;
      byId.set(id, { ...cur, ...patch } as ExistingUser);
      if (patch.nim) nimIdx.set(patch.nim.toLowerCase(), id);
    }
  }
}

// ---------------------------------------------------------------- courses

async function importCourses(tx: Tx, src: V1Source, t: TableReport, sub: Record<string, TableReport>): Promise<void> {
  const rows = src.courses();
  const group = (list: Row[]): Map<string, Row[]> => {
    const m = new Map<string, Row[]>();
    for (const r of list) {
      const k = relationId(r.course);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return m;
  };
  const cplAll = src.cpl();
  const cpmkAll = src.cpmk();
  const subAll = src.subCpmk();
  const asmAll = src.assessments();
  const cplBy = group(cplAll);
  const cpmkBy = group(cpmkAll);
  const subBy = group(subAll);
  const asmBy = group(asmAll);
  const cplById = new Map(cplAll.map((r) => [str(r.id), r]));
  const cpmkById = new Map(cpmkAll.map((r) => [str(r.id), r]));
  const courseIds = new Set(rows.map((r) => str(r.id)));
  // Outcome rows count as read; those whose course row is missing are reported as orphans.
  for (const [tt, list] of [[sub.cpl, cplAll], [sub.cpmk, cpmkAll], [sub.sub_cpmk, subAll], [sub.assessments, asmAll]] as Array<[TableReport, Row[]]>) {
    tt.read = list.length;
    for (const r of list) if (!courseIds.has(relationId(r.course))) tt.skip('orphan_course_missing_in_v1', str(r.id));
  }

  const lecturers = new Map<string, string>();
  for (const u of await tx.select({ id: users.id, role: users.role, name: users.name }).from(users).where(like(users.id, `${V1_ID_PREFIX}%`))) {
    if (u.role === 'dosen') lecturers.set(u.id, u.name);
  }
  const existing = new Map((await tx.select().from(courses).where(like(courses.id, `${V1_ID_PREFIX}%`))).map((c) => [c.id, c]));

  // Outcome rows follow their course: same fate (inserted, filled, unchanged, skipped or failed).
  const outcomeCounts = (v1Id: string) => [
    [sub.cpl, (cplBy.get(v1Id) ?? []).length],
    [sub.cpmk, (cpmkBy.get(v1Id) ?? []).length],
    [sub.sub_cpmk, (subBy.get(v1Id) ?? []).length],
    [sub.assessments, (asmBy.get(v1Id) ?? []).length],
  ] as Array<[TableReport, number]>;
  const skipOutcomes = (v1Id: string, reason: string) => outcomeCounts(v1Id).forEach(([tt, n]) => tt.skipMany(reason, n));

  for (const r of rows) {
    t.read += 1;
    const v1Id = str(r.id);
    const id = targetId(v1Id);
    const title = str(r.title) || str(r.code);
    if (!title) {
      t.skip('missing_code_and_title', v1Id);
      skipOutcomes(v1Id, 'course_skipped');
      continue;
    }
    const lecturerId = targetId(relationId(r.owner));
    const lecturerName = lecturers.get(lecturerId);
    if (lecturerName === undefined) {
      t.skip('lecturer_not_imported', v1Id);
      skipOutcomes(v1Id, 'course_skipped');
      continue;
    }

    const cpl = mapCpl(cplBy.get(v1Id) ?? []);
    const cpmk = mapCpmk(cpmkBy.get(v1Id) ?? [], cplById);
    const subCpmk = mapSubCpmk(subBy.get(v1Id) ?? [], cpmkById);
    const assessments = mapAssessments(asmBy.get(v1Id) ?? []);
    const weights = deriveWeights(assessments);
    const details = buildCourseDetails(r);
    const instructor = str(r.lecturerName) || lecturerName;
    const semester = semesterLabel(r.semester, r.academicYear);
    const created = parsePbDate(r.created) ?? new Date();
    const updated = parsePbDate(r.updated) ?? created;
    const unresolved = [...cpmk.filter((c) => !c.cplCode), ...subCpmk.filter((s) => !s.cpmkCode)].length;
    if (unresolved) for (let i = 0; i < unresolved; i += 1) t.note('outcome_parent_code_unresolved', v1Id);
    if (str(r.rps)) t.note('rps_text_not_imported', v1Id);
    if (str(r.rpsFile)) t.note('rps_file_not_imported', v1Id);
    if (str(r.thumbnail)) t.note('thumbnail_not_imported', v1Id);
    if (str(r.workloadNotes)) t.note('workload_notes_no_v2_field', v1Id);
    if (str(r.workloadSksMatch)) t.note('workload_sks_match_no_v2_field', v1Id);

    const cur = existing.get(id);
    if (!cur) {
      const ok = await guarded(tx, t, v1Id, async (sp) => {
        await sp.insert(courses).values({
          id,
          lecturerId,
          code: str(r.code),
          title,
          instructor,
          semester,
          accentColor: DEFAULT_ACCENT,
          coverImage: DEFAULT_COVER_IMAGE,
          scheduleLabel: '',
          nextClassLabel: '',
          meeting: { daysOfWeek: [], startTime: '', endTime: '', room: '' },
          weights,
          cplOutcomes: cpl,
          cpmkOutcomes: cpmk,
          subCpmkOutcomes: subCpmk,
          sections: [],
          assessmentComponents: assessments,
          courseDetails: details,
          studentAILimits: { enabled: true, dailyMessageLimit: 12, usedToday: 0, hintsOnly: true },
          createdAt: created,
          updatedAt: updated,
        });
      });
      if (ok) {
        t.inserted += 1;
        sub.cpl.inserted += cpl.length;
        sub.cpmk.inserted += cpmk.length;
        sub.sub_cpmk.inserted += subCpmk.length;
        sub.assessments.inserted += assessments.length;
      } else {
        skipOutcomes(v1Id, 'course_write_failed');
      }
      continue;
    }

    // Already imported: fill only empty fields and empty lists.
    const patch: Partial<typeof courses.$inferInsert> = {};
    const filled = { cpl: false, cpmk: false, sub: false, asm: false };
    if (!cur.code.trim() && str(r.code)) patch.code = str(r.code);
    if (!cur.title.trim()) patch.title = title;
    if (!cur.instructor.trim()) patch.instructor = instructor;
    if (!cur.semester.trim() && semester) patch.semester = semester;
    if ((cur.cplOutcomes as unknown[]).length === 0 && cpl.length) (patch.cplOutcomes = cpl), (filled.cpl = true);
    if ((cur.cpmkOutcomes as unknown[]).length === 0 && cpmk.length) (patch.cpmkOutcomes = cpmk), (filled.cpmk = true);
    if (((cur.subCpmkOutcomes ?? []) as unknown[]).length === 0 && subCpmk.length) (patch.subCpmkOutcomes = subCpmk), (filled.sub = true);
    if (((cur.assessmentComponents ?? []) as unknown[]).length === 0 && assessments.length) (patch.assessmentComponents = assessments), (filled.asm = true);
    if ((cur.weights as unknown[]).length === 0 && weights.length) patch.weights = weights;
    const merged = mergeMissing((cur.courseDetails ?? {}) as Record<string, unknown>, details as Record<string, unknown>);
    if (merged.changed) patch.courseDetails = merged.merged;
    const flags: boolean[] = [filled.cpl, filled.cpmk, filled.sub, filled.asm];
    const settle = (ok: boolean) =>
      outcomeCounts(v1Id).forEach(([tt, n], i) => {
        if (!ok) tt.skipMany('course_write_failed', n);
        else if (flags[i]) tt.updated += n;
        else tt.unchanged += n;
      });
    if (Object.keys(patch).length === 0) {
      t.unchanged += 1;
      settle(true);
      continue;
    }
    const ok = await guarded(tx, t, v1Id, async (sp) => {
      await sp.update(courses).set({ ...patch, updatedAt: new Date() }).where(eq(courses.id, id));
    });
    if (ok) t.updated += 1;
    settle(ok);
  }
}

// --------------------------------------------------------------- sections

async function importSections(tx: Tx, src: V1Source, t: TableReport): Promise<void> {
  const rows = src.courseSections();
  const courseIds = new Set((await tx.select({ id: courses.id }).from(courses).where(like(courses.id, `${V1_ID_PREFIX}%`))).map((c) => c.id));
  const existing = await tx.select().from(courseSections);
  const byId = new Set(existing.map((s) => s.id));
  const byName = new Map<string, string>(); // `${courseId}\0${lowerName}` -> section id
  const nextOrder = new Map<string, number>();
  for (const s of existing) {
    byName.set(`${s.courseId}\0${s.name.toLowerCase()}`, s.id);
    nextOrder.set(s.courseId, Math.max(nextOrder.get(s.courseId) ?? 0, s.sortOrder + 1));
  }

  for (const r of rows) {
    t.read += 1;
    const v1Id = str(r.id);
    const id = targetId(v1Id);
    const courseId = targetId(relationId(r.course));
    if (!courseIds.has(courseId)) {
      t.skip('course_not_imported', v1Id);
      continue;
    }
    const norm = normalizeV1SectionName(r.name);
    if (!norm.name) {
      t.skip('invalid_name', v1Id);
      continue;
    }
    if (norm.changed) t.note('name_normalized', v1Id, true);
    if (byId.has(id)) {
      t.unchanged += 1;
      continue;
    }
    const key = `${courseId}\0${norm.name.toLowerCase()}`;
    if (byName.has(key)) {
      t.skip('duplicate_name_in_course', v1Id);
      continue;
    }
    const sortOrder = nextOrder.get(courseId) ?? 0;
    const created = parsePbDate(r.created) ?? new Date();
    const ok = await guarded(tx, t, v1Id, async (sp) => {
      await sp.insert(courseSections).values({ id, courseId, name: norm.name as string, sortOrder, createdAt: created, updatedAt: created });
    });
    if (ok) {
      t.inserted += 1;
      byId.add(id);
      byName.set(key, id);
      nextOrder.set(courseId, sortOrder + 1);
    }
  }
}

// ------------------------------------------------------------ enrollments

async function importEnrollments(tx: Tx, src: V1Source, t: TableReport): Promise<void> {
  const rows = src.enrollments();
  const v1Sections = new Map(src.courseSections().map((s) => [str(s.id), s]));
  const courseIds = new Set((await tx.select({ id: courses.id }).from(courses).where(like(courses.id, `${V1_ID_PREFIX}%`))).map((c) => c.id));
  const students = new Set(
    (await tx.select({ id: users.id, role: users.role }).from(users).where(like(users.id, `${V1_ID_PREFIX}%`))).filter((u) => u.role === 'mahasiswa').map((u) => u.id)
  );
  const sectionByName = new Map<string, string>();
  for (const s of await tx.select().from(courseSections)) sectionByName.set(`${s.courseId}\0${s.name.toLowerCase()}`, s.id);
  const existing = await tx.select().from(enrollments);
  const byId = new Map(existing.map((e) => [e.id, e]));
  const pairs = new Set(existing.map((e) => `${e.courseId}\0${e.studentId}`));

  for (const r of rows) {
    t.read += 1;
    const v1Id = str(r.id);
    const id = targetId(v1Id);
    const courseId = targetId(relationId(r.course));
    const studentId = targetId(relationId(r.owner));
    if (!courseIds.has(courseId)) {
      t.skip('course_not_imported', v1Id);
      continue;
    }
    if (!students.has(studentId)) {
      t.skip('student_not_imported', v1Id);
      continue;
    }
    // Map the v1 section through the (normalized) class name of the same course.
    let sectionId: string | null = null;
    const v1SectionId = relationId(r.section);
    if (v1SectionId) {
      const v1Section = v1Sections.get(v1SectionId);
      const norm = v1Section && relationId(v1Section.course) === relationId(r.course) ? normalizeV1SectionName(v1Section.name) : null;
      sectionId = (norm?.name && sectionByName.get(`${courseId}\0${norm.name.toLowerCase()}`)) || null;
      if (!sectionId) t.note('section_unmapped_left_unassigned', v1Id);
    }
    const cur = byId.get(id);
    if (!cur) {
      if (pairs.has(`${courseId}\0${studentId}`)) {
        t.skip('already_enrolled_under_other_id', v1Id);
        continue;
      }
      const enrolledAt = parsePbDate(r.created) ?? new Date();
      const ok = await guarded(tx, t, v1Id, async (sp) => {
        await sp.insert(enrollments).values({ id, courseId, studentId, status: 'active', sectionId, enrolledAt, createdAt: enrolledAt, updatedAt: enrolledAt });
      });
      if (ok) {
        t.inserted += 1;
        pairs.add(`${courseId}\0${studentId}`);
        byId.set(id, { id, courseId, studentId, status: 'active', sectionId, enrolledAt, createdAt: enrolledAt, updatedAt: enrolledAt });
      }
      continue;
    }
    // Existing: only fill a missing class. Never change status or an assigned class.
    if (!cur.sectionId && sectionId) {
      const ok = await guarded(tx, t, v1Id, async (sp) => {
        await sp.update(enrollments).set({ sectionId, updatedAt: new Date() }).where(eq(enrollments.id, id));
      });
      if (ok) {
        t.updated += 1;
        byId.set(id, { ...cur, sectionId });
      }
    } else {
      t.unchanged += 1;
    }
  }
}

// ------------------------------------------------------------ orchestrator

async function countOne(tx: Tx, query: ReturnType<typeof sql>): Promise<number> {
  const res = await tx.execute(query);
  const rows = (Array.isArray(res) ? res : (res as unknown as { rows: unknown[] }).rows) as Array<{ n: number }>;
  return Number(rows[0]?.n ?? 0);
}

async function countPrefixed(tx: Tx, table: 'users' | 'courses' | 'course_sections' | 'enrollments' | 'assignments' | 'submissions'): Promise<number> {
  return countOne(tx, sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE id LIKE ${V1_ID_PREFIX + '%'}`);
}

export async function runImport(opts: ImportOptions): Promise<ImportReport> {
  const wanted = new Set<Stage>(opts.stages && opts.stages.length ? opts.stages : DEFAULT_STAGES);
  const stages = ALL_STAGES.filter((s) => wanted.has(s));
  const commit = Boolean(opts.commit);

  if (!process.env.DATABASE_URL?.trim() && !process.env.PGLITE_DATA_DIR?.trim()) {
    throw new ImportAbort('Set DATABASE_URL (or PGLITE_DATA_DIR) explicitly: the importer will not fall back to the default local database.');
  }
  const wantsFiles = stages.includes('libraryfiles') || stages.includes('submissionfiles');
  if (wantsFiles && !opts.v1FilesDir) throw new ImportAbort('Stage 4 needs --v1-files <the PocketBase storage directory>.');
  const src = new V1Source(opts.snapshotPath);
  try {
    getDb();
    try {
      await checkDatabaseHealth();
    } catch (err) {
      throw new ImportAbort(`Target database is not reachable (${dbReason(err)}).`);
    }
    if (!opts.skipMigrations) await runMigrations();

    const tUsers = new TableReport('users', 'users', 'users');
    const tCourses = new TableReport('courses', 'courses', 'courses');
    const outcomeTables = {
      cpl: new TableReport('courses', 'cpl', 'courses.cpl_outcomes'),
      cpmk: new TableReport('courses', 'cpmk', 'courses.cpmk_outcomes'),
      sub_cpmk: new TableReport('courses', 'sub_cpmk', 'courses.sub_cpmk_outcomes'),
      assessments: new TableReport('courses', 'assessments', 'courses.assessment_components'),
    };
    const tSections = new TableReport('sections', 'course_sections', 'course_sections');
    const tEnroll = new TableReport('enrollments', 'enrollments', 'enrollments');
    // The section mapping re-runs the weekly plan and attendance steps in section aware mode: report them under it.
    const mapSections = stages.includes('sectionmap');
    const tPlan = new TableReport(mapSections ? 'sectionmap' : 'weeklyplan', 'class_sessions', 'courses.sections');
    const tAsg = new TableReport('assignments', 'assignments', 'assignments');
    const tSub = new TableReport('submissions', 'assignment_submissions', 'submissions');
    const attStage = mapSections ? 'sectionmap' : 'attendance';
    const tAttSessions = new TableReport(attStage, 'attendance (distinct course+date)', 'attendance_sessions');
    const tAtt = new TableReport(attStage, 'attendance', 'attendance_records');
    const tCols = new TableReport('gradebook', 'grade_components', 'gradebook_columns');
    const tEntries = new TableReport('gradebook', 'grade_entries', 'gradebook_entries');
    const tLive = new TableReport('live', 'scheduled_classes', 'live_sessions');
    const tLiveActs = new TableReport('live', 'scheduled_class_activities', 'live_sessions.activities (title and minutes only)');
    const tLiveAttempts = new TableReport('live', 'scheduled_class_participants', 'live_attempts');
    const tLibFiles = new TableReport('libraryfiles', 'file_library', 'course_files');
    const tLiveContent = new TableReport('livecontent', 'scheduled_class_activities (content)', 'live_sessions.elements, activities, versions');
    const tLiveResults = new TableReport('liveresults', 'scheduled_activity_attempts', 'live_attempts.answers, score, submitted_at');
    const tSubFiles = new TableReport('submissionfiles', 'assignment_submissions (attachments)', 'submissions.attachment_storage_path');
    const tables: TableReport[] = [];
    const unmappedFields: UnmappedFields[] = [];
    const unmapped = (table: string, rows: Parameters<typeof countUnmapped>[0], fields: readonly string[] = UNMAPPED_STAGE2[table] ?? UNMAPPED_STAGE3[table] ?? []) =>
      unmappedFields.push({ table, fields: countUnmapped(rows, fields) });
    let files: { ctx: FilesContext; orphansPending: boolean } | undefined;
    if (wantsFiles) {
      const concurrency = Math.max(1, Math.min(16, Math.floor(opts.uploadConcurrency ?? DEFAULT_UPLOAD_CONCURRENCY)));
      const collections = { ...src.collectionIds(['file_library', 'assignment_submissions']), ...(opts.v1Collections ?? {}) };
      files = {
        ctx: {
          source: new FileSource(opts.v1FilesDir as string, collections),
          store: commit ? opts.blobStore ?? createV2BlobStore() : null,
          concurrency,
          summary: emptyBlobSummary(concurrency),
        },
        orphansPending: commit,
      };
    }
    const fileReports = {
      library: stages.includes('libraryfiles') ? tLibFiles : null,
      submissions: stages.includes('submissionfiles') ? tSubFiles : null,
    };
    // Stage 4 alone: plan and upload before the transaction, so it never sits open during a long upload.
    // Together with stages 1 to 3 the rows it needs only exist inside the transaction, so it runs there.
    const earlier = stages.some((s) => !['libraryfiles', 'submissionfiles'].includes(s));
    let prePlan: Awaited<ReturnType<typeof planFiles>> | undefined;
    if (files && !earlier) {
      prePlan = await planFiles(getDb() as unknown as Tx, src, files.ctx, fileReports);
      await runBlobs(prePlan, files.ctx);
    }
    let linkedBlobs = 0;
    const admins = { t: tUsers, admins: 0 };
    const comparison: Comparison[] = [];
    let blocked = false;

    const report: ImportReport = {
      mode: commit ? 'commit' : 'dry-run',
      committed: false,
      driver: getDriverKind() ?? 'unknown',
      stages,
      tables,
      notImported: classifyNotImported(src.tableCounts(), stages),
      adminAccountsNotImported: 0,
      blobs: files?.ctx.summary,
      unmappedFields,
      comparison,
      stageFailures: {},
      ok: false,
    };

    const db = getDb();
    try {
      await db.transaction(async (tx) => {
        if (stages.includes('users')) {
          await importUsers(tx, src, admins);
          tables.push(tUsers);
        }
        if (stages.includes('courses')) {
          await importCourses(tx, src, tCourses, outcomeTables);
          tables.push(tCourses, ...Object.values(outcomeTables));
        }
        if (stages.includes('sections')) {
          await importSections(tx, src, tSections);
          tables.push(tSections);
        }
        if (stages.includes('enrollments')) {
          await importEnrollments(tx, src, tEnroll);
          tables.push(tEnroll);
        }
        const sectionAware = mapSections ? { resolver: await buildSectionResolver(tx, src) } : undefined;
        if (stages.includes('weeklyplan') || mapSections) {
          await importWeeklyPlan(tx, src, tPlan, sectionAware);
          tables.push(tPlan);
          unmapped('class_sessions', src.classSessions());
        }
        if (stages.includes('assignments')) {
          await importAssignments(tx, src, tAsg);
          tables.push(tAsg);
          unmapped('assignments', src.assignments());
        }
        if (stages.includes('submissions')) {
          await importSubmissions(tx, src, tSub);
          tables.push(tSub);
          unmapped('assignment_submissions', src.assignmentSubmissions());
        }
        if (stages.includes('attendance') || mapSections) {
          await importAttendance(tx, src, tAttSessions, tAtt, sectionAware);
          tables.push(tAttSessions, tAtt);
          unmapped('attendance', src.attendance(), (UNMAPPED_STAGE2.attendance ?? []).filter((f) => !(mapSections && f === 'section')));
        }
        if (stages.includes('gradebook')) {
          await importGradebook(tx, src, tCols, tEntries);
          tables.push(tCols, tEntries);
          unmapped('grade_components', src.gradeComponents());
          unmapped('grade_entries', src.gradeEntries());
        }
        if (stages.includes('live')) {
          await importLive(tx, src, sectionAware?.resolver ?? (await buildSectionResolver(tx, src)), tLive, tLiveAttempts, tLiveActs);
          tables.push(tLive, tLiveActs, tLiveAttempts);
          unmapped('scheduled_classes', src.scheduledClasses());
          unmapped('scheduled_class_activities', src.scheduledClassActivities(), stages.includes('livecontent') ? UNMAPPED_STAGE5.scheduled_class_activities : undefined);
        }
        if (files) {
          const plan = prePlan ?? (await planFiles(tx, src, files.ctx, fileReports));
          if (!prePlan) await runBlobs(plan, files.ctx);
          linkedBlobs = await writeFiles(tx, plan, files.ctx);
          if (fileReports.library) {
            tables.push(tLibFiles);
            unmapped('file_library', src.fileLibraryRows(), UNMAPPED_STAGE4.file_library);
          }
          if (fileReports.submissions) tables.push(tSubFiles);
        }

        const wantsContent = stages.includes('livecontent');
        const wantsResults = stages.includes('liveresults');
        if (wantsContent || wantsResults) {
          report.liveContent = emptyLiveContentSummary();
          await importLiveContent(tx, src, { content: wantsContent, results: wantsResults }, tLiveContent, tLiveResults, report.liveContent);
          if (wantsContent) {
            tables.push(tLiveContent);
            // with stage 5 the activity content columns are mapped; the live stage above reports them as lost otherwise
            if (!stages.includes('live')) unmapped('scheduled_class_activities', src.scheduledClassActivities(), UNMAPPED_STAGE5.scheduled_class_activities);
          }
          if (wantsResults) tables.push(tLiveResults);
        }

        const add = async (label: string, t: TableReport, table: Parameters<typeof countPrefixed>[1]) => {
          const actual = await countPrefixed(tx, table);
          const expected = t.presentInTarget;
          comparison.push({ label, source: t.read, skipped: t.skippedTotal, failed: t.failed.length, expectedInTarget: expected, actualInTarget: actual, ok: expected === actual });
        };
        if (stages.includes('users')) await add('users', tUsers, 'users');
        if (stages.includes('courses')) await add('courses', tCourses, 'courses');
        if (stages.includes('sections')) await add('course_sections', tSections, 'course_sections');
        if (stages.includes('enrollments')) await add('enrollments', tEnroll, 'enrollments');
        const addSql = async (label: string, t: TableReport, query: ReturnType<typeof sql>) => {
          const actual = await countOne(tx, query);
          comparison.push({ label, source: t.read, skipped: t.skippedTotal, failed: t.failed.length, expectedInTarget: t.presentInTarget, actualInTarget: actual, ok: t.presentInTarget === actual });
        };
        const like1 = V1_ID_PREFIX + '%';
        if (stages.includes('weeklyplan') || mapSections) {
          await addSql(
            'courses.sections (weekly plan entries)',
            tPlan,
            sql`SELECT count(*)::int AS n FROM courses c, jsonb_array_elements(c.sections) e WHERE c.id LIKE ${like1} AND e->>'id' LIKE ${like1}`
          );
        }
        if (stages.includes('assignments')) await add('assignments', tAsg, 'assignments');
        if (stages.includes('submissions')) await add('submissions', tSub, 'submissions');
        if (stages.includes('attendance') || mapSections) {
          await addSql('attendance_sessions', tAttSessions, sql`SELECT count(*)::int AS n FROM attendance_sessions WHERE id LIKE ${V1_ID_PREFIX + 'att-%'}`);
          await addSql('attendance_records', tAtt, sql`SELECT count(*)::int AS n FROM attendance_records WHERE id LIKE ${V1_ID_PREFIX + 'att-%'}`);
        }

        if (stages.includes('gradebook')) {
          await addSql('gradebook_columns', tCols, sql`SELECT count(*)::int AS n FROM gradebook_columns WHERE id LIKE ${like1}`);
          await addSql('gradebook_entries', tEntries, sql`SELECT count(*)::int AS n FROM gradebook_entries WHERE id LIKE ${like1}`);
        }
        if (stages.includes('live')) {
          await addSql('live_sessions', tLive, sql`SELECT count(*)::int AS n FROM live_sessions WHERE id LIKE ${like1}`);
          await addSql('live_attempts', tLiveAttempts, sql`SELECT count(*)::int AS n FROM live_attempts WHERE id LIKE ${like1}`);
        }

        if (fileReports.library) {
          await addSql('course_files (library)', tLibFiles, sql`SELECT count(*)::int AS n FROM course_files WHERE id LIKE ${like1}`);
        }
        if (fileReports.submissions) {
          await addSql('submission attachments', tSubFiles, sql`SELECT count(*)::int AS n FROM submissions WHERE id LIKE ${like1} AND attachment_storage_path IS NOT NULL`);
        }

        for (const t of tables) if (t.failed.length) report.stageFailures[t.stage] = (report.stageFailures[t.stage] ?? 0) + t.failed.length;
        report.adminAccountsNotImported = admins.admins;
        const failedRows = Object.values(report.stageFailures).reduce((a, b) => a + b, 0);
        blocked = failedRows > 0 && !opts.allowPartial;
        report.ok = failedRows === 0 && comparison.every((c) => c.ok);
        if (!commit || blocked) throw new Rollback();
        report.committed = true;
      });
    } catch (err) {
      if (!(err instanceof Rollback)) throw err;
    }
    // Blobs are uploaded before the rows are written. Whatever no committed row points to is an orphan: harmless
    // (the next run reuses it, same key) but counted.
    if (files?.orphansPending) files.ctx.summary.orphanBlobs = report.committed ? files.ctx.summary.uploaded - linkedBlobs : files.ctx.summary.uploaded;
    return report;
  } finally {
    src.close();
  }
}

export { closeDatabase };
