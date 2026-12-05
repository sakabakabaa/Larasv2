import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Eye, LogOut, ShieldAlert } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { useT } from '../i18n';
import {
  formatImpersonationCountdown,
  formatRoleLabelIndonesian,
  getImpersonationBarHeightPx,
} from '../shared/impersonation';
import { CALM_EASE } from './motion';

export const ImpersonationBar: React.FC = () => {
  const {
    authUser,
    impersonation,
    serverTimeOffsetMs,
    stopImpersonation,
    upgradeImpersonation,
    refreshSession,
  } = useLMS();
  const { reducedMotion } = useMotionPreference();
  const t = useT();

  const barRef = useRef<HTMLDivElement | null>(null);
  const [stopping, setStopping] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now() + serverTimeOffsetMs);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const expiryHandledRef = useRef<string | null>(null);
  const lastAnnouncedKeyRef = useRef<string>('');

  const isActive = Boolean(impersonation?.active && authUser);

  // Keep --impersonation-bar-h synced with actual bar height
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!isActive) {
      root.style.setProperty('--impersonation-bar-h', '0px');
      return;
    }

    const updateHeight = () => {
      const measured = barRef.current?.getBoundingClientRect().height;
      const fallback = getImpersonationBarHeightPx(true, window.innerWidth);
      const px = Math.max(1, Math.round(measured && measured > 0 ? measured : fallback));
      root.style.setProperty('--impersonation-bar-h', `${px}px`);
    };

    updateHeight();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && barRef.current) {
      ro = new ResizeObserver(() => updateHeight());
      ro.observe(barRef.current);
    }
    window.addEventListener('resize', updateHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateHeight);
      root.style.setProperty('--impersonation-bar-h', '0px');
    };
  }, [isActive, impersonation?.mode, authUser?.name]);

  // Update countdown every second while active
  useEffect(() => {
    if (!isActive) return;
    setNowMs(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isActive, serverTimeOffsetMs, impersonation?.expiresAt]);

  const countdown = formatImpersonationCountdown(impersonation?.expiresAt, nowMs);

  // Announce start/mode change and 60s / 10s milestones politely without spamming every second
  useEffect(() => {
    if (!isActive || !impersonation || !authUser) {
      setLiveAnnouncement('');
      lastAnnouncedKeyRef.current = '';
      return;
    }
    const modeLabel =
      impersonation.mode === 'full' ? t('impersonation.mode.full') : t('impersonation.mode.view');
    const startKey = `start:${authUser.id}:${impersonation.mode}:${impersonation.expiresAt}`;
    if (!lastAnnouncedKeyRef.current.startsWith(startKey)) {
      lastAnnouncedKeyRef.current = startKey;
      setLiveAnnouncement(
        t('impersonation.announce.start', {
          name: authUser.name,
          role: formatRoleLabelIndonesian(authUser.role),
          mode: modeLabel,
        })
      );
    }
  }, [isActive, impersonation, authUser, t]);

  useEffect(() => {
    if (!isActive || !impersonation) return;
    if (countdown.milestone === '60s' || countdown.milestone === '10s') {
      const key = `${impersonation.expiresAt}:${countdown.milestone}`;
      if (lastAnnouncedKeyRef.current !== key) {
        lastAnnouncedKeyRef.current = key;
        setLiveAnnouncement(
          countdown.milestone === '60s'
            ? t('impersonation.announce.oneMinute')
            : t('impersonation.announce.tenSeconds')
        );
      }
    }
  }, [isActive, impersonation, countdown.milestone, t]);

  // Auto-exit when countdown hits 00:00
  useEffect(() => {
    if (!isActive || !impersonation || !countdown.expired) return;
    const expiryKey = `${impersonation.expiresAt}:${impersonation.mode}`;
    if (expiryHandledRef.current === expiryKey) return;
    expiryHandledRef.current = expiryKey;

    const timer = window.setTimeout(() => {
      void refreshSession();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isActive, impersonation, countdown.expired, refreshSession]);

  const isFull = impersonation?.mode === 'full';
  const roleLabel = authUser ? formatRoleLabelIndonesian(authUser.role) : '';

  const handleStop = async () => {
    if (stopping) return;
    setStopping(true);
    try {
      await stopImpersonation();
    } catch {
      await refreshSession();
    } finally {
      setStopping(false);
    }
  };

  return (
    <AnimatePresence>
      {isActive && impersonation && authUser && (
        <motion.div
          key="impersonation-bar"
          ref={barRef}
          role="region"
          aria-label={t('impersonation.bar.aria')}
          data-testid="impersonation-bar"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: '-100%' }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: '-100%' }}
          transition={
            reducedMotion
              ? { duration: 0.08 }
              : { duration: 0.2, ease: CALM_EASE }
          }
          className={`fixed top-0 left-0 right-0 z-[80] px-3 sm:px-5 py-2 border-b shadow-sm ${
            isFull
              ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] border-[var(--semantic-danger-solid-hover)]'
              : 'bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] border-[var(--semantic-warning-solid-hover)]'
          }`}
        >
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </span>

      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-semibold leading-snug">
            {isFull ? (
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {t('impersonation.bar.prefix')}{' '}
              <strong className="font-bold">{authUser.name}</strong> ({roleLabel})
            </span>
          </span>

          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold tracking-tight border ${
              isFull
                ? 'bg-black/20 border-white/30 text-white'
                : 'bg-black/18 border-white/30 text-white'
            }`}
          >
            {isFull ? t('impersonation.mode.full') : t('impersonation.mode.view')}
          </span>

          <span
            className="inline-flex items-center font-mono-tabular font-semibold text-[11px] px-2 py-0.5 rounded-md bg-black/20 text-white"
            aria-label={countdown.text}
          >
            {countdown.text}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isFull && (
            <button
              type="button"
              disabled={upgrading || stopping}
              onClick={async () => {
                if (upgrading) return;
                setUpgrading(true);
                try {
                  await upgradeImpersonation({ ttlMinutes: 30 });
                } finally {
                  setUpgrading(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/18 hover:bg-white/28 text-white border border-white/30 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-1 focus-visible:ring-offset-black/40"
            >
              <span>{upgrading ? t('common.processing') : t('impersonation.bar.upgrade')}</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            disabled={stopping}
            onClick={() => void handleStop()}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold bg-white text-neutral-900 hover:bg-white/90 disabled:opacity-60 transition-colors shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/40"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{stopping ? t('impersonation.bar.exiting') : t('impersonation.bar.exit')}</span>
          </button>
        </div>
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
