import { GradebookApi, paginateArray } from '../types';
import { MockStore } from './state';

export function createMockGradebookApi(store: MockStore): GradebookApi {
  return {
    listReleaseHistory(params) {
      return store.runQuery(() => {
        const items = store.workspace.releaseHistory.filter(
          (r) => !params?.courseId || r.courseId === params.courseId
        );
        return paginateArray(items, params);
      });
    },
  };
}
