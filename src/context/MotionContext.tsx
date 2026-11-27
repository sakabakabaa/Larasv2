import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { MotionConfig } from 'motion/react';
import {
  MotionPreference,
  parseMotionPreference,
  resolveReducedMotion,
} from '../shared/motionHelpers';

export type { MotionPreference };

const STORAGE_KEY = 'laras_motion_pref';

interface MotionContextValue {
  preference: MotionPreference;
  reducedMotion: boolean;
  systemPrefersReduced: boolean;
  setPreference: (next: MotionPreference) => void;
}

const MotionContext = createContext<MotionContextValue | null>(null);

function readInitialPreference(): MotionPreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return parseMotionPreference(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    // ignore storage errors
  }
  return 'system';
}

function getSystemPrefersReduced(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function applyMotionToDocument(preference: MotionPreference, reducedMotion: boolean) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-motion-pref', preference);
  root.setAttribute('data-reduced-motion', reducedMotion ? 'true' : 'false');
}

export const MotionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preference, setPreferenceState] = useState<MotionPreference>(readInitialPreference);
  const [systemPrefersReduced, setSystemPrefersReduced] = useState<boolean>(
    getSystemPrefersReduced
  );

  const reducedMotion = resolveReducedMotion(preference, systemPrefersReduced);

  useEffect(() => {
    applyMotionToDocument(preference, reducedMotion);
  }, [preference, reducedMotion]);

  // Sync live with OS prefers-reduced-motion setting
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Cross-tab sync
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (
        e.key === STORAGE_KEY &&
        (e.newValue === 'system' || e.newValue === 'full' || e.newValue === 'reduced')
      ) {
        setPreferenceState(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setPreference = useCallback((next: MotionPreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const value = useMemo<MotionContextValue>(
    () => ({
      preference,
      reducedMotion,
      systemPrefersReduced,
      setPreference,
    }),
    [preference, reducedMotion, systemPrefersReduced, setPreference]
  );

  return (
    <MotionContext.Provider value={value}>
      <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
        {children}
      </MotionConfig>
    </MotionContext.Provider>
  );
};

export function useMotionPreference(): MotionContextValue {
  const ctx = useContext(MotionContext);
  if (!ctx) {
    const systemPrefersReduced = getSystemPrefersReduced();
    return {
      preference: 'system',
      reducedMotion: systemPrefersReduced,
      systemPrefersReduced,
      setPreference: () => {},
    };
  }
  return ctx;
}
