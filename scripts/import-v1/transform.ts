// Pure v1 -> v2 mapping helpers. No database access here, so they are easy to test.
import { SECTION_NAME_MAX, normalizeSectionName } from '../../src/shared/courseSections.ts';
import type {
  AssessmentComponent,
  CourseDetails,
  CPLOutcome,
  CPMKOutcome,
  GradeWeight,
  SubCPMKOutcome,
} from '../../src/types/lms.ts';

export const V1_ID_PREFIX = 'v1-';
export const targetId = (v1Id: string): string => `${V1_ID_PREFIX}${v1Id}`;

export type Row = Record<string, unknown>;

export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
export const bool = (v: unknown): boolean => v === true || v === 1 || v === '1' || v === 'true';
export function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** PocketBase relation fields are a plain id, or a JSON array of ids when the field allows many. */
export function relationId(v: unknown): string {
  const s = str(v);
  if (!s) return '';
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      return Array.isArray(arr) && typeof arr[0] === 'string' ? arr[0].trim() : '';
    } catch {
      return '';
    }
  }
  return s;
}

/** PocketBase stores dates as "2026-03-01 08:00:00.000Z". Returns null when empty or unparsable. */
export function parsePbDate(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isValidEmail = (s: string): boolean => EMAIL_RE.test(s);

/** Same formula the roster activation code uses (server/repositories/enrollmentsRepo.ts). */
export function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? 'S') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase();
}

const BCRYPT_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
export type PasswordMapping =
  | { kind: 'bcrypt'; hash: string }
  | { kind: 'empty' }
  | { kind: 'unrecognized' };

export function mapPassword(raw: unknown): PasswordMapping {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return { kind: 'empty' };
  return BCRYPT_RE.test(s) ? { kind: 'bcrypt', hash: s } : { kind: 'unrecognized' };
}

export type V2Role = 'dosen' | 'mahasiswa';
export function mapRole(v1Role: unknown): V2Role | 'admin' | null {
  const r = str(v1Role).toLowerCase();
  if (r === 'faculty') return 'dosen';
  if (r === 'student') return 'mahasiswa';
  if (r === 'admin') return 'admin';
  return null;
}

export function mapLanguage(v: unknown): 'id' | 'en' | 'de' {
  const l = str(v).toLowerCase();
  return l === 'en' || l === 'de' ? l : 'id';
}

/**
 * Returns a valid class name. `changed` is true when the stored v1 name had to be altered
 * beyond trimming/collapsing whitespace. `name` is null when nothing usable remains.
 */
export function normalizeV1SectionName(raw: unknown): { name: string | null; changed: boolean } {
  const direct = normalizeSectionName(raw);
  const original = typeof raw === 'string' ? raw : '';
  if (direct) return { name: direct, changed: direct !== original };
  const cleaned = original
    .replace(/[^\p{L}\p{N} _-]/gu, '-')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, SECTION_NAME_MAX)
    .trim();
  const again = normalizeSectionName(cleaned);
  return { name: again, changed: true };
}

// ---------------------------------------------------------------- courses

const orderKey = (a: Row, b: Row): number =>
  num(a.order) - num(b.order) || str(a.created).localeCompare(str(b.created)) || str(a.id).localeCompare(str(b.id));

export const sortV1 = (rows: Row[]): Row[] => [...rows].sort(orderKey);

export function mapCpl(rows: Row[]): CPLOutcome[] {
  return sortV1(rows).map((r) => ({ code: str(r.code), description: str(r.description) }));
}

export function mapCpmk(rows: Row[], cplRowsById: Map<string, Row>): CPMKOutcome[] {
  return sortV1(rows).map((r) => {
    const out: CPMKOutcome = {
      code: str(r.code),
      cplCode: str(cplRowsById.get(relationId(r.cpl))?.code),
      description: str(r.description),
      linkedSectionIds: [],
    };
    const taxonomy = num(r.taxonomy);
    const weight = num(r.weight);
    out.taxonomy = taxonomy > 0 ? taxonomy : null;
    out.weight = weight > 0 ? weight : null;
    const criteria = str(r.criteria);
    if (criteria) out.criteria = criteria;
    return out;
  });
}

export function mapSubCpmk(rows: Row[], cpmkRowsById: Map<string, Row>): SubCPMKOutcome[] {
  return sortV1(rows).map((r) => ({
    code: str(r.code),
    cpmkCode: str(cpmkRowsById.get(relationId(r.cpmk))?.code),
    description: str(r.description),
  }));
}

