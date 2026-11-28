import { LarasApi } from '../types';
import { createRealAcademicCalendarApi } from './academicCalendar';
import { createRealAdminApi } from './admin';
import { createRealAiApi } from './ai';
import { createRealAnalyticsApi } from './analytics';
import { createRealAssignmentsApi } from './assignments';
import { createRealAuditApi } from './audit';
import { createRealAuthApi } from './auth';
import { createRealBuilderApi } from './builder';
import { createRealCoursesApi } from './courses';
import { createRealFilesApi } from './files';
import { createRealGradebookApi } from './gradebook';
import { createRealGradingApi } from './grading';
import { createRealLiveClassApi } from './liveClass';
import { createRealRosterApi } from './roster';
import { createRealScheduleApi } from './schedule';
import { createRealSupportApi } from './support';
import { createRealTelemetryApi } from './telemetry';

export function createRealApi(): LarasApi {
  return {
    auth: createRealAuthApi(),
    admin: createRealAdminApi(),
    courses: createRealCoursesApi(),
    roster: createRealRosterApi(),
    schedule: createRealScheduleApi(),
    academicCalendar: createRealAcademicCalendarApi(),
    liveClass: createRealLiveClassApi(),
    builder: createRealBuilderApi(),
    assignments: createRealAssignmentsApi(),
    grading: createRealGradingApi(),
    gradebook: createRealGradebookApi(),
    files: createRealFilesApi(),
    support: createRealSupportApi(),
    ai: createRealAiApi(),
    analytics: createRealAnalyticsApi(),
    audit: createRealAuditApi(),
    telemetry: createRealTelemetryApi(),
  };
}
