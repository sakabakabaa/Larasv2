import type {
  AssessmentComponent,
  AssessmentDetails,
  CPLOutcome,
  CPMKOutcome,
  CourseDetails,
  CourseSection,
  RpsPlan,
  SectionDetails,
  SpecialWeek,
  SubCPMKOutcome,
  WorkloadDetails,
} from '../src/types/lms.ts';
import { isValidIsoDate } from '../src/shared/calendarLayout.ts';

export type RpsPlanPayload = RpsPlan;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const MAX_ITEMS = 200;
const SPECIAL_WEEKS: SpecialWeek[] = ['normal', 'uts', 'uas', 'khusus'];

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, label: string, max: number, required = false): Result<string> {
  if (value === undefined || value === null) {
    return required ? fail(`${label} is required.`) : { ok: true, value: '' };
  }
  if (typeof value !== 'string') return fail(`${label} must be text.`);
  const trimmed = value.trim();
  if (required && !trimmed) return fail(`${label} is required.`);
  if (value.length > max) return fail(`${label} must be at most ${max} characters.`);
  return { ok: true, value: trimmed };
}

function numberOrNull(value: unknown, label: string, min: number, max: number): Result<number | null> {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return fail(`${label} must be a number between ${min} and ${max}.`);
  }
  return { ok: true, value };
}

function codeList(value: unknown, label: string): Result<string[]> {
  if (value === undefined || value === null) return { ok: true, value: [] };
  if (!Array.isArray(value) || value.length > 100) return fail(`${label} must be a list of codes.`);
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !entry.trim() || entry.length > 100) {
      return fail(`${label} entries must be non-empty text up to 100 characters.`);
    }
    if (!out.includes(entry)) out.push(entry);
  }
  return { ok: true, value: out };
}

function pickTexts<K extends string>(
  raw: Record<string, unknown>,
  keys: readonly K[],
  label: string,
  max: number
): Result<Partial<Record<K, string>>> {
  const out: Partial<Record<K, string>> = {};
  for (const key of keys) {
    if (raw[key] === undefined || raw[key] === null || raw[key] === '') continue;
    const value = text(raw[key], `${label}.${key}`, max);
    if (!value.ok) return value;
    if (value.value) out[key] = value.value;
  }
  return { ok: true, value: out };
}

const SECTION_DETAIL_TEXT = [
  'objectives',
  'learningIndicator',
  'learningMaterial',
  'duration',
  'synchronousMethod',
  'asynchronousMethod',
  'assessmentMethod',
  'references',
] as const;

export function normalizeSectionDetails(raw: unknown, label: string): Result<SectionDetails | undefined> {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (!isRecord(raw)) return fail(`${label} must be an object.`);
  const texts = pickTexts(raw, SECTION_DETAIL_TEXT, label, 4000);
  if (!texts.ok) return texts;
  const weight = numberOrNull(raw.assessmentWeight, `${label}.assessmentWeight`, 0, 100);
  if (!weight.ok) return weight;
  const details: SectionDetails = { ...texts.value };
  if (weight.value !== null) details.assessmentWeight = weight.value;
  return { ok: true, value: Object.keys(details).length ? details : undefined };
}

/**
 * The optional RPS fields of one section. Only keys that are set are returned, so sections that
 * never used them keep exactly their old shape (no spurious diffs).
 */
export function normalizeSectionExtras(
  item: Record<string, unknown>,
  label: string
): Result<Partial<CourseSection>> {
  const extras: Partial<CourseSection> = {};
  const subs = codeList(item.subCpmkCodes, `${label}.subCpmkCodes`);
  if (!subs.ok) return subs;
  if (subs.value.length) extras.subCpmkCodes = subs.value;
  const assessments = codeList(item.assessmentCodes, `${label}.assessmentCodes`);
  if (!assessments.ok) return assessments;
  if (assessments.value.length) extras.assessmentCodes = assessments.value;
  if (item.specialWeek !== undefined && item.specialWeek !== null) {
    if (!SPECIAL_WEEKS.includes(item.specialWeek as SpecialWeek)) {
      return fail(`${label}.specialWeek must be normal, uts, uas or khusus.`);
    }
    if (item.specialWeek !== 'normal') extras.specialWeek = item.specialWeek as SpecialWeek;
  }
  const details = normalizeSectionDetails(item.details, `${label}.details`);
  if (!details.ok) return details;
  if (details.value) extras.details = details.value;
  if (item.date !== undefined && item.date !== null && item.date !== '') {
    if (typeof item.date !== 'string' || !isValidIsoDate(item.date.trim())) {
      return fail(`${label}.date must be a valid YYYY-MM-DD date.`);
    }
    extras.date = item.date.trim();
  }
  if (item.dateManual !== undefined && item.dateManual !== null) {
    if (typeof item.dateManual !== 'boolean') {
      return fail(`${label}.dateManual must be a boolean.`);
    }
    if (item.dateManual && extras.date) {
      extras.dateManual = true;
    }
  }
  return { ok: true, value: extras };
}

