export interface SavePayload { answers: Record<string, unknown>; requestId: string; baseRevision: number; }
export interface AutosaveOptions { save: (payload: SavePayload) => Promise<{ revision?: number }>; delayMs?: number; timers?: { set: typeof setTimeout; clear: typeof clearTimeout }; requestId?: () => string; }
export function createAutosaver(options: AutosaveOptions) {
  // Browsers throw "Illegal invocation" when setTimeout/clearTimeout are called with any `this`
  // other than the window, so the defaults must be wrapped instead of stored as methods.
  const timers = options.timers ?? {
    set: ((handler: TimerHandler, delay?: number) => setTimeout(handler, delay)) as typeof setTimeout,
    clear: ((id?: Parameters<typeof clearTimeout>[0]) => clearTimeout(id)) as typeof clearTimeout,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let snapshot: Record<string, unknown> = {};
  let revision = 0;
  let pending: SavePayload | null = null;
  let uncertain: SavePayload | null = null;
  let disposed = false;
  let inFlight: Promise<boolean> | null = null;
  let rerun = false;
  let backoff = options.delayMs ?? 700;
  const newId = options.requestId ?? (() => globalThis.crypto?.randomUUID?.() ?? `live-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const schedule = (delay: number) => { if (disposed) return; if (timer) timers.clear(timer); timer = timers.set(() => { timer = undefined; void flush(); }, delay); };
  const edit = (answers: Record<string, unknown>, baseRevision = revision) => {
    snapshot = structuredClone(answers);
    if (pending) {
      // An unacknowledged request must be replayed with its original body before
      // sending the newer edit against the revision returned by that replay.
      if (!uncertain) uncertain = structuredClone(pending);
      pending = { answers: structuredClone(answers), requestId: newId(), baseRevision };
    } else pending = { answers: structuredClone(answers), requestId: newId(), baseRevision };
    if (inFlight) rerun = true;
    schedule(options.delayMs ?? 700);
  };
  const flush = async (): Promise<boolean> => {
    if (disposed) return false;
    if (timer) { timers.clear(timer); timer = undefined; }
    if (inFlight) {
      rerun = true;
      const saved = await inFlight;
      if (!saved) return false;
      return pending || uncertain ? flush() : true;
    }
    if (!pending && !uncertain) return true;
    const request = uncertain ?? pending!;
    inFlight = options.save(request).then((result) => {
      revision = result.revision ?? request.baseRevision + 1;
      if (uncertain?.requestId === request.requestId) {
        uncertain = null;
        if (pending) { pending.baseRevision = revision; rerun = true; }
      } else if (pending?.requestId === request.requestId) pending = null;
      backoff = options.delayMs ?? 700;
      return true;
    }).catch((error: unknown) => {
      const status = (error as { status?: number })?.status;
      if (status === 401) { pending = null; uncertain = null; rerun = false; }
      else if (status === 429 || status === undefined || status === 0 || status >= 500 || (error as { name?: string })?.name === 'TypeError') { schedule(backoff); backoff = Math.min(backoff * 2, 60000); }
      else if (status >= 400) { pending = null; uncertain = null; rerun = false; }
      return false;
    }).finally(() => { inFlight = null; if (rerun && (pending || uncertain)) { rerun = false; schedule(options.delayMs ?? 700); } });
    return inFlight;
  };
  const reconnect = () => { if (pending) schedule(0); };
  const pause = () => { if (timer) timers.clear(timer); timer = undefined; };
  const hold = () => { pause(); pending = null; uncertain = null; rerun = false; };
  const restore = (answers: Record<string, unknown>, baseRevision: number, requestId?: string) => { pause(); snapshot = structuredClone(answers); revision = baseRevision; pending = requestId ? { answers: structuredClone(answers), requestId, baseRevision } : null; uncertain = null; rerun = false; };
  const dispose = () => { disposed = true; if (timer) timers.clear(timer); timer = undefined; };
  return { edit, restore, flush, reconnect, pause, hold, finalize: () => { pause(); pending = null; uncertain = null; rerun = false; disposed = true; }, dispose, getSnapshot: () => structuredClone(snapshot), getPending: () => pending ? structuredClone(pending) : uncertain ? structuredClone(uncertain) : null, setRevision: (value: number) => { if (Number.isInteger(value) && value >= 0) revision = value; }, getRevision: () => revision };
}
