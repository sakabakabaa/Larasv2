import {
  filterAndSortParticipants,
  type AssignmentParticipantRow,
  type GradingQueueFilter,
  type GradingQueueSort,
} from './gradingRules';
import type { SectionSelection } from './penilaianSort';

export interface StudioQueueItem {
  kind: 'submission';
  id: string;
  row: AssignmentParticipantRow;
}

export function buildStudioQueue(
  assignmentRows: AssignmentParticipantRow[],
  options: {
    filter: GradingQueueFilter;
    search: string;
    sort: GradingQueueSort;
    section: SectionSelection;
    importedIds?: ReadonlySet<string> | null;
  }
): StudioQueueItem[] {
  return filterAndSortParticipants(assignmentRows, options)
    .filter(({ submission }) => !options.importedIds || (submission && options.importedIds.has(submission.id)))
    .map((row) => ({
      kind: 'submission',
      id: `submission:${row.student.id}`,
      row,
    }));
}
