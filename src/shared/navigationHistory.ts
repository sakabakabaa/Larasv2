import {
  internalReturnPath,
  resolvePathDeepLink,
  type ActiveRoute,
  type LegacyRoute,
  type NavUserRole,
  type RouteResolution,
} from './navigation.ts';

export interface HistoryEntry {
  route: ActiveRoute;
  key: string;
  /** False when browser history.pushState failed or was unavailable for this entry. */
  browserBacked?: boolean;
}

export interface LarasHistoryState {
  larasRoute: ActiveRoute;
  idx: number;
  key: string;
}

export interface HistoryStackState {
  entries: HistoryEntry[];
  index: number;
}

export type BackResolution =
  | { action: 'pop' }
  | { action: 'fallback'; route: LegacyRoute; replace: true };

export interface PopTargetResolution {
  nextState: HistoryStackState;
  targetEntry: HistoryEntry;
  targetIndex: number;
  useBrowserBack: boolean;
}

let keyCounter = 0;

export function createEntryKey(): string {
  keyCounter += 1;
  return `nav_${Date.now().toString(36)}_${keyCounter.toString(36)}`;
}

function appendQuery(basePath: string, params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, v);
    }
  }
  const qs = sp.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Pure inverse of resolvePathDeepLink in src/shared/navigation.ts.
 * Every ActiveRoute view produces a canonical leading-slash URL path (+ query)
 * that round-trips back to an equivalent route for the same role.
 */
export function routeToPath(route: ActiveRoute): string {
  switch (route.view) {
    case 'login':
      return appendQuery('/login', { reset: route.resetToken });

    case 'beranda':
      return '/beranda';

    case 'kelas':
      return '/kelas';

    case 'jadwal':
      return appendQuery('/jadwal', { courseId: route.courseId });

    case 'course': {
      const base = `/kelas/${encodeURIComponent(route.courseId)}/${encodeURIComponent(route.tab)}`;
      return appendQuery(base, {
        class: route.sectionId && route.sectionId !== 'all' ? route.sectionId : undefined,
        sub:
          route.tab === 'mahasiswa' && route.rosterSubTab && route.rosterSubTab !== 'roster'
            ? route.rosterSubTab
            : undefined,
      });
    }

    case 'tugas': {
      const base = route.courseId
        ? `/tugas/${encodeURIComponent(route.courseId)}`
        : '/tugas';
      return appendQuery(base, {
        tab: route.tab && route.tab !== 'semua' ? route.tab : undefined,
        assignmentId: route.assignmentId,
        submissionId: route.submissionId,
        action: route.action,
        returnTo: internalReturnPath(route.returnTo),
      });
    }

    case 'penilaian':
      return appendQuery('/penilaian', {
        course: route.courseId,
        class: route.sectionId,
        tab: route.tab && route.tab !== 'nilai' ? route.tab : undefined,
        expanded: route.expanded ? '1' : undefined,
      });

    case 'rps':
      return `/rps/${encodeURIComponent(route.courseId)}`;

    case 'lesson':
      return `/lesson/${encodeURIComponent(route.courseId)}/${encodeURIComponent(route.lessonId)}`;

    case 'assignment': {
      const base = `/assignment/${encodeURIComponent(route.courseId)}/${encodeURIComponent(route.assignmentId)}`;
      return appendQuery(base, { viaToken: route.viaToken ? '1' : undefined });
    }

    case 'berkas':
      return route.courseId
        ? `/berkas/${encodeURIComponent(route.courseId)}`
        : '/berkas';

    case 'latihan':
      return route.courseId
        ? `/latihan/${encodeURIComponent(route.courseId)}`
        : '/latihan';

    case 'live_class':
      return appendQuery(
        `/live-class/${encodeURIComponent(route.courseId)}/${encodeURIComponent(route.sessionId)}`,
        { tab: route.tab, studentId: route.studentId, returnTo: internalReturnPath(route.returnTo) }
      );

    case 'live_grading':
      return appendQuery(
        `/kelas-live/${encodeURIComponent(route.courseId)}/${encodeURIComponent(route.sessionId)}/penilaian`,
        { studentId: route.studentId, returnTo: internalReturnPath(route.returnTo) }
      );

    case 'builder': {
      const base = `/builder/${encodeURIComponent(route.courseId)}`;
      return appendQuery(base, {
        sessionId: route.sessionId,
        targetType: route.targetType,
        targetId: route.targetId,
      });
    }

    case 'asisten':
      return route.courseId
        ? `/asisten/${encodeURIComponent(route.courseId)}`
        : '/asisten';

    case 'wawasan':
      return appendQuery('/wawasan', {
        tab: route.tab && route.tab !== 'analitik' ? route.tab : undefined,
      });

    case 'dukungan':
      return route.ticketRef
        ? `/admin/dukungan/${encodeURIComponent(route.ticketRef)}`
        : '/admin/dukungan';

    case 'pengguna':
      return appendQuery('/admin/pengguna', {
        tab: route.tab && route.tab !== 'directory' ? route.tab : undefined,
      });

    case 'admin_user':
      return `/admin/pengguna/${encodeURIComponent(route.userId)}`;

    case 'academic_calendar':
      return appendQuery('/admin/academic-calendar', {
        tab: route.tab && route.tab !== 'terms' ? route.tab : undefined,
      });

    case 'ai_providers':
      return '/admin/ai-providers';

    case 'admin_courses':
      return '/admin/courses';

    case 'galat': {
      const base = route.errorId
        ? `/admin/galat/${encodeURIComponent(route.errorId)}`
        : '/admin/galat';
      return appendQuery(base, { preset: route.preset });
    }

    case 'pemberitahuan':
      return '/pemberitahuan';

    case 'settings':
      return route.section
        ? `/settings/${encodeURIComponent(route.section)}`
        : '/settings';

    case 'help':
      return '/help';

    case 'audit':
      return '/admin/audit';
  }
}

