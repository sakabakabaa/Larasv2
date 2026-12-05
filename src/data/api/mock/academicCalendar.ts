import type {
  AcademicCalendarApi,
  AcademicCalendarImportRowPreview,
  AcademicCalendarImportTermPreview,
} from '../types';
import { ApiError } from '../types';
import type { AcademicCalendarEvent, AcademicTerm } from '../../../types/lms';
import {
  defaultBlocksTeachingForCategory,
  eventDuplicateKey,
  exportAcademicEventsToV1Json,
  mapV1EventToAcademicEvent,
  parseV1TermItem,
  termLookupKey,
  type ParsedCalendarTermInput,
} from '../../../shared/academicSchedule';
import { MockStore } from './state';

export function createMockAcademicCalendarApi(store: MockStore): AcademicCalendarApi {
  const ensureArrays = () => {
    if (!store.workspace.academicTerms) store.workspace.academicTerms = [];
    if (!store.workspace.academicCalendarEvents) store.workspace.academicCalendarEvents = [];
  };

  return {
    listTerms() {
      return store.runQuery(() => {
        ensureArrays();
        return { terms: [...(store.workspace.academicTerms ?? [])] };
      });
    },
    createTerm(input, requestId) {
      return store.runMutation('academicCalendar.createTerm', requestId, () => {
        ensureArrays();
        const terms = store.workspace.academicTerms!;
        if (terms.some((t) => t.academicYear === input.academicYear && t.semester === input.semester)) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: `A term for ${input.academicYear} (${input.semester}) already exists.`,
          });
        }
        const now = new Date().toISOString();
        if (input.isCurrent) {
          store.workspace.academicTerms = terms.map((t) => ({ ...t, isCurrent: false }));
        }
        const term: AcademicTerm = {
          id: `term-${Date.now().toString(36)}`,
          name: input.name.trim(),
          academicYear: input.academicYear.trim(),
          semester: input.semester,
          startDate: input.startDate,
          endDate: input.endDate,
          teachingWeeks: input.teachingWeeks ?? 16,
          isCurrent: Boolean(input.isCurrent),
          createdAt: now,
          updatedAt: now,
        };
        store.workspace.academicTerms = [...(store.workspace.academicTerms ?? []), term].sort((a, b) =>
          a.startDate.localeCompare(b.startDate)
        );
        return { term };
      });
    },
    updateTerm(termId, patch, requestId) {
      return store.runMutation('academicCalendar.updateTerm', requestId, () => {
        ensureArrays();
        const terms = store.workspace.academicTerms!;
        const idx = terms.findIndex((t) => t.id === termId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Academic term not found.' });
        if (patch.isCurrent === true) {
          for (let i = 0; i < terms.length; i += 1) {
            if (i !== idx) terms[i] = { ...terms[i], isCurrent: false };
          }
        }
        const next: AcademicTerm = {
          ...terms[idx],
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        terms[idx] = next;
        store.workspace.courses = store.workspace.courses.map((c) =>
          c.termId === termId
            ? {
                ...c,
                semester: next.name,
                courseDetails: { ...(c.courseDetails ?? {}), academicYear: next.academicYear },
              }
            : c
        );
        return { term: next };
      });
    },
    setCurrentTerm(termId, requestId) {
      return store.runMutation('academicCalendar.setCurrentTerm', requestId, () => {
        ensureArrays();
        const terms = store.workspace.academicTerms!;
        const idx = terms.findIndex((t) => t.id === termId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Academic term not found.' });
        store.workspace.academicTerms = terms.map((t) => ({
          ...t,
          isCurrent: t.id === termId,
        }));
        return { term: store.workspace.academicTerms[idx] };
      });
    },
    closeTerm(termId, options, requestId) {
      return store.runMutation('academicCalendar.closeTerm', requestId, () => {
        ensureArrays();
        const term = (store.workspace.academicTerms ?? []).find((t) => t.id === termId);
        if (!term) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Academic term not found.' });
        let archivedCount = 0;
        const now = new Date().toISOString();
        if (options.archiveCourses) {
          store.workspace.courses = store.workspace.courses.map((c) => {
            if (c.termId === termId && !c.archivedAt) {
              archivedCount += 1;
              return { ...c, archivedAt: now };
            }
            return c;
          });
        }
        return { term, closedEnrollmentCount: 0, archivedCount };
      });
    },
    deleteTerm(termId, requestId) {
      return store.runMutation('academicCalendar.deleteTerm', requestId, () => {
        ensureArrays();
        const referencing = store.workspace.courses.filter((c) => c.termId === termId).length;
        if (referencing > 0) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: `Cannot delete this term because ${referencing} course(s) are assigned to it.`,
          });
        }
        store.workspace.academicTerms = (store.workspace.academicTerms ?? []).filter((t) => t.id !== termId);
        return { deleted: true, termId };
      });
    },
    listEvents() {
      return store.runQuery(() => {
        ensureArrays();
        return { events: [...(store.workspace.academicCalendarEvents ?? [])] };
      });
    },
    createEvent(input, requestId) {
      return store.runMutation('academicCalendar.createEvent', requestId, () => {
        ensureArrays();
        const events = store.workspace.academicCalendarEvents!;
        const now = new Date().toISOString();
        const event: AcademicCalendarEvent = {
          id: `ace-${Date.now().toString(36)}`,
          termId: input.termId ?? null,
          title: input.title.trim(),
          startDate: input.startDate,
          endDate: input.endDate && input.endDate !== input.startDate ? input.endDate : null,
          category: input.category,
          examKind: input.category === 'exam_period' ? (input.examKind ?? null) : null,
          blocksTeaching:
            input.blocksTeaching !== undefined
              ? input.blocksTeaching
              : defaultBlocksTeachingForCategory(input.category),
          sourceLabel: input.sourceLabel ?? null,
          sourceUrl: input.sourceUrl ?? null,
          note: input.note ?? null,
          createdAt: now,
          updatedAt: now,
        };
        store.workspace.academicCalendarEvents = [...events, event].sort((a, b) =>
          a.startDate.localeCompare(b.startDate)
        );
        return { event };
      });
    },
    updateEvent(eventId, patch, requestId) {
      return store.runMutation('academicCalendar.updateEvent', requestId, () => {
        ensureArrays();
        const events = store.workspace.academicCalendarEvents!;
        const idx = events.findIndex((e) => e.id === eventId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Event not found.' });
        const next: AcademicCalendarEvent = {
          ...events[idx],
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        if (next.category !== 'exam_period') next.examKind = null;
        events[idx] = next;
        return { event: next };
      });
    },
    deleteEvent(eventId, requestId) {
      return store.runMutation('academicCalendar.deleteEvent', requestId, () => {
        ensureArrays();
        store.workspace.academicCalendarEvents = (store.workspace.academicCalendarEvents ?? []).filter(
          (e) => e.id !== eventId
        );
        return { deleted: true, eventId };
      });
    },
    importEvents(payload, options, requestId) {
      return store.runMutation('academicCalendar.importEvents', requestId, () => {
        ensureArrays();
        const existing = store.workspace.academicCalendarEvents ?? [];
        const existingTerms = store.workspace.academicTerms ?? [];
        const existingKeys = new Set(existing.map((e) => eventDuplicateKey(e.termId, e.title, e.startDate)));
        const seen = new Set<string>();
        const now = new Date().toISOString();

        const termMap = new Map<string, { id: string; name: string }>();
        for (const t of existingTerms) {
          termMap.set(termLookupKey(t.academicYear, t.semester), { id: t.id, name: t.name });
        }

        const rawTerms = Array.isArray(payload.terms) ? payload.terms : [];
        const termRows: AcademicCalendarImportTermPreview[] = [];
        const termsToCreate: Array<{ id: string; input: ParsedCalendarTermInput }> = [];
        let termWillCreate = 0;
        let termWillMatch = 0;
        let termInvalid = 0;

        rawTerms.forEach((raw, index) => {
          const parsed = parseV1TermItem(raw);
          if (parsed.status === 'invalid') {
            termInvalid += 1;
            termRows.push({
              index,
              name: raw.name?.trim() || `(term ${index + 1})`,
              academicYear: raw.academicYear?.trim() ?? '',
              semester: raw.semester === 'ganjil' || raw.semester === 'genap' ? raw.semester : '',
              startDate: raw.startDate?.trim() ?? '',
              endDate: raw.endDate?.trim() ?? '',
              teachingWeeks: Number(raw.teachingWeeks) || 16,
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
          const newId = `term-${Date.now().toString(36)}-${index}`;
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

        const fallbackTermLabel = payload.termId
          ? (existingTerms.find((t) => t.id === payload.termId)?.name ?? null)
          : null;

        const rows: AcademicCalendarImportRowPreview[] = [];
        const createdTerms: AcademicTerm[] = [];
        const createdEvents: AcademicCalendarEvent[] = [];
        let willCreate = 0;
        let willSkipDuplicates = 0;
        let willSkipCategories = 0;
        let invalid = 0;

        (payload.events ?? []).forEach((raw, index) => {
          const mapped = mapV1EventToAcademicEvent(raw, {
            termId: payload.termId ?? null,
            termLabel: fallbackTermLabel,
            resolveTermByYearSemester: (academicYear, semester) =>
              termMap.get(termLookupKey(academicYear, semester)) ?? null,
          });
          if (mapped.status === 'skipped_category') {
            willSkipCategories += 1;
            rows.push({
              index,
              title: raw.title ?? `(row ${index + 1})`,
              startDate: raw.start ?? '',
              endDate: raw.end ?? null,
              status: 'skip_category',
              reason: mapped.reason,
            });
            return;
          }
          if (mapped.status === 'invalid') {
            invalid += 1;
            rows.push({
              index,
              title: raw.title ?? `(row ${index + 1})`,
              startDate: raw.start ?? '',
              endDate: raw.end ?? null,
              status: 'invalid',
              reason: mapped.reason,
            });
            return;
          }
          const key = eventDuplicateKey(mapped.event.termId, mapped.event.title, mapped.event.startDate);
          if (existingKeys.has(key) || seen.has(key)) {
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
              reason: 'Duplicate event',
            });
            return;
          }
          seen.add(key);
          willCreate += 1;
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
          if (!options.dryRun) {
            const ev: AcademicCalendarEvent = {
              id: `ace-${Date.now().toString(36)}-${index}`,
              ...mapped.event,
              createdAt: now,
              updatedAt: now,
            };
            createdEvents.push(ev);
          }
        });

        if (!options.dryRun && termsToCreate.length > 0) {
          let nextTerms = [...existingTerms];
          for (const item of termsToCreate) {
            if (item.input.isCurrent) {
              nextTerms = nextTerms.map((t) => ({ ...t, isCurrent: false }));
            }
            const created: AcademicTerm = {
              id: item.id,
              ...item.input,
              createdAt: now,
              updatedAt: now,
            };
            createdTerms.push(created);
            nextTerms.push(created);
          }
          store.workspace.academicTerms = nextTerms.sort((a, b) =>
            a.startDate.localeCompare(b.startDate)
          );
        }

        if (!options.dryRun && createdEvents.length > 0) {
          store.workspace.academicCalendarEvents = [...existing, ...createdEvents].sort((a, b) =>
            a.startDate.localeCompare(b.startDate)
          );
        }

        return {
          dryRun: options.dryRun,
          summary: {
            total: (payload.events ?? []).length,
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
      });
    },
    extractFromPdf(_payload, requestId) {
      return store.runMutation('academicCalendar.extractFromPdf', requestId, () => {
        throw new ApiError({
          code: 'VALIDATION_ERROR',
          status: 400,
          message: 'PDF AI extraction requires the live server backend (not available in offline mock mode).',
        });
      });
    },
    exportEvents() {
      return store.runQuery(() => {
        ensureArrays();
        return exportAcademicEventsToV1Json(
          store.workspace.academicCalendarEvents ?? [],
          store.workspace.academicTerms ?? []
        );
      });
    },
  };
}
