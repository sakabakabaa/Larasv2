export interface LiveDraft { answers: Record<string, unknown>; baseRevision: number; pendingRequestId?: string; updatedAt: number; }
const safePart = (value: string) => encodeURIComponent(value.trim()).replace(/%/g, '_');
export function liveDraftKey(userId: string | null | undefined, sessionId: string): string | null {
  return userId && sessionId ? `larasv2-live-draft:${safePart(userId)}:${safePart(sessionId)}` : null;
}
export function readLiveDraft(storage: Pick<Storage, 'getItem'> | null, key: string): LiveDraft | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LiveDraft>;
    if (!value || typeof value.answers !== 'object' || value.answers === null || Array.isArray(value.answers)) return null;
    return { answers: value.answers as Record<string, unknown>, baseRevision: Number.isInteger(value.baseRevision) ? value.baseRevision! : 0, pendingRequestId: typeof value.pendingRequestId === 'string' ? value.pendingRequestId : undefined, updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt! : Date.now() };
  } catch { return null; }
}
export function writeLiveDraft(storage: Pick<Storage, 'setItem'> | null, key: string, draft: LiveDraft): boolean {
  try { storage?.setItem(key, JSON.stringify({ ...draft, updatedAt: Date.now() })); return Boolean(storage); } catch { return false; }
}
export function clearLiveDraft(storage: Pick<Storage, 'removeItem'> | null, key: string): void { try { storage?.removeItem(key); } catch { /* unavailable storage */ } }
