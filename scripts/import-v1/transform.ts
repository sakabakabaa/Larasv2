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