export function mapAssessments(rows: Row[]): AssessmentComponent[] {
  return sortV1(rows).map((r) => {
    const code = str(r.code);
    const description = str(r.description);
    const weight = num(r.weight);
    const bonusMax = num(r.bonusMax);
    const out: AssessmentComponent = {
      code,
      title: description || code,
      weight: weight > 0 ? weight : null,
      kind: 'component',
    };
    const componentType = str(r.componentType);
    if (componentType) out.componentType = componentType;
    if (bonusMax > 0) out.bonusMax = bonusMax;
    return out;
  });
}

const WEIGHT_COLORS = ['#3730A3', '#6366F1', '#C7D2FE', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];

/** v1 has no separate weights table; the grade weights are the weighted, non-bonus assessments. */
export function deriveWeights(components: AssessmentComponent[]): GradeWeight[] {
  return components
    .filter((c) => (c.weight ?? 0) > 0 && !(c.bonusMax && c.bonusMax > 0) && c.componentType?.toLowerCase() !== 'bonus')
    .map((c, i) => ({ category: c.title, weight: c.weight as number, color: WEIGHT_COLORS[i % WEIGHT_COLORS.length] }));
}

function workloadBreakdown(v: unknown): string | undefined {
  if (v == null || v === '') return undefined;
  if (typeof v === 'string') return v.trim() || undefined;
  return JSON.stringify(v);
}

export function buildCourseDetails(c: Row): CourseDetails {
  const d: CourseDetails = {};
  const credits = num(c.credits);
  if (credits > 0) d.credits = credits;
  const text: Array<[keyof CourseDetails, string]> = [
    ['prerequisites', 'prerequisites'],
    ['courseGroup', 'courseGroup'],
    ['academicYear', 'academicYear'],
    ['publishedAt', 'publishedAt'],
    ['description', 'description'],
    ['syllabus', 'syllabus'],
    ['strategies', 'strategies'],
    ['demonstrableOutcomes', 'demonstrableOutcomes'],
    ['learningSteps', 'learningSteps'],
    ['assessmentNotes', 'assessmentNotes'],
    ['reviewerName', 'reviewerName'],
    ['approverName', 'approverName'],
  ];
  for (const [key, col] of text) {
    const v = str(c[col]);
    if (v) (d as Record<string, unknown>)[key] = v;
  }
  const workload: NonNullable<CourseDetails['workload']> = {};
  const w: Array<['lecture' | 'tutorial' | 'practice' | 'independent' | 'total' | 'ideal', string]> = [
    ['lecture', 'workloadLecture'],
    ['tutorial', 'workloadTutorial'],
    ['practice', 'workloadPractice'],
    ['independent', 'workloadIndependent'],
    ['total', 'workloadTotal'],
    ['ideal', 'workloadIdealHours'],
  ];
  for (const [key, col] of w) {
    const n = num(c[col]);
    if (n > 0) workload[key] = n;
  }
  const breakdown = workloadBreakdown(c.workloadBreakdown);
  if (breakdown) workload.breakdown = breakdown;
  if (Object.keys(workload).length > 0) d.workload = workload;
  return d;
}

/** Fill only the keys the existing details do not have yet (existing values always win). */
export function mergeMissing<T extends Record<string, unknown>>(existing: T, incoming: T): { merged: T; changed: boolean } {
  const merged: Record<string, unknown> = { ...existing };
  let changed = false;
  for (const [k, v] of Object.entries(incoming)) {
    const cur = merged[k];
    const empty = cur === undefined || cur === null || cur === '';
    if (cur && typeof cur === 'object' && !Array.isArray(cur) && v && typeof v === 'object' && !Array.isArray(v)) {
      const sub = mergeMissing(cur as Record<string, unknown>, v as Record<string, unknown>);
      if (sub.changed) {
        merged[k] = sub.merged;
        changed = true;
      }
    } else if (empty) {
      merged[k] = v;
      changed = true;
    }
  }
  return { merged: merged as T, changed };
}

export function semesterLabel(semester: unknown, academicYear: unknown): string {
  const s = str(semester);
  const y = str(academicYear);
  if (!y || s.includes(y)) return s;
  return `${s} ${y}`.trim();
}

