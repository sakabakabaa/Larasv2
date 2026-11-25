export interface SavePayload { answers: Record<string, unknown>; requestId: string; baseRevision: number; }
export interface AutosaveOptions { save: (payload: SavePayload) => Promise<{ revision?: number }>; delayMs?: number; timers?: { set: typeof setTimeout; clear: typeof clearTimeout }; requestId?: () => string; }
export function createAutosaver(options: AutosaveOptions) {
  const timers = options.timers ?? { set: setTimeout, clear: clearTimeout };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let snapshot: Record<string, unknown> = {};
  let revision = 0;
  let pending: SavePayload | null = null;
  let disposed = false;
  let inFlight: Promise<boolean> | null = null;
  let rerun = false;
  let backoff = options.delayMs ?? 700;
  const newId = options.requestId ?? (() => globalThis.crypto?.randomUUID?.() ?? `live-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const schedule = (delay: number) => { if (disposed) return; if (timer) timers.clear(timer); timer = timers.set(() => { timer = undefined; void flush(); }, delay); };
  const edit = (answers: Record<string, unknown>, baseRevision = revision) => { snapshot = structuredClone(answers); pending = { answers: structuredClone(answers), requestId: inFlight ? newId() : pending?.requestId ?? newId(), baseRevision }; if (inFlight) rerun = true; schedule(options.delayMs ?? 700); };
  const flush = async (): Promise<boolean> => {
    if (disposed) return false;
    if (timer) { timers.clear(timer); timer = undefined; }
    if (inFlight) { rerun = true; return inFlight; }
    if (!pending) return true;
    const request = pending;
    inFlight = options.save(request).then((result) => {
      revision = result.revision ?? request.baseRevision + 1;
      if (pending?.requestId === request.requestId) pending = null;
      else if (pending) pending.baseRevision = revision;
      backoff = options.delayMs ?? 700;
      return true;
    }).catch((error: unknown) => { const status = (error as { status?: number })?.status; if (status === undefined || status === 0 || status >= 500 || (error as { name?: string })?.name === 'TypeError') { schedule(backoff); backoff = Math.min(backoff * 2, 60000); } return false; }).finally(() => { inFlight = null; if (rerun && pending) { rerun = false; schedule(options.delayMs ?? 700); } });
    return inFlight;
  };
  const reconnect = () => { if (pending) schedule(0); };
  const pause = () => { if (timer) timers.clear(timer); timer = undefined; };
  const hold = () => { pause(); pending = null; rerun = false; };
  const restore = (answers: Record<string, unknown>, baseRevision: number, requestId?: string) => { snapshot = structuredClone(answers); revision = baseRevision; pending = requestId ? { answers: structuredClone(answers), requestId, baseRevision } : null; };
  const dispose = () => { disposed = true; if (timer) timers.clear(timer); timer = undefined; };
  return { edit, restore, flush, reconnect, pause, hold, dispose, getSnapshot: () => structuredClone(snapshot), getPending: () => pending ? structuredClone(pending) : null, setRevision: (value: number) => { if (Number.isInteger(value) && value >= 0) revision = value; }, getRevision: () => revision };
}