function normalizeCpl(raw: unknown, index: number): Result<CPLOutcome> {
  if (!isRecord(raw)) return fail(`CPL ${index} must be an object.`);
  const code = text(raw.code, `CPL ${index} code`, 100, true);
  if (!code.ok) return code;
  const description = text(raw.description, `CPL ${code.value} description`, 2000);
  if (!description.ok) return description;
  return { ok: true, value: { code: code.value, description: description.value } };
}

function normalizeCpmk(raw: unknown, index: number): Result<CPMKOutcome> {
  if (!isRecord(raw)) return fail(`CPMK ${index} must be an object.`);
  const code = text(raw.code, `CPMK ${index} code`, 100, true);
  if (!code.ok) return code;
  const cplCode = text(raw.cplCode, `CPMK ${code.value} cplCode`, 100);
  if (!cplCode.ok) return cplCode;
  const description = text(raw.description, `CPMK ${code.value} description`, 2000);
  if (!description.ok) return description;
  const linked = codeList(raw.linkedSectionIds, `CPMK ${code.value} linkedSectionIds`);
  if (!linked.ok) return linked;
  const taxonomy = numberOrNull(raw.taxonomy, `CPMK ${code.value} taxonomy`, 1, 6);
  if (!taxonomy.ok) return taxonomy;
  const weight = numberOrNull(raw.weight, `CPMK ${code.value} weight`, 0, 100);
  if (!weight.ok) return weight;
  const criteria = text(raw.criteria, `CPMK ${code.value} criteria`, 4000);
  if (!criteria.ok) return criteria;
  const value: CPMKOutcome = {
    code: code.value,
    cplCode: cplCode.value,
    description: description.value,
    linkedSectionIds: linked.value,
  };
  if (taxonomy.value !== null) value.taxonomy = taxonomy.value;
  if (weight.value !== null) value.weight = weight.value;
  if (criteria.value) value.criteria = criteria.value;
  return { ok: true, value };
}

function normalizeSubCpmk(raw: unknown, index: number): Result<SubCPMKOutcome> {
  if (!isRecord(raw)) return fail(`Sub-CPMK ${index} must be an object.`);
  const code = text(raw.code, `Sub-CPMK ${index} code`, 100, true);
  if (!code.ok) return code;
  const cpmkCode = text(raw.cpmkCode, `Sub-CPMK ${code.value} cpmkCode`, 100);
  if (!cpmkCode.ok) return cpmkCode;
  const description = text(raw.description, `Sub-CPMK ${code.value} description`, 2000);
  if (!description.ok) return description;
  return { ok: true, value: { code: code.value, cpmkCode: cpmkCode.value, description: description.value } };
}

const ASSESSMENT_DETAIL_TEXT = [
  'description',
  'objectives',
  'schedule',
  'groupInfo',
  'method',
  'subCpmkNote',
  'steps',
  'outputs',
  'indicators',
  'notes',
] as const;

function normalizeAssessment(raw: unknown, index: number): Result<AssessmentComponent> {
  if (!isRecord(raw)) return fail(`Assessment ${index} must be an object.`);
  const code = text(raw.code, `Assessment ${index} code`, 100, true);
  if (!code.ok) return code;
  const title = text(raw.title, `Assessment ${code.value} title`, 500);
  if (!title.ok) return title;
  if (raw.kind !== 'component' && raw.kind !== 'task') {
    return fail(`Assessment ${code.value} kind must be component or task.`);
  }
  const weight = numberOrNull(raw.weight, `Assessment ${code.value} weight`, 0, 100);
  if (!weight.ok) return weight;
  const bonus = numberOrNull(raw.bonusMax, `Assessment ${code.value} bonusMax`, 0, 100);
  if (!bonus.ok) return bonus;
  const componentType = text(raw.componentType, `Assessment ${code.value} componentType`, 100);
  if (!componentType.ok) return componentType;
  const subs = codeList(raw.subCpmkCodes, `Assessment ${code.value} subCpmkCodes`);
  if (!subs.ok) return subs;
  let details: AssessmentDetails | undefined;
  if (raw.details !== undefined && raw.details !== null) {
    if (!isRecord(raw.details)) return fail(`Assessment ${code.value} details must be an object.`);
    const picked = pickTexts(raw.details, ASSESSMENT_DETAIL_TEXT, `Assessment ${code.value} details`, 4000);
    if (!picked.ok) return picked;
    if (Object.keys(picked.value).length) details = picked.value;
  }
  const value: AssessmentComponent = {
    code: code.value,
    title: title.value,
    weight: weight.value,
    kind: raw.kind,
  };
  if (componentType.value) value.componentType = componentType.value;
  if (bonus.value !== null) value.bonusMax = bonus.value;
  if (subs.value.length) value.subCpmkCodes = subs.value;
  if (details) value.details = details;
  return { ok: true, value };
}

const COURSE_DETAIL_TEXT = [
  'prerequisites',
  'courseGroup',
  'academicYear',
  'publishedAt',
  'description',
  'syllabus',
  'strategies',
  'references',
  'demonstrableOutcomes',
  'learningSteps',
  'assessmentNotes',
  'reviewerName',
  'approverName',
] as const;