export const DEFAULT_COVER_IMAGE = '/src/assets/images/course_data_science_1795599364191.jpg';
export const DEFAULT_ACCENT = '#3730A3';

// ================================================================= stage 2

/** PocketBase multi-relation / json-list columns: a JSON array of ids, or a single plain id. */
export function relationIds(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => str(x)).filter(Boolean);
  const s = str(v);
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      return Array.isArray(arr) ? arr.map((x) => str(x)).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [s];
}

/** Parses a PocketBase json column (stored as text in SQLite). Returns undefined when empty or invalid. */
export function parseJson(v: unknown): unknown {
  if (v == null || v === '') return undefined;
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}

/** True when a v1 column carries a value worth counting (not empty, 0, false, [] or {}). */
export function hasValue(v: unknown): boolean {
  if (v == null || v === false || v === 0) return false;
  if (typeof v === 'string') {
    const s = v.trim();
    return !(s === '' || s === '0' || s === 'false' || s === 'null' || s === '[]' || s === '{}' || s === '""');
  }
  return true;
}

/** Row counts per v1 column that has a value, for columns the importer does not copy. */
export function countUnmapped(rows: Row[], fields: readonly string[]): Array<{ field: string; rows: number }> {
  return fields
    .map((field) => ({ field, rows: rows.reduce((n, r) => n + (hasValue(r[field]) ? 1 : 0), 0) }))
    .filter((f) => f.rows > 0);
}

const WIB_OFFSET_MS = 7 * 3600_000; // Asia/Jakarta is UTC+7 all year (no daylight saving)

