import { lazyView } from './lazyView';

/** Shared by the practice screen and the assistant drawer, so one download serves both. */
export const StudentPracticeView = lazyView(() =>
  import('./StudentPracticeView').then((m) => m.StudentPracticeView)
);
