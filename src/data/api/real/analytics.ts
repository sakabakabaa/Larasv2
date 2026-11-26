import { swrCache } from '../cache';
import { rawApiRequest, rawTextRequest, safeApiCall } from '../http';
import { AnalyticsApi, CourseAnalyticsPayload } from '../types';

export function createRealAnalyticsApi(): AnalyticsApi {
  return {
    getCourseAnalytics(courseId) {
      return safeApiCall(() =>
        swrCache.getOrFetch(`analytics:${courseId}`, () =>
          rawApiRequest<CourseAnalyticsPayload>(
            `/api/courses/${encodeURIComponent(courseId)}/analytics`
          )
        )
      );
    },
    exportResearchCsv(courseId) {
      return safeApiCall(() =>
        rawTextRequest(`/api/courses/${encodeURIComponent(courseId)}/research-export.csv`)
      );
    },
  };
}