/** Splits an instant into the Asia/Jakarta calendar date (YYYY-MM-DD) and a v2 style "h:mm AM/PM" time. */
export function toWib(d: Date): { date: string; time: string } {
  const w = new Date(d.getTime() + WIB_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = w.getUTCHours();
  return {
    date: `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())}`,
    time: `${((h + 11) % 12) + 1}:${pad(w.getUTCMinutes())} ${h >= 12 ? 'PM' : 'AM'}`,
  };
}

/** v1 session dates are stored as "YYYY-MM-DD 00:00:00.000Z" (date only, no timezone shift). */
export function sessionDate(v: unknown): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(v));
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}` ? null : `${m[1]}-${m[2]}-${m[3]}`;
}

export const toIso = (d: Date | null): string | null => (d ? d.toISOString() : null);

// ----------------------------------------------------------- weekly plan

export type SpecialWeekValue = 'normal' | 'uts' | 'uas' | 'khusus';

export function mapSpecialWeek(v: unknown): { value: SpecialWeekValue; guessed: boolean } {
  const s = str(v).toLowerCase();
  if (s === '' || s === 'normal') return { value: 'normal', guessed: false };
  if (s === 'uts' || s === 'uas' || s === 'khusus') return { value: s, guessed: false };
  if (s.includes('tengah') || s === 'midterm') return { value: 'uts', guessed: true };
  if (s.includes('akhir') || s === 'final') return { value: 'uas', guessed: true };
  return { value: 'khusus', guessed: true };
}

const clip = (v: unknown, max: number): string => str(v).slice(0, max);

export interface PlanLookups {
  /** v1 record id -> code, restricted to the same course. */
  cpmk: Map<string, string>;
  sub: Map<string, string>;
  assessment: Map<string, string>;
  /** v1 topics record id -> description (fallback label only). */
  topics: Map<string, string>;
  /** Codes that exist in the target course (v2 may have edited them). */
  known: { cpmk: Set<string>; sub: Set<string>; assessment: Set<string> };
}

export interface MappedSession {
  section: Record<string, unknown>;
  unresolved: number;
  specialGuessed: boolean;
  topicFromTopics: boolean;
  dateInvalid: boolean;
}

function codesFor(ids: string[], byId: Map<string, string>, known: Set<string>): { codes: string[]; unresolved: number } {
  const out: string[] = [];
  let unresolved = 0;
  for (const id of ids) {
    const code = byId.get(id);
    if (code && known.has(code)) {
      if (!out.includes(code)) out.push(code);
    } else unresolved += 1;
  }
  return { codes: out, unresolved };
}

/** One v1 class_sessions row -> one v2 CourseSection (weekly plan entry). */
export function mapSessionToSection(r: Row, lk: PlanLookups): MappedSession {
  const cpmk = codesFor(relationIds(r.cpmks), lk.cpmk, lk.known.cpmk);
  const sub = codesFor(relationIds(r.subCpmks), lk.sub, lk.known.sub);
  const asm = codesFor(relationIds(r.assessments), lk.assessment, lk.known.assessment);
  const special = mapSpecialWeek(r.specialWeekType);
  let topic = clip(r.topic, 1000);
  let topicFromTopics = false;
  if (!topic) {
    const fallback = relationIds(r.topics).map((id) => lk.topics.get(id) ?? '').filter(Boolean).join('; ');
    if (fallback) {
      topic = fallback.slice(0, 1000);
      topicFromTopics = true;
    }
  }
  const details: Record<string, unknown> = {};
  for (const k of ['learningIndicator', 'learningMaterial', 'duration', 'synchronousMethod', 'asynchronousMethod', 'assessmentMethod', 'references']) {
    const v = clip(r[k], 4000);
    if (v) details[k] = v;
  }
  const weight = num(r.assessmentWeight);
  if (weight > 0 && weight <= 100) details.assessmentWeight = weight;
  const date = sessionDate(r.date);
  const section: Record<string, unknown> = {
    id: targetId(str(r.id)),
    week: Math.round(num(r.week)),
    title: clip(r.title, 500) || topic,
    topic,
    cpmkCodes: cpmk.codes,
    learningActivity: clip(r.synchronousMethod, 500) || clip(r.asynchronousMethod, 500),
    assessmentNote: clip(r.assessmentMethod, 500),
  };
  if (sub.codes.length) section.subCpmkCodes = sub.codes;
  if (asm.codes.length) section.assessmentCodes = asm.codes;
  if (special.value !== 'normal') section.specialWeek = special.value;
  if (date) section.date = date;
  if (Object.keys(details).length) section.details = details;
  return {
    section,
    unresolved: cpmk.unresolved + sub.unresolved + asm.unresolved,
    specialGuessed: special.guessed,
    topicFromTopics,
    dateInvalid: Boolean(str(r.date)) && !date,
  };
}

// ----------------------------------------------------------- assignments

export type V2Category = 'Assignments' | 'Quizzes' | 'Midterm' | 'Final' | 'Labs' | 'Essays';

/** v1 has no category column; it is derived from assessmentGroup, then shape. Default: Assignments. */
export function mapCategory(r: Row): V2Category {
  const group = str(r.assessmentGroup).toLowerCase();
  if (group === 'uts') return 'Midterm';
  if (group === 'uas') return 'Final';
  const shape = str(r.shape).toLowerCase();
  if (shape === 'quiz') return 'Quizzes';
  if (shape === 'writing') return 'Essays';
  return 'Assignments';
}

/** Only an explicit published/closed assignment is visible to students; everything else stays hidden. */
export function mapPublished(status: unknown): { published: boolean; known: boolean } {
  const s = str(status).toLowerCase();
  if (s === 'published' || s === 'closed') return { published: true, known: true };
  if (s === 'draft' || s === 'archived') return { published: false, known: true };
  return { published: false, known: false };
}

export function splitLines(v: unknown, maxLines = 100, maxLen = 2000): string[] {
  return str(v)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, maxLines)
    .map((l) => l.slice(0, maxLen));
}

export interface V2RubricLevel { label: string; points: number; description: string }
export interface V2RubricCriterion { id: string; title: string; maxPoints: number; levels: V2RubricLevel[] }

export function levelsFor(maxPoints: number, exemplary?: string): V2RubricLevel[] {
  return [
    { label: 'Exemplary', points: maxPoints, description: exemplary || 'Exceeds expectations cleanly.' },
    { label: 'Proficient', points: Math.round(maxPoints * 0.8), description: 'Meets core goals.' },
    { label: 'Developing', points: Math.round(maxPoints * 0.55), description: 'Needs further depth.' },
  ];
}

/** Splits `total` points over relative weights (largest remainder), so the criteria sum to exactly `total`. */
export function distributePoints(weights: number[], total: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (sum <= 0) return weights.map((_, i) => Math.floor(total / weights.length) + (i < total % weights.length ? 1 : 0));
  const raw = weights.map((w) => (w / sum) * total);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

export const RUBRIC_TOTAL_POINTS = 100;

export type RubricSource = 'task_config' | 'suggestions' | 'default';

/**
 * v1 keeps the real criteria in taskConfig.criteria ({id,label,weight}) and only provisional ones in
 * suggestedCriteria.pending ({id,label,weight 1-3,rationale}). The real ones win; suggestions are the
 * fallback the brief asked for; otherwise one overall criterion (what v2's own create flow does).
 */
export function buildRubric(assignmentId: string, taskConfig: unknown, suggested: unknown): { rubric: V2RubricCriterion[]; source: RubricSource } {
  const asList = (v: unknown): Array<{ label: string; weight: number; note?: string }> =>
    Array.isArray(v)
      ? (v as Array<Record<string, unknown>>)
          .map((c) => ({ label: clip(c?.label, 200), weight: Math.max(0, num(c?.weight)) || 1, note: clip(c?.rationale, 500) }))
          .filter((c) => c.label)
      : [];
  const tc = parseJson(taskConfig) as Record<string, unknown> | undefined;
  const real = tc && typeof tc === 'object'
    ? asList(tc.criteria).length
      ? asList(tc.criteria)
      : asList((tc.writing as Record<string, unknown> | undefined)?.criteria).length
        ? asList((tc.writing as Record<string, unknown>).criteria)
        : asList((tc.speaking as Record<string, unknown> | undefined)?.criteria)
    : [];
  const sg = parseJson(suggested) as Record<string, unknown> | undefined;
  const sugg = sg && typeof sg === 'object' ? asList(sg.pending) : [];
  const [list, source]: [ReturnType<typeof asList>, RubricSource] = real.length ? [real, 'task_config'] : sugg.length ? [sugg, 'suggestions'] : [[], 'default'];
  const base = list.length ? list : [{ label: 'Overall Quality & Accuracy', weight: 1 }];
  const pts = distributePoints(base.map((c) => c.weight), RUBRIC_TOTAL_POINTS);
  return {
    source,
    rubric: base.map((c, i) => ({
      id: `${targetId(assignmentId)}-c${i + 1}`,
      title: c.label,
      maxPoints: pts[i],
      levels: levelsFor(pts[i], (c as { note?: string }).note),
    })),
  };
}

export type AttachmentType = 'pdf' | 'slides' | 'dataset' | 'notes';
export function attachmentTypeFor(name: string): AttachmentType {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (['ppt', 'pptx', 'key', 'odp'].includes(ext)) return 'slides';
  if (['csv', 'xls', 'xlsx', 'json', 'zip', 'tsv', 'ods'].includes(ext)) return 'dataset';
  return 'notes';
}

export function formatBytes(n: number): string {
  if (!(n > 0)) return '';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ----------------------------------------------------------- submissions

export type V2SubmissionStatus = 'not_started' | 'submitted' | 'graded';

export interface MappedStatus { status: V2SubmissionStatus; late: boolean; draft: boolean; revisionRequested: boolean; known: boolean }

export function mapSubmissionStatus(v: unknown): MappedStatus {
  const s = str(v).toLowerCase();
  if (s === 'graded') return { status: 'graded', late: false, draft: false, revisionRequested: false, known: true };
  if (s === 'submitted') return { status: 'submitted', late: false, draft: false, revisionRequested: false, known: true };
  if (s === 'late') return { status: 'submitted', late: true, draft: false, revisionRequested: false, known: true };
  if (s === 'revision') return { status: 'submitted', late: false, draft: false, revisionRequested: true, known: true };
  // draft, empty or an unknown value: never treated as handed in
  return { status: 'not_started', late: false, draft: true, revisionRequested: false, known: s === 'draft' || s === '' };
}

export type V2AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';
export function mapAttendanceStatus(v: unknown): { status: V2AttendanceStatus | null; viaSynonym: boolean } {
  const s = str(v).toLowerCase();
  if (s === 'present' || s === 'late' || s === 'absent' || s === 'excused') return { status: s, viaSynonym: false };
  if (s === 'sick' || s === 'permission' || s === 'izin' || s === 'sakit') return { status: 'excused', viaSynonym: true };
  return { status: null, viaSynonym: false };
}

// ------------------------------------------------------- stage 3 helpers

/** Asia/Jakarta calendar date (YYYY-MM-DD) and a 24 hour "HH:MM" time, the format the v2 live class form writes. */
export function toWibHm(d: Date): { date: string; time: string } {
  const w = new Date(d.getTime() + WIB_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())}`,
    time: `${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}`,
  };
}

