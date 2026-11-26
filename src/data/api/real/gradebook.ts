import { safeApiCall } from '../http';
import { GradebookApi, paginateArray } from '../types';
import { fetchWorkspaceCached } from './courses';

export function createRealGradebookApi(): GradebookApi {
  return {
    listReleaseHistory(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const items = (ws.releaseHistory ?? []).filter(
          (r) => !params?.courseId || r.courseId === params.courseId
        );
        return paginateArray(items, params);
      });
    },
  };
}
