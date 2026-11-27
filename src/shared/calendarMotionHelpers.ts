export type CalendarViewMode = 'day' | 'week' | 'month' | 'agenda';

/** -1 = backward in time (previous), 0 = neutral/same period, 1 = forward in time (next) */
export type CalendarNavDirection = -1 | 0 | 1;

export interface CalendarSlideOffsets {
  enterX: number;
  exitX: number;
}

export interface CalendarViewZoomConfig {
  enterScale: number;
  exitScale: number;
  enterY: number;
  exitY: number;
}

const VIEW_DEPTH: Record<CalendarViewMode, number | null> = {
  month: 0,
  week: 1,
  day: 2,
  agenda: null,
};

/**
 * Compares two ISO date strings (YYYY-MM-DD) to determine directional navigation.
 * Forward in time returns 1, backward returns -1, identical or invalid returns 0.
 */
export function computeCalendarNavDirection(
  prevIso: string,
  nextIso: string
): CalendarNavDirection {
  if (!prevIso || !nextIso || prevIso === nextIso) return 0;
  return nextIso > prevIso ? 1 : -1;
}

/**
 * Computes compositor-friendly horizontal slide offsets (px) for period switches.
 * Forward navigation enters from the right (+distance) and exits left (-distance).
 * Collapses to 0 under reduced motion or neutral direction.
 */
export function getCalendarSlideOffsets(
  direction: CalendarNavDirection,
  reducedMotion: boolean,
  distance = 24
): CalendarSlideOffsets {
  if (reducedMotion || direction === 0) {
    return { enterX: 0, exitX: 0 };
  }
  const safeDist =
    Number.isFinite(distance) && distance > 0 ? Math.min(Math.round(distance), 48) : 24;
  return {
    enterX: direction * safeDist,
    exitX: -direction * Math.round(safeDist * 0.72),
  };
}

/**
 * Apple Calendar hierarchical zoom transitions across Day / Week / Month / Agenda.
 * - Drilling deeper (Month -> Week -> Day): gently zooms in (0.972 -> 1, exit 1.02)
 * - Zooming out (Day -> Week -> Month): gently zooms out (1.025 -> 1, exit 0.975)
 * - Entering/leaving Agenda: subtle vertical glide instead of scale zoom
 * - Reduced motion: strictly opacity-only (scale 1, y 0)
 */
export function getCalendarViewZoom(
  prevMode: CalendarViewMode,
  nextMode: CalendarViewMode,
  reducedMotion: boolean
): CalendarViewZoomConfig {
  if (reducedMotion || prevMode === nextMode) {
    return { enterScale: 1, exitScale: 1, enterY: 0, exitY: 0 };
  }

  const prevDepth = VIEW_DEPTH[prevMode];
  const nextDepth = VIEW_DEPTH[nextMode];

  if (prevDepth === null || nextDepth === null) {
    // Switching to/from Agenda uses a calm vertical list glide
    const toAgenda = nextMode === 'agenda';
    return {
      enterScale: 1,
      exitScale: 1,
      enterY: toAgenda ? 8 : -8,
      exitY: toAgenda ? -6 : 6,
    };
  }

  if (nextDepth > prevDepth) {
    // Drilling in (e.g., Month -> Week or Week -> Day)
    return {
      enterScale: 0.972,
      exitScale: 1.022,
      enterY: 0,
      exitY: 0,
    };
  }

  // Zooming out (e.g., Day -> Week or Week -> Month)
  return {
    enterScale: 1.024,
    exitScale: 0.976,
    enterY: 0,
    exitY: 0,
  };
}

/**
 * Produces a stable period key so selecting different days within the SAME visible
 * week or month does NOT needlessly re-slide the entire calendar canvas.
 */
export function getCalendarPeriodKey(
  viewMode: CalendarViewMode,
  anchorIso: string,
  weekStartIso?: string
): string {
  if (viewMode === 'month') {
    return `month-${anchorIso.slice(0, 7)}`;
  }
  if (viewMode === 'week') {
    return `week-${weekStartIso || anchorIso}`;
  }
  if (viewMode === 'agenda') {
    return `agenda-${anchorIso}`;
  }
  return `day-${anchorIso}`;
}
