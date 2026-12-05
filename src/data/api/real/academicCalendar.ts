import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import type {
  AcademicCalendarApi,
  AcademicCalendarImportResult,
  AcademicCalendarPdfExtractResult,
} from '../types';
import type { AcademicCalendarEvent, AcademicTerm } from '../../../types/lms';
import type { V1CalendarJsonPayload } from '../../../shared/academicSchedule';

export function createRealAcademicCalendarApi(): AcademicCalendarApi {
  return {
    listTerms() {
      return safeApiCall(() =>
        rawApiRequest<{ terms: AcademicTerm[] }>('/api/academic-calendar/terms')
      );
    },
    createTerm(input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ term: AcademicTerm }>('/api/academic-calendar/terms', {
          method: 'POST',
          body: input,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateTerm(termId, patch, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ term: AcademicTerm }>(
          `/api/academic-calendar/terms/${encodeURIComponent(termId)}`,
          { method: 'PATCH', body: patch, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setCurrentTerm(termId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ term: AcademicTerm }>(
          `/api/academic-calendar/terms/${encodeURIComponent(termId)}/set-current`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    closeTerm(termId, options, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          term: AcademicTerm;
          closedEnrollmentCount: number;
          archivedCount: number;
        }>(`/api/academic-calendar/terms/${encodeURIComponent(termId)}/close`, {
          method: 'POST',
          body: options,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteTerm(termId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ deleted: boolean; termId: string }>(
          `/api/academic-calendar/terms/${encodeURIComponent(termId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    listEvents() {
      return safeApiCall(() =>
        rawApiRequest<{ events: AcademicCalendarEvent[] }>('/api/academic-calendar/events')
      );
    },
    createEvent(input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ event: AcademicCalendarEvent }>(
          '/api/academic-calendar/events',
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateEvent(eventId, patch, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ event: AcademicCalendarEvent }>(
          `/api/academic-calendar/events/${encodeURIComponent(eventId)}`,
          { method: 'PATCH', body: patch, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteEvent(eventId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ deleted: boolean; eventId: string }>(
          `/api/academic-calendar/events/${encodeURIComponent(eventId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    importEvents(payload, options, requestId) {
      return safeApiCall(async () => {
        const query = options.dryRun ? '?dryRun=true' : '';
        const res = await rawApiRequest<AcademicCalendarImportResult>(
          `/api/academic-calendar/import${query}`,
          { method: 'POST', body: payload, requestId }
        );
        if (!options.dryRun) {
          swrCache.invalidate('workspace');
        }
        return res;
      });
    },
    extractFromPdf(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest<AcademicCalendarPdfExtractResult>('/api/academic-calendar/extract-pdf', {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    exportEvents() {
      return safeApiCall(() =>
        rawApiRequest<V1CalendarJsonPayload>('/api/academic-calendar/export')
      );
    },
  };
}