export type V2ColumnKind = 'assignment' | 'quiz' | 'exam' | 'participation' | 'attendance' | 'bonus' | 'manual';
const COLUMN_KINDS: readonly V2ColumnKind[] = ['assignment', 'quiz', 'exam', 'participation', 'attendance', 'bonus', 'manual'];

/** v1 grade_components.kind / sourceType -> v2 gradebook column kind. Unknown values become `manual` (and are counted). */
export function mapColumnKind(kind: unknown, sourceType: unknown): { kind: V2ColumnKind; known: boolean } {
  const k = str(kind).toLowerCase();
  const s = str(sourceType).toLowerCase();
  if ((COLUMN_KINDS as readonly string[]).includes(k)) return { kind: k as V2ColumnKind, known: true };
  const syn: Record<string, V2ColumnKind> = {
    task: 'assignment', tugas: 'assignment', kuis: 'quiz', uts: 'exam', uas: 'exam', midterm: 'exam', final: 'exam', ujian: 'exam',
    partisipasi: 'participation', kehadiran: 'attendance', presence: 'attendance',
  };
  if (syn[k]) return { kind: syn[k], known: true };
  if (!k) {
    if (isAttendanceSource(s)) return { kind: 'attendance', known: true };
    if (s === 'assignment') return { kind: 'assignment', known: true };
    return { kind: 'manual', known: true };
  }
  return { kind: 'manual', known: false };
}