export function parseRoutePath(pathOrUrl: string, role: NavUserRole): RouteResolution | null {
  const hashIdx = pathOrUrl.indexOf('#');
  const hash = hashIdx >= 0 ? pathOrUrl.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? pathOrUrl.slice(0, hashIdx) : pathOrUrl;
  const queryIdx = withoutHash.indexOf('?');
  const pathname = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const search = queryIdx >= 0 ? withoutHash.slice(queryIdx) : '';
  return resolvePathDeepLink(pathname, search, role, hash);
}

export function resolvePenilaianReturnRoute(returnTo: string | undefined, role: NavUserRole) {
  const path = internalReturnPath(returnTo);
  const route = path ? parseRoutePath(path, role)?.route : undefined;
  if (route?.view === 'penilaian' || (route?.view === 'course' && route.tab === 'nilai')) {
    return route;
  }
  return null;
}

export function isSameRoute(a: ActiveRoute, b: ActiveRoute): boolean {
  if (a.view !== b.view) return false;
  switch (a.view) {
    case 'login':
      return (a.resetToken ?? undefined) === ((b as typeof a).resetToken ?? undefined);
    case 'beranda':
    case 'kelas':
    case 'pemberitahuan':
    case 'ai_providers':
    case 'admin_courses':
    case 'help':
    case 'audit':
      return true;
    case 'pengguna':
      return (a.tab ?? 'directory') === ((b as typeof a).tab ?? 'directory');
    case 'academic_calendar':
      return (a.tab ?? 'terms') === ((b as typeof a).tab ?? 'terms');
    case 'jadwal':
      return (a.courseId ?? undefined) === ((b as typeof a).courseId ?? undefined);
    case 'course': {
      const other = b as typeof a;
      return (
        a.courseId === other.courseId &&
        a.tab === other.tab &&
        (a.sectionId ?? undefined) === (other.sectionId ?? undefined) &&
        Boolean(a.qaFocus) === Boolean(other.qaFocus) &&
        (a.tab !== 'mahasiswa' ||
          (a.rosterSubTab ?? 'roster') === (other.rosterSubTab ?? 'roster'))
      );
    }
    case 'tugas': {
      const other = b as typeof a;
      return (
        (a.tab ?? 'semua') === (other.tab ?? 'semua') &&
        (a.courseId ?? undefined) === (other.courseId ?? undefined) &&
        (a.assignmentId ?? undefined) === (other.assignmentId ?? undefined) &&
        (a.submissionId ?? undefined) === (other.submissionId ?? undefined) &&
        (a.action ?? undefined) === (other.action ?? undefined) &&
        (a.returnTo ?? undefined) === (other.returnTo ?? undefined)
      );
    }
    case 'penilaian': {
      const other = b as typeof a;
      return (
        (a.courseId ?? undefined) === (other.courseId ?? undefined) &&
        (a.sectionId ?? undefined) === (other.sectionId ?? undefined) &&
        (a.tab ?? 'nilai') === (other.tab ?? 'nilai') &&
        Boolean(a.expanded) === Boolean(other.expanded)
      );
    }
    case 'rps': {
      const other = b as typeof a;
      return a.courseId === other.courseId;
    }
    case 'lesson': {
      const other = b as typeof a;
      return a.courseId === other.courseId && a.lessonId === other.lessonId;
    }
    case 'assignment': {
      const other = b as typeof a;
      return (
        a.courseId === other.courseId &&
        a.assignmentId === other.assignmentId &&
        Boolean(a.viaToken) === Boolean(other.viaToken)
      );
    }
    case 'berkas':
    case 'latihan':
      return (a.courseId ?? undefined) === ((b as typeof a).courseId ?? undefined);
    case 'live_class': {
      const other = b as typeof a;
      return (
        a.courseId === other.courseId && a.sessionId === other.sessionId &&
        a.tab === other.tab && a.studentId === other.studentId && a.returnTo === other.returnTo
      );
    }
    case 'live_grading': {
      const other = b as typeof a;
      return (
        a.courseId === other.courseId &&
        a.sessionId === other.sessionId &&
        (a.studentId ?? undefined) === (other.studentId ?? undefined) &&
        (a.returnTo ?? undefined) === (other.returnTo ?? undefined)
      );
    }
    case 'builder': {
      const other = b as typeof a;
      return (
        a.courseId === other.courseId &&
        (a.sessionId ?? undefined) === (other.sessionId ?? undefined) &&
        (a.targetType ?? undefined) === (other.targetType ?? undefined) &&
        (a.targetId ?? undefined) === (other.targetId ?? undefined)
      );
    }
    case 'asisten':
      return (a.courseId ?? undefined) === ((b as typeof a).courseId ?? undefined);
    case 'wawasan':
      return (a.tab ?? 'analitik') === ((b as typeof a).tab ?? 'analitik');
    case 'dukungan':
      return (a.ticketRef ?? undefined) === ((b as typeof a).ticketRef ?? undefined);
    case 'admin_user':
      return a.userId === (b as typeof a).userId;
    case 'galat': {
      const other = b as typeof a;
      return (
        (a.errorId ?? undefined) === (other.errorId ?? undefined) &&
        (a.preset ?? undefined) === (other.preset ?? undefined)
      );
    }
    case 'settings':
      return (a.section ?? 'profile') === ((b as typeof a).section ?? 'profile');
  }
}