const WORKLOAD_NUMBERS = ['lecture', 'tutorial', 'practice', 'independent', 'total', 'ideal'] as const;

function normalizeCourseDetails(raw: unknown): Result<CourseDetails> {
  if (raw === undefined || raw === null) return { ok: true, value: {} };
  if (!isRecord(raw)) return fail('courseDetails must be an object.');
  const texts = pickTexts(raw, COURSE_DETAIL_TEXT, 'courseDetails', 10000);
  if (!texts.ok) return texts;
  const value: CourseDetails = { ...texts.value };
  const credits = numberOrNull(raw.credits, 'courseDetails.credits', 0, 40);
  if (!credits.ok) return credits;
  if (credits.value !== null) value.credits = credits.value;
  if (raw.workload !== undefined && raw.workload !== null) {
    if (!isRecord(raw.workload)) return fail('courseDetails.workload must be an object.');
    const workload: WorkloadDetails = {};
    for (const key of WORKLOAD_NUMBERS) {
      const n = numberOrNull(raw.workload[key], `workload.${key}`, 0, 100000);
      if (!n.ok) return n;
      if (n.value !== null) workload[key] = n.value;
    }
    const breakdown = text(raw.workload.breakdown, 'workload.breakdown', 10000);
    if (!breakdown.ok) return breakdown;
    if (breakdown.value) workload.breakdown = breakdown.value;
    if (Object.keys(workload).length) value.workload = workload;
  }
  return { ok: true, value };
}

function list<T>(
  raw: unknown,
  label: string,
  each: (item: unknown, index: number) => Result<T>,
  uniqueKey: (item: T) => string
): Result<T[]> {
  if (!Array.isArray(raw)) return fail(`${label} must be an array.`);
  if (raw.length > MAX_ITEMS) return fail(`${label} has too many entries.`);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const [index, entry] of raw.entries()) {
    const result = each(entry, index);
    if (!result.ok) return result;
    const key = uniqueKey(result.value);
    if (seen.has(key)) return fail(`${label} has a duplicate: ${key}.`);
    seen.add(key);
    out.push(result.value);
  }
  return { ok: true, value: out };
}

/**
 * Validates and normalizes a whole RPS plan. `normalizeSection` is injected so the section rules
 * stay in one place (rpsDiff.ts), which also guards the import/diff flow.
 */
export function normalizeRpsPlanPayload(
  body: unknown,
  validateSections: (sections: unknown) => { ok: true; sections: CourseSection[] } | { ok: false; error: string }
): Result<RpsPlanPayload> {
  if (!isRecord(body)) return fail('Plan body must be an object.');
  const cpl = list(body.cplOutcomes, 'cplOutcomes', normalizeCpl, (item) => item.code);
  if (!cpl.ok) return cpl;
  const cpmk = list(body.cpmkOutcomes, 'cpmkOutcomes', normalizeCpmk, (item) => item.code);
  if (!cpmk.ok) return cpmk;
  const sub = list(body.subCpmkOutcomes, 'subCpmkOutcomes', normalizeSubCpmk, (item) => item.code);
  if (!sub.ok) return sub;
  const sections = validateSections(body.sections);
  if (!sections.ok) return fail(sections.error);
  const assessments = list(
    body.assessmentComponents,
    'assessmentComponents',
    normalizeAssessment,
    (item) => item.code
  );
  if (!assessments.ok) return assessments;
  const details = normalizeCourseDetails(body.courseDetails);
  if (!details.ok) return details;

  const cplCodes = new Set(cpl.value.map((item) => item.code));
  const cpmkCodes = new Set(cpmk.value.map((item) => item.code));
  const subCodes = new Set(sub.value.map((item) => item.code));
  const assessmentCodes = new Set(assessments.value.map((item) => item.code));
  for (const item of cpmk.value) {
    if (item.cplCode && !cplCodes.has(item.cplCode)) {
      return fail(`CPMK ${item.code} refers to unknown CPL ${item.cplCode}.`);
    }
  }
  for (const item of sub.value) {
    if (item.cpmkCode && !cpmkCodes.has(item.cpmkCode)) {
      return fail(`Sub-CPMK ${item.code} refers to unknown CPMK ${item.cpmkCode}.`);
    }
  }
  for (const section of sections.sections) {
    const bad =
      section.cpmkCodes.find((code) => !cpmkCodes.has(code)) ??
      section.subCpmkCodes?.find((code) => !subCodes.has(code)) ??
      section.assessmentCodes?.find((code) => !assessmentCodes.has(code));
    if (bad) return fail(`Week ${section.week} refers to unknown code ${bad}.`);
  }
  for (const item of assessments.value) {
    const bad = item.subCpmkCodes?.find((code) => !subCodes.has(code));
    if (bad) return fail(`Assessment ${item.code} refers to unknown Sub-CPMK ${bad}.`);
  }

  return {
    ok: true,
    value: {
      cplOutcomes: cpl.value,
      cpmkOutcomes: cpmk.value,
      subCpmkOutcomes: sub.value,
      sections: sections.sections,
      assessmentComponents: assessments.value,
      courseDetails: details.value,
    },
  };
}
