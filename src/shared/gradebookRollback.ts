import type { GradebookColumn, GradebookEntry } from '../types/lms.ts';

export function rollbackGradebookColumnUpdate(
  columns: GradebookColumn[],
  columnId: string,
  previousColumn: GradebookColumn | undefined,
  patchKeys: ReadonlyArray<keyof GradebookColumn>
): GradebookColumn[] {
  if (!previousColumn) return columns;
  const idx = columns.findIndex((c) => c.id === columnId);
  if (idx < 0) return columns;
  const next = [...columns];
  const merged: GradebookColumn = { ...next[idx] };
  const targetRecord = merged as unknown as Record<string, unknown>;
  const prevRecord = previousColumn as unknown as Record<string, unknown>;
  for (const key of patchKeys) {
    targetRecord[key] = prevRecord[key];
  }
  next[idx] = merged;
  return next;
}

export function rollbackGradebookColumnDelete(
  columns: GradebookColumn[],
  deletedColumn: GradebookColumn | undefined,
  originalIndex?: number
): GradebookColumn[] {
  if (!deletedColumn) return columns;
  if (columns.some((c) => c.id === deletedColumn.id)) return columns;
  const next = [...columns];
  const insertAt =
    typeof originalIndex === 'number' && originalIndex >= 0
      ? Math.min(originalIndex, next.length)
      : next.length;
  next.splice(insertAt, 0, deletedColumn);
  return next;
}

export function rollbackGradebookEntriesDelete(
  entries: GradebookEntry[],
  deletedEntries: ReadonlyArray<GradebookEntry>
): GradebookEntry[] {
  if (deletedEntries.length === 0) return entries;
  const existingKeys = new Set(entries.map((e) => `${e.columnId}:${e.studentId}`));
  const toRestore = deletedEntries.filter(
    (e) => !existingKeys.has(`${e.columnId}:${e.studentId}`)
  );
  if (toRestore.length === 0) return entries;
  return [...entries, ...toRestore];
}

export function rollbackGradebookEntryUpsert(
  entries: GradebookEntry[],
  params: {
    columnId: string;
    studentId: string;
    previousEntry: GradebookEntry | undefined;
    optimisticId: string;
    optimisticUpdatedAt: string;
  }
): GradebookEntry[] {
  const idx = entries.findIndex(
    (e) => e.columnId === params.columnId && e.studentId === params.studentId
  );
  if (idx < 0) return entries;
  const current = entries[idx];
  const isSameOptimisticWrite =
    current.id === params.optimisticId && current.updatedAt === params.optimisticUpdatedAt;
  if (!isSameOptimisticWrite) return entries;

  const next = [...entries];
  if (params.previousEntry) {
    next[idx] = params.previousEntry;
  } else {
    next.splice(idx, 1);
  }
  return next;
}
