import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useMotionPreference } from './MotionContext';
import { runWithViewTransition, type ViewTransitionOrigin } from '../shared/viewTransition';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface ThemeTransitionOptions {
  origin?: ViewTransitionOrigin | null;
  animate?: boolean;
}

const STORAGE_KEY = 'laras_theme';
const REVEAL_DURATION_MS = 500;
const FADE_DURATION_MS = 250;

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (next: ThemeMode, options?: ThemeTransitionOptions) => void;
  toggleTheme: (options?: ThemeTransitionOptions) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveIsDark(mode: ThemeMode, systemDark = getSystemPrefersDark()): boolean {
  if (mode === 'system') return systemDark;
  return mode === 'dark';
}

function applyThemeToDocument(mode: ThemeMode, isDark: boolean) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const targetDataTheme = isDark ? 'dark' : mode === 'system' ? 'light' : mode;
  const targetColorScheme = isDark ? 'dark' : 'light';
  const targetThemeColor = isDark ? '#0f1216' : '#f5f6f8';

  // Idempotent DOM updates so the effect never triggers a visible second flip after a view transition.
  if (isDark && !root.classList.contains('dark')) {
    root.classList.add('dark');
  } else if (!isDark && root.classList.contains('dark')) {
    root.classList.remove('dark');
  }
  if (root.getAttribute('data-theme') !== targetDataTheme) {
    root.setAttribute('data-theme', targetDataTheme);
  }
  if (root.style.colorScheme !== targetColorScheme) {
    root.style.colorScheme = targetColorScheme;
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && meta.getAttribute('content') !== targetThemeColor) {
    meta.setAttribute('content', targetThemeColor);
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { reducedMotion } = useMotionPreference();
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);

  const themeRef = useRef<ThemeMode>(theme);
  const systemDarkRef = useRef<boolean>(systemDark);
  const reducedMotionRef = useRef<boolean>(reducedMotion);

  themeRef.current = theme;
  systemDarkRef.current = systemDark;
  reducedMotionRef.current = reducedMotion;

  const isDark = theme === 'system' ? systemDark : theme === 'dark';

  // Source of truth for initial paint and non-animated syncs (idempotent after animated path).
  useEffect(() => {
    applyThemeToDocument(theme, isDark);
  }, [theme, isDark]);

  // Listen to OS color scheme changes when theme is set to system (soft 250ms crossfade).
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      const nextSystemDark = e.matches;
      if (themeRef.current === 'system') {
        void runWithViewTransition(
          () => {
            flushSync(() => setSystemDark(nextSystemDark));
            applyThemeToDocument('system', nextSystemDark);
          },
          {
            kind: 'fade',
            durationMs: FADE_DURATION_MS,
            reducedMotion: reducedMotionRef.current,
          }
        );
      } else {
        setSystemDark(nextSystemDark);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Cross-tab theme sync (soft 250ms crossfade when visible; hidden tabs skip automatically).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark' || e.newValue === 'system')) {
        const nextMode = e.newValue;
        const nextIsDark = resolveIsDark(nextMode, systemDarkRef.current);
        void runWithViewTransition(
          () => {
            flushSync(() => setThemeState(nextMode));
            applyThemeToDocument(nextMode, nextIsDark);
          },
          {
            kind: 'fade',
            durationMs: FADE_DURATION_MS,
            reducedMotion: reducedMotionRef.current,
          }
        );
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setTheme = useCallback((next: ThemeMode, options?: ThemeTransitionOptions) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }

    const nextIsDark = resolveIsDark(next, systemDarkRef.current);
    const currentIsDark = resolveIsDark(themeRef.current, systemDarkRef.current);
    const shouldSkipAnimation = options?.animate === false || (next === themeRef.current && nextIsDark === currentIsDark);

    if (shouldSkipAnimation) {
      setThemeState(next);
      applyThemeToDocument(next, nextIsDark);
      return;
    }

    const hasOrigin = Boolean(options?.origin);
    void runWithViewTransition(
      () => {
        flushSync(() => setThemeState(next));
        applyThemeToDocument(next, nextIsDark);
      },
      {
        origin: options?.origin ?? null,
        kind: hasOrigin ? 'reveal' : 'fade',
        durationMs: hasOrigin ? REVEAL_DURATION_MS : FADE_DURATION_MS,
        reducedMotion: reducedMotionRef.current,
      }
    );
  }, []);

  const toggleTheme = useCallback(
    (options?: ThemeTransitionOptions) => {
      const next: ThemeMode = resolveIsDark(themeRef.current, systemDarkRef.current) ? 'light' : 'dark';
      setTheme(next, options);
    },
    [setTheme]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark,
      setTheme,
      toggleTheme,
    }),
    [theme, isDark, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
