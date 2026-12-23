export interface ViewTransitionOrigin {
  x: number;
  y: number;
}

/** `expand` also morphs the element marked `data-vt="grade-table"` (see index.css). */
export type ViewTransitionKind = 'reveal' | 'fade' | 'expand';

export interface ViewTransitionHandle {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition: () => void;
}

export interface ViewTransitionElement {
  dataset: Record<string, string | undefined>;
  style?: {
    setProperty: (name: string, value: string) => void;
    removeProperty: (name: string) => void;
  };
  clientWidth?: number;
  clientHeight?: number;
  getAttribute?: (name: string) => string | null;
  animate?: (
    keyframes: Record<string, string[] | number[]>,
    options: {
      duration: number;
      easing: string;
      pseudoElement: string;
    }
  ) => unknown;
}

export interface ViewTransitionDocument {
  documentElement: ViewTransitionElement;
  visibilityState?: DocumentVisibilityState | string;
  defaultView?: {
    innerWidth?: number;
    innerHeight?: number;
    matchMedia?: (query: string) => { matches: boolean };
  } | null;
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionHandle;
}

export interface ShouldAnimateParams {
  supported: boolean;
  reducedMotion: boolean;
  initialLoad?: boolean;
  visible?: boolean;
}

export interface RunViewTransitionOptions {
  origin?: ViewTransitionOrigin | null;
  kind?: ViewTransitionKind;
  durationMs?: number;
  reducedMotion?: boolean;
  initialLoad?: boolean;
  safetyTimeoutMs?: number;
  doc?: ViewTransitionDocument;
}

const DEFAULT_REVEAL_DURATION_MS = 500;
const DEFAULT_FADE_DURATION_MS = 250;
const DEFAULT_SAFETY_TIMEOUT_MS = 1500;
const TRANSITION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

interface ActiveTransitionEntry {
  handle: ViewTransitionHandle;
  cleanup: () => void;
}

const activeTransitions = new WeakMap<ViewTransitionDocument, ActiveTransitionEntry>();

export function supportsViewTransitions(
  doc: ViewTransitionDocument | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as ViewTransitionDocument)
    : null
): boolean {
  return Boolean(doc && typeof doc.startViewTransition === 'function');
}

export function farthestCornerRadius(
  x: number,
  y: number,
  width: number,
  height: number
): number {
  const safeWidth = Math.max(0, width);
  const safeHeight = Math.max(0, height);
  const maxX = Math.max(Math.abs(x), Math.abs(safeWidth - x));
  const maxY = Math.max(Math.abs(y), Math.abs(safeHeight - y));
  return Math.hypot(maxX, maxY);
}

export function shouldAnimate({
  supported,
  reducedMotion,
  initialLoad = false,
  visible = true,
}: ShouldAnimateParams): boolean {
  return supported && !reducedMotion && !initialLoad && visible;
}

function readFallbackReducedMotion(doc: ViewTransitionDocument | null): boolean {
  const root = doc?.documentElement;
  const attr = root?.getAttribute?.('data-reduced-motion') ?? root?.dataset?.reducedMotion;
  if (attr === 'true') return true;
  if (attr === 'false') return false;
  const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

export async function runWithViewTransition(
  update: () => void | Promise<void>,
  options: RunViewTransitionOptions = {}
): Promise<void> {
  const doc: ViewTransitionDocument | null =
    options.doc ??
    (typeof document !== 'undefined' ? (document as unknown as ViewTransitionDocument) : null);

  if (!doc) {
    await update();
    return;
  }

  const supported = supportsViewTransitions(doc);
  const reducedMotion = options.reducedMotion ?? readFallbackReducedMotion(doc);
  const visible = doc.visibilityState !== 'hidden';

  const existing = activeTransitions.get(doc);
  if (existing) {
    try {
      existing.handle.skipTransition();
    } catch {
      // ignore skip errors
    }
    existing.cleanup();
    // Apply the newer update immediately so rapid double-clicks settle on the latest state.
    await update();
    return;
  }

  if (
    !shouldAnimate({
      supported,
      reducedMotion,
      initialLoad: options.initialLoad ?? false,
      visible,
    })
  ) {
    await update();
    return;
  }

  const kind: ViewTransitionKind = options.kind ?? (options.origin ? 'reveal' : 'fade');
  const durationMs =
    options.durationMs ??
    (kind === 'reveal' ? DEFAULT_REVEAL_DURATION_MS : DEFAULT_FADE_DURATION_MS);
  const safetyTimeoutMs = options.safetyTimeoutMs ?? DEFAULT_SAFETY_TIMEOUT_MS;

  const root = doc.documentElement;
  root.dataset.vtKind = kind;
  root.style?.setProperty('--vt-duration', `${durationMs}ms`);

  let cleaned = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    delete root.dataset.vtKind;
    root.style?.removeProperty('--vt-duration');
    const current = activeTransitions.get(doc);
    if (current && current.cleanup === cleanup) {
      activeTransitions.delete(doc);
    }
  };

  let transition: ViewTransitionHandle;
  try {
    transition = doc.startViewTransition!(() => update());
  } catch {
    cleanup();
    await update();
    return;
  }

  activeTransitions.set(doc, { handle: transition, cleanup });

  timer = setTimeout(() => {
    try {
      transition.skipTransition();
    } catch {
      // ignore skip errors
    }
    cleanup();
  }, safetyTimeoutMs);

  try {
    await transition.ready;
    if (!cleaned && typeof root.animate === 'function') {
      if (kind === 'reveal' && options.origin) {
        const { x, y } = options.origin;
        const width = doc.defaultView?.innerWidth ?? root.clientWidth ?? 0;
        const height = doc.defaultView?.innerHeight ?? root.clientHeight ?? 0;
        const radius = farthestCornerRadius(x, y, width, height);
        root.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`],
          },
          {
            duration: durationMs,
            easing: TRANSITION_EASING,
            pseudoElement: '::view-transition-new(root)',
          }
        );
      } else if (kind === 'fade') {
        root.animate(
          {
            opacity: [0, 1],
          },
          {
            duration: durationMs,
            easing: TRANSITION_EASING,
            pseudoElement: '::view-transition-new(root)',
          }
        );
      }
    }
  } catch {
    // Ignore aborted or skipped ready promises.
  }

  try {
    await transition.finished;
  } catch {
    // Swallow transition abort rejections so callers never receive unhandled rejections.
  } finally {
    cleanup();
  }
}