export const isAttendanceSource = (sourceType: unknown): boolean => ['attendance', 'kehadiran', 'presence'].includes(str(sourceType).toLowerCase());

export type ParsedGradeValue =
  | { kind: 'score'; score: number; status: 'normal' | 'missing' }
  | { kind: 'excused' }
  | { kind: 'empty' }
  | { kind: 'invalid' };

/** v1 grade_entries.value is a JSON column: a number, a numeric string, null, or a small object. */
export function parseGradeValue(raw: unknown): ParsedGradeValue {
  let v: unknown = raw;
  if (typeof v === 'string') {
    const s = v.trim();
    if (s === '' || s === 'null') return { kind: 'empty' };
    const parsed = parseJson(s);
    v = parsed === undefined ? s : parsed;
  }
  if (v == null) return { kind: 'empty' };
  const asScore = (n: unknown, status: 'normal' | 'missing' = 'normal'): ParsedGradeValue => {
    const x = typeof n === 'number' ? n : typeof n === 'string' && n.trim() !== '' ? Number(n) : NaN;
    return Number.isFinite(x) && x >= 0 && x <= 1_000_000 ? { kind: 'score', score: x, status } : { kind: 'invalid' };
  };
  if (typeof v === 'number') return asScore(v);
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'excused') return { kind: 'excused' };
    return asScore(v);
  }
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const st = str(o.status).toLowerCase();
    if (st === 'excused' || o.excused === true) return { kind: 'excused' };
    const n = [o.score, o.value, o.points, o.grade].find((x) => x !== undefined && x !== null && x !== '');
    if (n === undefined) return st === 'missing' || o.missing === true ? { kind: 'score', score: 0, status: 'missing' } : { kind: 'empty' };
    return asScore(n, st === 'missing' || o.missing === true ? 'missing' : 'normal');
  }
  return { kind: 'invalid' };
}

export type V2LiveStatus = 'draft' | 'scheduled' | 'live' | 'completed' | 'cancelled';

/**
 * v1 scheduled class status -> v2 live session status. Nothing is ever imported as `live`: an import must not
 * open check-in. A class whose end is in the past is `completed`; a future one is `scheduled`.
 */
export function mapLiveStatus(v1Status: unknown, endsAt: Date, now: Date): { status: V2LiveStatus; wasLive: boolean; known: boolean } {
  const s = str(v1Status).toLowerCase();
  if (['cancelled', 'canceled', 'batal', 'dibatalkan'].includes(s)) return { status: 'cancelled', wasLive: false, known: true };
  if (s === 'draft') return { status: 'draft', wasLive: false, known: true };
  if (['completed', 'complete', 'ended', 'finished', 'closed', 'done', 'selesai'].includes(s)) return { status: 'completed', wasLive: false, known: true };
  const live = ['live', 'active', 'ongoing', 'running', 'open', 'started'].includes(s);
  const known = live || s === '' || s === 'scheduled' || s === 'planned';
  const past = endsAt.getTime() <= now.getTime();
  return { status: past ? 'completed' : 'scheduled', wasLive: live && !past, known };
}
