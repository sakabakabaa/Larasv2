import { AnalyticsApi } from '../types';
import { MockStore } from './state';

export function createMockAnalyticsApi(store: MockStore): AnalyticsApi {
  return {
    getCourseAnalytics(courseId) {
      return store.runQuery(() => {
        const subs = store.workspace.submissions.filter((s) => s.courseId === courseId);
        const graded = subs.filter((s) => s.status === 'graded' && typeof s.score === 'number');
        const avg =
          graded.length > 0
            ? Math.round(
                graded.reduce((acc, s) => acc + (s.overrideScore ?? s.score ?? 0), 0) / graded.length
              )
            : null;
        const active = subs.filter((s) => s.status === 'submitted' || s.status === 'graded').length;
        return {
          courseId,
          submissionsCount: subs.length,
          averageScore: avg,
          completionRate: subs.length > 0 ? Math.round((active / subs.length) * 100) : 0,
        };
      });
    },
    exportResearchCsv(courseId) {
      return store.runQuery(() => {
        const subs = store.workspace.submissions.filter((s) => s.courseId === courseId);
        const lines = ['pseudonym,assignment_id,status,score'];
        subs.forEach((s, idx) => {
          lines.push(`ANON-${String(idx + 1).padStart(3, '0')},${s.assignmentId},${s.status},${s.score ?? ''}`);
        });
        return lines.join('\n');
      });
    },
  };
}
