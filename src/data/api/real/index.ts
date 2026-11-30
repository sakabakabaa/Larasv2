import { LarasApi } from '../types';
import { createRealAcademicCalendarApi } from './academicCalendar';
import { createRealAdminApi } from './admin';
import { createRealAiApi } from './ai';
import { createRealAnalyticsApi } from './analytics';
import { createRealAssignmentsApi } from './assignments';
import { createRealAuditApi } from './audit';
import { createRealAuthApi } from './auth';
import { createRealBuilderApi } from './builder';
import { createRealCourseSectionsApi } from './courseSections';
import { createRealCoursesApi } from './courses';
import { createRealFilesApi } from './files';
import { createRealGradebookApi } from './gradebook';
import { createRealGradingApi } from './grading';
import { createRealBatchPreGradeApi } from './batchPreGrade';
import { createRealGradingContextMatrixApi } from './gradingContextMatrix';
import { createRealLearningProfilesApi } from './learningProfiles';
import { createRealLessonPlansApi } from './lessonPlans';
import { createRealLiveClassApi } from './liveClass';
import { createRealNotificationsApi } from './notifications';
import { createRealRosterApi } from './roster';
import { createRealScheduleApi } from './schedule';
import { createRealSupportApi } from './support';
import { createRealTelemetryApi } from './telemetry';

export function createRealApi(): LarasApi {
  return {
    auth: createRealAuthApi(),
    admin: createRealAdminApi(),
    courses: createRealCoursesApi(),
    lessonPlans: createRealLessonPlansApi(),
    learningProfiles: createRealLearningProfilesApi(),
    roster: createRealRosterApi(),
    courseSections: createRealCourseSectionsApi(),
    schedule: createRealScheduleApi(),
    academicCalendar: createRealAcademicCalendarApi(),
    liveClass: createRealLiveClassApi(),
    builder: createRealBuilderApi(),
    assignments: createRealAssignmentsApi(),
    grading: createRealGradingApi(),
    batchPreGrade: createRealBatchPreGradeApi(),
    gradingContextMatrix: createRealGradingContextMatrixApi(),
    gradebook: createRealGradebookApi(),
    files: createRealFilesApi(),
    support: createRealSupportApi(),
    ai: createRealAiApi(),
    analytics: createRealAnalyticsApi(),
    audit: createRealAuditApi(),
    telemetry: createRealTelemetryApi(),
    notifications: createRealNotificationsApi(),
  };
}
