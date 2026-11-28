export interface AssignmentDraft {
  answers: Record<string, unknown>;
  updatedAt: number;
  pendingRequestId?: string;
}

const safePart = (value: string) => encodeURIComponent(value.trim()).replace(/%/g, '_');

export function assignmentDraftKey(
  userId: string | null | undefined,
  assignmentId: string
): string | null {
  return userId && assignmentId
    ? `larasv2-assignment-draft:${safePart(userId)}:${safePart(assignmentId)}`
    : null;
}

export function readAssignmentDraft(
  storage: Pick<Storage, 'getItem'> | null,
  key: string
): AssignmentDraft | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<AssignmentDraft>;
    if (
      !value ||
      typeof value.answers !== 'object' ||
      value.answers === null ||
      Array.isArray(value.answers)
    ) {
      return null;
    }
    return {
      answers: value.answers as Record<string, unknown>,
      updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt! : Date.now(),
      pendingRequestId:
        typeof value.pendingRequestId === 'string' ? value.pendingRequestId : undefined,
    };
  } catch {
    return null;
  }
}

export function writeAssignmentDraft(
  storage: Pick<Storage, 'setItem'> | null,
  key: string,
  draft: AssignmentDraft
): boolean {
  try {
    storage?.setItem(key, JSON.stringify({ ...draft, updatedAt: Date.now() }));
    return Boolean(storage);
  } catch {
    return false;
  }
}

export function clearAssignmentDraft(
  storage: Pick<Storage, 'removeItem'> | null,
  key: string
): void {
  try {
    storage?.removeItem(key);
  } catch {
    /* unavailable storage */
  }
}
