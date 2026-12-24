/** A change to an existing lesson, task, live class, file, exam or own calendar entry that the AI helper prepared. */
export type CourseItemField =
  | 'title' | 'dueDate' | 'dueTime' | 'points' | 'tries' | 'posted'
  | 'date' | 'startTime' | 'duration' | 'week' | 'status' | 'results' | 'class'
  | 'endTime' | 'room' | 'notes' | 'folder' | 'visibleTo' | 'inTrash' | 'topic';
export type CourseItemValue = string | number | boolean | null;

export interface CourseItemChangePayload {
  kind: 'lesson' | 'task' | 'live_class' | 'file' | 'exam' | 'event';
  targetId: string;
  title: string;
  /** null = every class. */
  className: string | null;
  changes: Array<{
    field: CourseItemField;
    before: CourseItemValue;
    after: CourseItemValue;
    /** class, folder and visibleTo: names for the ids. */
    beforeName?: string | null;
    afterName?: string | null;
  }>;
  remove: boolean;
  /** remove: students whose answers go with it. */
  answerCount: number;
}
