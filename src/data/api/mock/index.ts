import { LarasApi } from '../types';
import { createMockAcademicCalendarApi } from './academicCalendar';
import { createMockAdminApi } from './admin';
import { createMockAiApi } from './ai';
import { createMockAnalyticsApi } from './analytics';
import { createMockAssignmentsApi } from './assignments';
import { createMockAuditApi } from './audit';
import { createMockAuthApi } from './auth';
import { createMockBuilderApi } from './builder';
import { createMockCourseSectionsApi } from './courseSections';
import { createMockCoursesApi } from './courses';
import { createMockFilesApi } from './files';
import { createMockGradebookApi } from './gradebook';
import { createMockGradingApi } from './grading';
import { createMockBatchPreGradeApi } from './batchPreGrade';
import { createMockGradingContextMatrixApi } from './gradingContextMatrix';
import { createMockLearningProfilesApi } from './learningProfiles';
import { createMockLessonPlansApi } from './lessonPlans';
import { createMockLiveClassApi } from './liveClass';
import { createMockNotificationsApi } from './notifications';
import { createMockRosterApi } from './roster';
import { createMockScheduleApi } from './schedule';
import { MockOptions, MockStore } from './state';
import { createMockSupportApi } from './support';
import { createMockTelemetryApi } from './telemetry';

export function createMockApi(options: MockOptions = {}): LarasApi & { store: MockStore } {
  const store = new MockStore(options);
  return {
    store,
    auth: createMockAuthApi(store),
    admin: createMockAdminApi(store),
    courses: createMockCoursesApi(store),
    lessonPlans: createMockLessonPlansApi(store),
    learningProfiles: createMockLearningProfilesApi(store),
    roster: createMockRosterApi(store),
    courseSections: createMockCourseSectionsApi(store),
    schedule: createMockScheduleApi(store),
    academicCalendar: createMockAcademicCalendarApi(store),
    liveClass: createMockLiveClassApi(store),
    builder: createMockBuilderApi(store),
    assignments: createMockAssignmentsApi(store),
    grading: createMockGradingApi(store),
    batchPreGrade: createMockBatchPreGradeApi(store),
    gradingContextMatrix: createMockGradingContextMatrixApi(store),
    gradebook: createMockGradebookApi(store),
    files: createMockFilesApi(store),
    support: createMockSupportApi(store),
    ai: createMockAiApi(store),
    analytics: createMockAnalyticsApi(store),
    audit: createMockAuditApi(store),
    telemetry: createMockTelemetryApi(store),
    notifications: createMockNotificationsApi(store),
  };
}
