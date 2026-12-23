export function canonicalizeAnswers(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeAnswers);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const next = (value as Record<string, unknown>)[key];
      if (next !== undefined) {
        out[key] = canonicalizeAnswers(next);
      }
    }
    return out;
  }
  return value;
}

export function answersEqual(
  a: Record<string, unknown>,
  b: Record<string, unknown>
): boolean {
  return JSON.stringify(canonicalizeAnswers(a)) === JSON.stringify(canonicalizeAnswers(b));
}

export function shouldAdoptServerRevision(params: {
  localRevision: number;
  serverRevision: number | undefined;
  hasPendingSave: boolean;
  localAnswers: Record<string, unknown>;
  serverAnswers: Record<string, unknown>;
}): boolean {
  if (!Number.isInteger(params.serverRevision) || (params.serverRevision as number) < 0) {
    return false;
  }
  if ((params.serverRevision as number) <= params.localRevision) {
    return false;
  }
  if (params.hasPendingSave) {
    return false;
  }
  return answersEqual(params.localAnswers, params.serverAnswers);
}

export interface FlushableAutosaver {
  getPending: () => unknown;
  flush: () => Promise<boolean>;
  dispose: () => void;
}

/**
 * Sends any pending edit right away, then disposes the autosaver. Disposal waits for the
 * flush so an edit made while another save is in flight is still sent. Failed saves are
 * not retried after leaving the page; the local draft keeps them.
 */
export function flushAutosaverBeforeDispose(saver: FlushableAutosaver): void {
  if (!saver.getPending()) {
    saver.dispose();
    return;
  }
  void saver.flush().finally(() => saver.dispose());
}
