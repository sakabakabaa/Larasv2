import { useCallback, useEffect, useState } from 'react';

/** Shared Tailwind token helpers for unified workspace chrome. */
export const WS_TOOLBAR_H = 'h-[var(--ws-toolbar-h)]';
export const WS_CONTROL_H = 'h-[var(--ws-control-h)]';
export const WS_CONTROL_SIZE = 'w-[var(--ws-control-h)] h-[var(--ws-control-h)]';
export const WS_CONTROL_RADIUS = 'rounded-[var(--ws-control-radius)]';
export const WS_INNER_RADIUS = 'rounded-[calc(var(--ws-control-radius)-2px)]';
export const WS_FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/45 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)]';

export type CollapseBreakpoint = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

export const COLLAPSE_LABEL_CLASSES: Record<CollapseBreakpoint, string> = {
  sm: 'hidden sm:inline',
  md: 'hidden md:inline',
  lg: 'hidden lg:inline',
  xl: 'hidden xl:inline',
  '2xl': 'hidden 2xl:inline',
};

/**
 * Tracks whether the viewport meets Tailwind's `lg` breakpoint (1024px).
 * Below `lg`, WorkspaceShell switches side panels to slide-over drawers / sheets.
 */
export function useWorkspaceDesktopLg(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

/**
 * Tracks whether the viewport is at least `minPx` wide (defaults to true on the server / without matchMedia).
 *
 * Width changes caused by printing (e.g. an A4 page is ~700 CSS px wide) are ignored: while the
 * print layout is active the previous value is kept, and the real value is re-read on `afterprint`.
 * This stops gated workspaces from unmounting (and taking an open print sheet with them).
 */
export function useWorkspaceMinWidth(minPx: number): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia(`(min-width: ${minPx}px)`).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(`(min-width: ${minPx}px)`);
    const printMql = window.matchMedia('print');
    let printing = printMql.matches;

    if (!printing) setMatches(mql.matches);

    const onChange = () => {
      if (printing || printMql.matches) return;
      setMatches(mql.matches);
    };
    const endPrinting = () => {
      // afterprint can fire while print media is still active (e.g. a PDF job); keep ignoring until it ends.
      if (printMql.matches) return;
      printing = false;
      setMatches(mql.matches);
    };
    const onBeforePrint = () => {
      printing = true;
    };
    const onPrintMediaChange = () => {
      if (printMql.matches) {
        printing = true;
      } else {
        endPrinting();
      }
    };

    mql.addEventListener('change', onChange);
    printMql.addEventListener('change', onPrintMediaChange);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', endPrinting);
    return () => {
      mql.removeEventListener('change', onChange);
      printMql.removeEventListener('change', onPrintMediaChange);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', endPrinting);
    };
  }, [minPx]);

  return matches;
}

function readStoredBoolean(storageKey: string | undefined, fallback: boolean): boolean {
  if (!storageKey || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage access errors (private browsing, quota, etc.)
  }
  return fallback;
}

function writeStoredBoolean(storageKey: string | undefined, value: boolean): void {
  if (!storageKey || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, value ? 'true' : 'false');
  } catch {
    // Ignore storage access errors
  }
}

export interface WorkspacePanelState {
  /** Active open state for the current viewport (desktop pane or mobile drawer). */
  isOpen: boolean;
  /** Persisted desktop open state (used on lg+ viewports). */
  desktopOpen: boolean;
  /** Transient drawer open state (used below lg). */
  mobileOpen: boolean;
  /** True when viewport is at or above lg (1024px). */
  isDesktop: boolean;
  open: () => void;
  close: () => void;
  toggle: () => void;
  setOpen: (next: boolean) => void;
}

/**
 * Manages collapsible panel state consistently across desktop (inline pane,
 * optionally persisted in localStorage) and mobile/tablet (<lg drawer/sheet,
 * starting closed so the main canvas is immediately visible).
 */
export function useWorkspacePanelState(options: {
  storageKey?: string;
  defaultOpen?: boolean;
}): WorkspacePanelState {
  const { storageKey, defaultOpen = true } = options;
  const isDesktop = useWorkspaceDesktopLg();
  const [desktopOpen, setDesktopOpen] = useState<boolean>(() =>
    readStoredBoolean(storageKey, defaultOpen)
  );
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  const setOpen = useCallback(
    (next: boolean) => {
      if (isDesktop) {
        setDesktopOpen(next);
        writeStoredBoolean(storageKey, next);
      } else {
        setMobileOpen(next);
      }
    },
    [isDesktop, storageKey]
  );

  const open = useCallback(() => setOpen(true), [setOpen]);
  const close = useCallback(() => setOpen(false), [setOpen]);

  const toggle = useCallback(() => {
    if (isDesktop) {
      setDesktopOpen((prev) => {
        const next = !prev;
        writeStoredBoolean(storageKey, next);
        return next;
      });
    } else {
      setMobileOpen((prev) => !prev);
    }
  }, [isDesktop, storageKey]);

  return {
    isOpen: isDesktop ? desktopOpen : mobileOpen,
    desktopOpen,
    mobileOpen,
    isDesktop,
    open,
    close,
    toggle,
    setOpen,
  };
}