/**
 * Returns true when navigating from `prev` to `next` should replace the current
 * history entry instead of pushing a new one:
 * - Same route identity
 * - Tab or sub-tab switches within the SAME course/workspace (so one Back leaves the view)
 */
export function shouldReplace(
  prev: ActiveRoute | null | undefined,
  next: ActiveRoute
): boolean {
  if (!prev) return true;
  if (isSameRoute(prev, next)) return true;
  if (
    prev.view === 'course' &&
    next.view === 'course' &&
    prev.courseId === next.courseId
  ) {
    return true;
  }
  if (prev.view === 'penilaian' && next.view === 'penilaian') {
    return true;
  }
  if (prev.view === 'wawasan' && next.view === 'wawasan') {
    return true;
  }
  if (prev.view === 'pengguna' && next.view === 'pengguna') {
    return true;
  }
  if (prev.view === 'academic_calendar' && next.view === 'academic_calendar') {
    return true;
  }
  if (
    prev.view === 'live_grading' &&
    next.view === 'live_grading' &&
    prev.courseId === next.courseId &&
    prev.sessionId === next.sessionId
  ) {
    return true;
  }
  return false;
}

export function resolveBack(stackDepth: number, fallback: LegacyRoute): BackResolution {
  if (Number.isFinite(stackDepth) && stackDepth > 0) {
    return { action: 'pop' };
  }
  return { action: 'fallback', route: fallback, replace: true };
}

export function isLarasHistoryState(raw: unknown): raw is LarasHistoryState {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  const larasRoute = candidate.larasRoute;
  if (!larasRoute || typeof larasRoute !== 'object') return false;
  if (typeof (larasRoute as Record<string, unknown>).view !== 'string') return false;
  if (typeof candidate.idx !== 'number' || !Number.isFinite(candidate.idx) || candidate.idx < 0) {
    return false;
  }
  if (typeof candidate.key !== 'string' || candidate.key.length === 0) return false;
  return true;
}

export function createHistoryState(
  initialRoute: ActiveRoute,
  key: string = createEntryKey()
): HistoryStackState {
  return {
    entries: [{ route: initialRoute, key }],
    index: 0,
  };
}

export function resetHistory(
  route: ActiveRoute,
  key: string = createEntryKey()
): HistoryStackState {
  return createHistoryState(route, key);
}

export function pushOrReplaceHistory(
  state: HistoryStackState,
  nextRoute: ActiveRoute,
  opts?: { replace?: boolean; key?: string; browserBacked?: boolean }
): {
  state: HistoryStackState;
  mode: 'push' | 'replace';
  entry: HistoryEntry;
  idx: number;
} {
  const current = state.entries[state.index];
  const replace =
    Boolean(opts?.replace) || (current ? shouldReplace(current.route, nextRoute) : true);

  if (replace) {
    const key = opts?.key ?? current?.key ?? createEntryKey();
    const browserBacked = opts?.browserBacked ?? current?.browserBacked ?? true;
    const entry: HistoryEntry = { route: nextRoute, key, browserBacked };
    const entries = state.entries.slice(0, state.index + 1);
    if (entries.length === 0) {
      entries.push(entry);
    } else {
      entries[state.index] = entry;
    }
    const idx = entries.length - 1;
    return { state: { entries, index: idx }, mode: 'replace', entry, idx };
  }

  const key = opts?.key ?? createEntryKey();
  const entry: HistoryEntry = {
    route: nextRoute,
    key,
    browserBacked: opts?.browserBacked ?? true,
  };
  const entries = [...state.entries.slice(0, state.index + 1), entry];
  const idx = entries.length - 1;
  return { state: { entries, index: idx }, mode: 'push', entry, idx };
}

