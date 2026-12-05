import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { academicCalendarEvents, academicTerms, courses } from '../db/schema.ts';
import type {
  AcademicCalendarEvent,
  AcademicCalendarEventCategory,
  AcademicExamKind,
  AcademicSemester,
  AcademicTerm,
} from '../../src/types/lms.ts';
import {
  defaultBlocksTeachingForCategory,
  eventDuplicateKey,
  mapV1EventToAcademicEvent,
  parseV1TermItem,
  termLookupKey,
  type ParsedCalendarTermInput,
} from '../../src/shared/academicSchedule.ts';

function mapTermRow(row: typeof academicTerms.$inferSelect): AcademicTerm {
  return {
    id: row.id,
    name: row.name,
    academicYear: row.academicYear,
    semester: row.semester as AcademicSemester,
    startDate: row.startDate,
    endDate: row.endDate,
    teachingWeeks: row.teachingWeeks,
    isCurrent: Boolean(row.isCurrent),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapEventRow(row: typeof academicCalendarEvents.$inferSelect): AcademicCalendarEvent {
  return {
    id: row.id,
    termId: row.termId ?? null,
    title: row.title,
    startDate: row.startDate,
    endDate: row.endDate ?? null,
    category: row.category as AcademicCalendarEventCategory,
    examKind: (row.examKind as AcademicExamKind | null) ?? null,
    blocksTeaching: row.blocksTeaching,
    sourceLabel: row.sourceLabel ?? null,
    sourceUrl: row.sourceUrl ?? null,
    note: row.note ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function formatTermDisplayLabel(term: Pick<AcademicTerm, 'name' | 'semester' | 'academicYear'>): string {
  const trimmed = term.name.trim();
  if (trimmed) return trimmed;
  const sem = term.semester === 'genap' ? 'Genap' : 'Ganjil';
  return `${sem} ${term.academicYear.trim()}`.trim();
}

export async function listAcademicTerms(): Promise<AcademicTerm[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(academicTerms)
    .orderBy(asc(academicTerms.startDate), asc(academicTerms.name));
  return rows.map(mapTermRow);
}

export async function findAcademicTermById(termId: string): Promise<AcademicTerm | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(academicTerms)
    .where(eq(academicTerms.id, termId))
    .limit(1);
  return row ? mapTermRow(row) : null;
}

export async function findCurrentAcademicTerm(): Promise<AcademicTerm | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(academicTerms)
    .where(eq(academicTerms.isCurrent, true))
    .limit(1);
  return row ? mapTermRow(row) : null;
}

export async function findAcademicTermByYearSemester(
  academicYear: string,
  semester: AcademicSemester,
  excludeId?: string
): Promise<AcademicTerm | null> {
  const db = getDb();
  const conditions = [
    eq(academicTerms.academicYear, academicYear),
    eq(academicTerms.semester, semester),
  ];
  if (excludeId) conditions.push(ne(academicTerms.id, excludeId));
  const [row] = await db
    .select()
    .from(academicTerms)
    .where(and(...conditions))
    .limit(1);
  return row ? mapTermRow(row) : null;
}

export async function createAcademicTerm(params: {
  name: string;
  academicYear: string;
  semester: AcademicSemester;
  startDate: string;
  endDate: string;
  teachingWeeks: number;
  isCurrent?: boolean;
}): Promise<AcademicTerm> {
  const db = getDb();
  const now = new Date();
  const id = `term-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const row = await db.transaction(async (tx) => {
    if (params.isCurrent) {
      await tx
        .update(academicTerms)
        .set({ isCurrent: false, updatedAt: now })
        .where(eq(academicTerms.isCurrent, true));
    }
    const [inserted] = await tx
      .insert(academicTerms)
      .values({
        id,
        name: params.name,
        academicYear: params.academicYear,
        semester: params.semester,
        startDate: params.startDate,
        endDate: params.endDate,
        teachingWeeks: params.teachingWeeks,
        isCurrent: Boolean(params.isCurrent),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return inserted;
  });
  return mapTermRow(row);
}

export async function updateAcademicTerm(
  termId: string,
  patch: {
    name?: string;
    academicYear?: string;
    semester?: AcademicSemester;
    startDate?: string;
    endDate?: string;
    teachingWeeks?: number;
    isCurrent?: boolean;
  }
): Promise<AcademicTerm | null> {
  const db = getDb();
  const now = new Date();
  const row = await db.transaction(async (tx) => {
    if (patch.isCurrent === true) {
      await tx
        .update(academicTerms)
        .set({ isCurrent: false, updatedAt: now })
        .where(and(eq(academicTerms.isCurrent, true), ne(academicTerms.id, termId)));
    }
    const [updated] = await tx
      .update(academicTerms)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.academicYear !== undefined ? { academicYear: patch.academicYear } : {}),
        ...(patch.semester !== undefined ? { semester: patch.semester } : {}),
        ...(patch.startDate !== undefined ? { startDate: patch.startDate } : {}),
        ...(patch.endDate !== undefined ? { endDate: patch.endDate } : {}),
        ...(patch.teachingWeeks !== undefined ? { teachingWeeks: patch.teachingWeeks } : {}),
        ...(patch.isCurrent !== undefined ? { isCurrent: patch.isCurrent } : {}),
        updatedAt: now,
      })
      .where(eq(academicTerms.id, termId))
      .returning();

    if (!updated) return null;

    // Keep linked courses' cached semester label and RPS academicYear synchronized
    if (
      patch.name !== undefined ||
      patch.academicYear !== undefined ||
      patch.semester !== undefined
    ) {
      const displayLabel = formatTermDisplayLabel({
        name: updated.name,
        semester: updated.semester as AcademicSemester,
        academicYear: updated.academicYear,
      });
      const linkedCourses = await tx
        .select({ id: courses.id, courseDetails: courses.courseDetails })
        .from(courses)
        .where(eq(courses.termId, termId));

      for (const c of linkedCourses) {
        const prevDetails =
          c.courseDetails && typeof c.courseDetails === 'object' && !Array.isArray(c.courseDetails)
            ? (c.courseDetails as Record<string, unknown>)
            : {};
        await tx
          .update(courses)
          .set({
            semester: displayLabel,
            courseDetails: { ...prevDetails, academicYear: updated.academicYear },
            updatedAt: now,
          })
          .where(eq(courses.id, c.id));
      }
    }

    return updated;
  });
  return row ? mapTermRow(row) : null;
}

export async function setCurrentAcademicTerm(termId: string): Promise<AcademicTerm | null> {
  return updateAcademicTerm(termId, { isCurrent: true });
}

export async function closeAcademicTerm(
  termId: string,
  options: { closeSelfEnrollment: boolean; archiveCourses: boolean }
): Promise<{
  term: AcademicTerm;
  closedEnrollmentCount: number;
  archivedCount: number;
} | null> {
  const db = getDb();
  const now = new Date();
  return db.transaction(async (tx) => {
    const [termRow] = await tx
      .select()
      .from(academicTerms)
      .where(eq(academicTerms.id, termId))
      .limit(1);
    if (!termRow) return null;

    let closedEnrollmentCount = 0;
    let archivedCount = 0;

    if (options.closeSelfEnrollment) {
      const closedRows = await tx
        .update(courses)
        .set({ selfEnrollMode: 'closed', updatedAt: now })
        .where(and(eq(courses.termId, termId), ne(courses.selfEnrollMode, 'closed')))
        .returning({ id: courses.id });
      closedEnrollmentCount = closedRows.length;
    }

    if (options.archiveCourses) {
      const archivedRows = await tx
        .update(courses)
        .set({ archivedAt: now, updatedAt: now })
        .where(and(eq(courses.termId, termId), isNull(courses.archivedAt)))
        .returning({ id: courses.id });
      archivedCount = archivedRows.length;
    }

    return {
      term: mapTermRow(termRow),
      closedEnrollmentCount,
      archivedCount,
    };
  });
}

export async function countCoursesReferencingTerm(termId: string): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(courses)
    .where(eq(courses.termId, termId));
  return Number(row?.count ?? 0);
}

export async function deleteAcademicTerm(termId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(academicTerms)
    .where(eq(academicTerms.id, termId))
    .returning({ id: academicTerms.id });
  return rows.length > 0;
}

export async function listAcademicCalendarEvents(): Promise<AcademicCalendarEvent[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(academicCalendarEvents)
    .orderBy(asc(academicCalendarEvents.startDate), asc(academicCalendarEvents.title));
  return rows.map(mapEventRow);
}

export async function findAcademicCalendarEventById(
  eventId: string
): Promise<AcademicCalendarEvent | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(academicCalendarEvents)
    .where(eq(academicCalendarEvents.id, eventId))
    .limit(1);
  return row ? mapEventRow(row) : null;
}

export async function hasDuplicateAcademicEvent(params: {
  termId: string | null;
  title: string;
  startDate: string;
  excludeId?: string;
}): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({
      id: academicCalendarEvents.id,
      title: academicCalendarEvents.title,
    })
    .from(academicCalendarEvents)
    .where(
      and(
        params.termId === null
          ? isNull(academicCalendarEvents.termId)
          : eq(academicCalendarEvents.termId, params.termId),
        eq(academicCalendarEvents.startDate, params.startDate)
      )
    );
  const needle = params.title.trim().toLowerCase();
  return rows.some(
    (r) => r.id !== params.excludeId && r.title.trim().toLowerCase() === needle
  );
}

export async function createAcademicCalendarEvent(params: {
  termId: string | null;
  title: string;
  startDate: string;
  endDate: string | null;
  category: AcademicCalendarEventCategory;
  examKind: AcademicExamKind | null;
  blocksTeaching?: boolean;
  sourceLabel?: string | null;
  sourceUrl?: string | null;
  note?: string | null;
}): Promise<AcademicCalendarEvent> {
  const db = getDb();
  const now = new Date();
  const id = `ace-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const blocks =
    params.blocksTeaching !== undefined
      ? params.blocksTeaching
      : defaultBlocksTeachingForCategory(params.category);
  const [row] = await db
    .insert(academicCalendarEvents)
    .values({
      id,
      termId: params.termId,
      title: params.title,
      startDate: params.startDate,
      endDate: params.endDate,
      category: params.category,
      examKind: params.category === 'exam_period' ? params.examKind : null,
      blocksTeaching: blocks,
      sourceLabel: params.sourceLabel ?? null,
      sourceUrl: params.sourceUrl ?? null,
      note: params.note ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return mapEventRow(row);
}

export async function updateAcademicCalendarEvent(
  eventId: string,
  patch: {
    termId?: string | null;
    title?: string;
    startDate?: string;
    endDate?: string | null;
    category?: AcademicCalendarEventCategory;
    examKind?: AcademicExamKind | null;
    blocksTeaching?: boolean;
    sourceLabel?: string | null;
    sourceUrl?: string | null;
    note?: string | null;
  }
): Promise<AcademicCalendarEvent | null> {
  const db = getDb();
  const [row] = await db
    .update(academicCalendarEvents)
    .set({
      ...(patch.termId !== undefined ? { termId: patch.termId } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.startDate !== undefined ? { startDate: patch.startDate } : {}),
      ...(patch.endDate !== undefined ? { endDate: patch.endDate } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.examKind !== undefined ? { examKind: patch.examKind } : {}),
      ...(patch.blocksTeaching !== undefined ? { blocksTeaching: patch.blocksTeaching } : {}),
      ...(patch.sourceLabel !== undefined ? { sourceLabel: patch.sourceLabel } : {}),
      ...(patch.sourceUrl !== undefined ? { sourceUrl: patch.sourceUrl } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
      updatedAt: new Date(),
    })
    .where(eq(academicCalendarEvents.id, eventId))
    .returning();
  return row ? mapEventRow(row) : null;
}

export async function deleteAcademicCalendarEvent(eventId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(academicCalendarEvents)
    .where(eq(academicCalendarEvents.id, eventId))
    .returning({ id: academicCalendarEvents.id });
  return rows.length > 0;
}

export interface AcademicCalendarImportTermPreview {
  index: number;
  name: string;
  academicYear: string;
  semester: AcademicSemester | '';
  startDate: string;
  endDate: string;
  teachingWeeks: number;
  status: 'create' | 'match_existing' | 'invalid';
  matchedTermId?: string;
  reason?: string;
}

export interface AcademicCalendarImportRowPreview {
  index: number;
  title: string;
  startDate: string;
  endDate: string | null;
  termLabel?: string | null;
  category?: AcademicCalendarEventCategory;
  examKind?: AcademicExamKind | null;
  blocksTeaching?: boolean;
  status: 'create' | 'skip_duplicate' | 'skip_category' | 'invalid';
  reason?: string;
}

export interface AcademicCalendarImportResult {
  dryRun: boolean;
  summary: {
    total: number;
    willCreate: number;
    willSkipDuplicates: number;
    willSkipCategories: number;
    invalid: number;
  };
  termSummary?: {
    total: number;
    willCreate: number;
    willMatchExisting: number;
    invalid: number;
  };
  termRows?: AcademicCalendarImportTermPreview[];
  rows: AcademicCalendarImportRowPreview[];
  createdTerms?: AcademicTerm[];
  createdEvents: AcademicCalendarEvent[];
}

export async function importAcademicCalendarEventsFromV1(params: {
  rawEvents: unknown[];
  rawTerms?: unknown[];
  termId: string | null;
  sourceLabel?: string | null;
  sourceUrl?: string | null;
  dryRun: boolean;
}): Promise<AcademicCalendarImportResult> {
  const [existing, existingTerms] = await Promise.all([
    listAcademicCalendarEvents(),
    listAcademicTerms(),
  ]);
  const existingKeys = new Set(
    existing.map((e) => eventDuplicateKey(e.termId, e.title, e.startDate))
  );
  const seenInBatch = new Set<string>();

  const termMap = new Map<string, { id: string; name: string }>();
  const existingTermById = new Map<string, AcademicTerm>();
  for (const t of existingTerms) {
    existingTermById.set(t.id, t);
    termMap.set(termLookupKey(t.academicYear, t.semester), { id: t.id, name: t.name });
  }

  const rawTerms = Array.isArray(params.rawTerms) ? params.rawTerms : [];
  const termRows: AcademicCalendarImportTermPreview[] = [];
  const termsToCreate: Array<{ id: string; input: ParsedCalendarTermInput }> = [];
  let termWillCreate = 0;
  let termWillMatch = 0;
  let termInvalid = 0;

  rawTerms.forEach((raw, index) => {
    const obj =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
    const parsed = parseV1TermItem(raw);
    if (parsed.status === 'invalid') {
      termInvalid += 1;
      termRows.push({
        index,
        name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `(term ${index + 1})`,
        academicYear: typeof obj.academicYear === 'string' ? obj.academicYear.trim() : '',
        semester:
          obj.semester === 'ganjil' || obj.semester === 'genap' ? obj.semester : '',
        startDate: typeof obj.startDate === 'string' ? obj.startDate.trim() : '',
        endDate: typeof obj.endDate === 'string' ? obj.endDate.trim() : '',
        teachingWeeks: Number(obj.teachingWeeks) || 16,
        status: 'invalid',
        reason: parsed.reason,
      });
      return;
    }

    const key = termLookupKey(parsed.term.academicYear, parsed.term.semester);
    const matched = termMap.get(key);
    if (matched) {
      termWillMatch += 1;
      termRows.push({
        index,
        name: matched.name,
        academicYear: parsed.term.academicYear,
        semester: parsed.term.semester,
        startDate: parsed.term.startDate,
        endDate: parsed.term.endDate,
        teachingWeeks: parsed.term.teachingWeeks,
        status: 'match_existing',
        matchedTermId: matched.id,
        reason: `Matched existing term "${matched.name}".`,
      });
      return;
    }

    const newId = `term-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}-${index}`;
    termMap.set(key, { id: newId, name: parsed.term.name });
    termsToCreate.push({ id: newId, input: parsed.term });
    termWillCreate += 1;
    termRows.push({
      index,
      name: parsed.term.name,
      academicYear: parsed.term.academicYear,
      semester: parsed.term.semester,
      startDate: parsed.term.startDate,
      endDate: parsed.term.endDate,
      teachingWeeks: parsed.term.teachingWeeks,
      status: 'create',
    });
  });

  const fallbackTermLabel = params.termId
    ? (existingTermById.get(params.termId)?.name ?? null)
    : null;

  const rows: AcademicCalendarImportRowPreview[] = [];
  const toCreate: Array<ReturnType<typeof mapV1EventToAcademicEvent> & { status: 'ready' }> = [];

  let willCreate = 0;
  let willSkipDuplicates = 0;
  let willSkipCategories = 0;
  let invalid = 0;

  params.rawEvents.forEach((raw, index) => {
    const obj =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
    const rawTitle = typeof obj.title === 'string' ? obj.title.trim() : '';
    const rawStart = typeof obj.start === 'string' ? obj.start.trim() : '';
    const rawEnd = typeof obj.end === 'string' && obj.end.trim() ? obj.end.trim() : null;

    const mapped = mapV1EventToAcademicEvent(raw, {
      termId: params.termId,
      termLabel: fallbackTermLabel,
      sourceLabel: params.sourceLabel,
      sourceUrl: params.sourceUrl,
      resolveTermByYearSemester: (academicYear, semester) =>
        termMap.get(termLookupKey(academicYear, semester)) ?? null,
    });

    if (mapped.status === 'skipped_category') {
      willSkipCategories += 1;
      rows.push({
        index,
        title: rawTitle || `(row ${index + 1})`,
        startDate: rawStart,
        endDate: rawEnd,
        status: 'skip_category',
        reason: mapped.reason,
      });
      return;
    }

    if (mapped.status === 'invalid') {
      invalid += 1;
      rows.push({
        index,
        title: rawTitle || `(row ${index + 1})`,
        startDate: rawStart,
        endDate: rawEnd,
        status: 'invalid',
        reason: mapped.reason,
      });
      return;
    }

    const dupKey = eventDuplicateKey(
      mapped.event.termId,
      mapped.event.title,
      mapped.event.startDate
    );
    if (existingKeys.has(dupKey) || seenInBatch.has(dupKey)) {
      willSkipDuplicates += 1;
      rows.push({
        index,
        title: mapped.event.title,
        startDate: mapped.event.startDate,
        endDate: mapped.event.endDate,
        termLabel: mapped.event.termLabel ?? null,
        category: mapped.event.category,
        examKind: mapped.event.examKind,
        blocksTeaching: mapped.event.blocksTeaching,
        status: 'skip_duplicate',
        reason: 'Duplicate event (same term, title, and start date).',
      });
      return;
    }

    seenInBatch.add(dupKey);
    willCreate += 1;
    toCreate.push(mapped);
    rows.push({
      index,
      title: mapped.event.title,
      startDate: mapped.event.startDate,
      endDate: mapped.event.endDate,
      termLabel: mapped.event.termLabel ?? null,
      category: mapped.event.category,
      examKind: mapped.event.examKind,
      blocksTeaching: mapped.event.blocksTeaching,
      status: 'create',
    });
  });

  const createdTerms: AcademicTerm[] = [];
  const createdEvents: AcademicCalendarEvent[] = [];
  if (!params.dryRun && (termsToCreate.length > 0 || toCreate.length > 0)) {
    const db = getDb();
    const now = new Date();
    const inserted = await db.transaction(async (tx) => {
      const insertedTerms: AcademicTerm[] = [];
      for (const item of termsToCreate) {
        if (item.input.isCurrent) {
          await tx
            .update(academicTerms)
            .set({ isCurrent: false, updatedAt: now })
            .where(eq(academicTerms.isCurrent, true));
        }
        const [termRow] = await tx
          .insert(academicTerms)
          .values({
            id: item.id,
            name: item.input.name,
            academicYear: item.input.academicYear,
            semester: item.input.semester,
            startDate: item.input.startDate,
            endDate: item.input.endDate,
            teachingWeeks: item.input.teachingWeeks,
            isCurrent: item.input.isCurrent,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        insertedTerms.push(mapTermRow(termRow));
      }

      const insertedEvents: AcademicCalendarEvent[] = [];
      for (const item of toCreate) {
        const id = `ace-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        const [row] = await tx
          .insert(academicCalendarEvents)
          .values({
            id,
            termId: item.event.termId,
            title: item.event.title,
            startDate: item.event.startDate,
            endDate: item.event.endDate,
            category: item.event.category,
            examKind: item.event.examKind,
            blocksTeaching: item.event.blocksTeaching,
            sourceLabel: item.event.sourceLabel,
            sourceUrl: item.event.sourceUrl,
            note: item.event.note,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        insertedEvents.push(mapEventRow(row));
      }
      return { insertedTerms, insertedEvents };
    });
    createdTerms.push(...inserted.insertedTerms);
    createdEvents.push(...inserted.insertedEvents);
  }

  return {
    dryRun: params.dryRun,
    summary: {
      total: params.rawEvents.length,
      willCreate,
      willSkipDuplicates,
      willSkipCategories,
      invalid,
    },
    ...(rawTerms.length > 0
      ? {
          termSummary: {
            total: rawTerms.length,
            willCreate: termWillCreate,
            willMatchExisting: termWillMatch,
            invalid: termInvalid,
          },
          termRows,
        }
      : {}),
    rows,
    ...(createdTerms.length > 0 ? { createdTerms } : {}),
    createdEvents,
  };
}
