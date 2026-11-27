export type MotionPreference = 'system' | 'full' | 'reduced';

export function parseMotionPreference(raw: string | null | undefined): MotionPreference {
  if (raw === 'system' || raw === 'full' || raw === 'reduced') {
    return raw;
  }
  return 'system';
}

export function resolveReducedMotion(
  preference: MotionPreference,
  systemPrefersReduced: boolean
): boolean {
  if (preference === 'reduced') return true;
  if (preference === 'full') return false;
  return systemPrefersReduced;
}

/** Caps list stagger delay so long lists never feel sluggish. */
export function getStaggerDelay(index: number, step = 0.028, max = 0.18): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0;
  const safeMax = Number.isFinite(max) && max >= 0 ? max : 0;
  return Math.min(index * safeStep, safeMax);
}

export function clampProgressPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, percent));
}

export type PaneSide = 'left' | 'right';

export type PopoverPlacement =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'top-center'
  | 'bottom-center';

export interface PopoverOriginConfig {
  transformOrigin: string;
  initialY: number;
  initialScale: number;
}

/**
 * Returns the horizontal slide offset (in px) for a collapsible workspace pane's
 * fixed-width inner wrapper so content glides without text reflow.
 */
export function getPaneSlideOffset(
  side: PaneSide,
  reducedMotion: boolean,
  distance = 12
): number {
  if (reducedMotion) return 0;
  const safeDist = Number.isFinite(distance) && distance > 0 ? Math.min(distance, 40) : 12;
  return side === 'left' ? -safeDist : safeDist;
}

/**
 * Maps a popover's placement relative to its trigger into CSS transform-origin
 * and initial entrance offset/scale, honoring reduced motion.
 */
export function getPopoverOrigin(
  placement: PopoverPlacement,
  reducedMotion: boolean
): PopoverOriginConfig {
  const originMap: Record<PopoverPlacement, string> = {
    'top-left': 'bottom left',
    'top-right': 'bottom right',
    'top-center': 'bottom center',
    'bottom-left': 'top left',
    'bottom-right': 'top right',
    'bottom-center': 'top center',
  };

  const transformOrigin = originMap[placement] ?? 'top right';
  if (reducedMotion) {
    return { transformOrigin, initialY: 0, initialScale: 1 };
  }

  const opensUpward = placement.startsWith('top-');
  return {
    transformOrigin,
    initialY: opensUpward ? 5 : -5,
    initialScale: 0.96,
  };
}

/**
 * Resolves a panel transition duration in milliseconds, collapsing to a crisp
 * 80ms fade duration when reduced motion is enabled.
 */
export function resolvePanelDurationMs(reducedMotion: boolean, normalMs = 200): number {
  if (reducedMotion) return 80;
  if (!Number.isFinite(normalMs) || normalMs <= 0) return 200;
  return Math.max(100, Math.min(320, Math.round(normalMs)));
}