export function markHistoryEntryBrowserBacked(
  state: HistoryStackState,
  idx: number,
  browserBacked: boolean
): HistoryStackState {
  if (idx < 0 || idx >= state.entries.length) return state;
  const target = state.entries[idx];
  if ((target.browserBacked ?? true) === browserBacked) return state;
  const entries = state.entries.slice();
  entries[idx] = { ...target, browserBacked };
  return { entries, index: state.index };
}

export function popHistory(state: HistoryStackState): HistoryStackState {
  if (state.index <= 0) return state;
  return {
    entries: state.entries,
    index: state.index - 1,
  };
}

/**
 * Resolves an authoritative in-app Back pop against the history stack.
 * Returns null when the stack is at index 0 (caller should use logical parent fallback).
 */
export function resolvePopTarget(state: HistoryStackState): PopTargetResolution | null {
  if (state.index <= 0) return null;
  const currentEntry = state.entries[state.index];
  const nextState = popHistory(state);
  const targetIndex = nextState.index;
  const targetEntry = nextState.entries[targetIndex];
  if (!targetEntry) return null;
  const useBrowserBack =
    currentEntry?.browserBacked !== false && targetEntry.browserBacked !== false;
  return {
    nextState,
    targetEntry,
    targetIndex,
    useBrowserBack,
  };
}

export function syncHistoryToPop(
  state: HistoryStackState,
  targetIdx: number,
  targetRoute: ActiveRoute,
  targetKey?: string
): HistoryStackState {
  const safeIdx = Number.isFinite(targetIdx) ? Math.max(0, Math.floor(targetIdx)) : 0;
  const entries = state.entries.slice();
  const key = targetKey ?? entries[safeIdx]?.key ?? createEntryKey();
  const prevBrowserBacked = entries[safeIdx]?.browserBacked ?? true;
  if (safeIdx < entries.length) {
    entries[safeIdx] = { route: targetRoute, key, browserBacked: prevBrowserBacked };
    return { entries, index: safeIdx };
  }
  return { entries: [{ route: targetRoute, key, browserBacked: true }], index: 0 };
}

export function getCurrentEntry(state: HistoryStackState): HistoryEntry | undefined {
  return state.entries[state.index];
}

export function getPreviousRoute(state: HistoryStackState): ActiveRoute | undefined {
  if (state.index <= 0) return undefined;
  return state.entries[state.index - 1]?.route;
}

export function canGoBackInHistory(state: HistoryStackState): boolean {
  return state.index > 0;
}

const SCROLL_STORAGE_KEY = 'larasv2:nav-scroll-positions';
const MAX_SCROLL_ENTRIES = 60;

export interface ScrollPositionStore {
  save: (key: string, y: number) => void;
  read: (key: string) => number | undefined;
  clear: () => void;
}

export function createScrollPositionStore(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): ScrollPositionStore {
  const memory = new Map<string, number>();

  const loadFromStorage = () => {
    if (!storage) return;
    try {
      const raw = storage.getItem(SCROLL_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
            memory.set(k, v);
          }
        }
      }
    } catch {
      // ignore storage read errors
    }
  };

  const persistToStorage = () => {
    if (!storage) return;
    try {
      const entries = Array.from(memory.entries()).slice(-MAX_SCROLL_ENTRIES);
      const obj: Record<string, number> = {};
      for (const [k, v] of entries) {
        obj[k] = v;
      }
      storage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // ignore storage write errors
    }
  };

  loadFromStorage();

  return {
    save(key: string, y: number) {
      if (!key || !Number.isFinite(y)) return;
      const clamped = Math.max(0, Math.round(y));
      if (memory.has(key)) memory.delete(key);
      memory.set(key, clamped);
      if (memory.size > MAX_SCROLL_ENTRIES) {
        const oldestKey = memory.keys().next().value;
        if (oldestKey !== undefined) memory.delete(oldestKey);
      }
      persistToStorage();
    },
    read(key: string): number | undefined {
      if (!key) return undefined;
      if (memory.has(key)) return memory.get(key);
      loadFromStorage();
      return memory.get(key);
    },
    clear() {
      memory.clear();
      persistToStorage();
    },
  };
}
