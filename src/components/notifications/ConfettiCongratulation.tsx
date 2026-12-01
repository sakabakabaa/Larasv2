import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, Sparkles } from 'lucide-react';
import { useT } from '../../i18n';
import {
  getFirstName,
  loadCelebratedTargets,
  markTargetCelebrated,
} from '../../shared/notifications';
import {
  CONFETTI_BURST_DURATION_MS,
  createConfettiBurstParticles,
  DEFAULT_CONFETTI_COLORS,
  hasActiveConfettiParticles,
  shouldAutoTriggerCelebration,
  stepConfettiParticle,
  type ConfettiParticle,
} from '../../shared/confetti';

export interface ConfettiCongratulationProps {
  studentId: string;
  studentName: string;
  targetKey: string;
  workTitle: string;
}

function readReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resolveThemeConfettiColors(): string[] {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return [...DEFAULT_CONFETTI_COLORS];
  }
  const styles = window.getComputedStyle(document.documentElement);
  const tokens = [
    '--semantic-success-solid',
    '--brand-action',
    '--semantic-warning',
    '--semantic-info',
    '--semantic-success',
  ];
  const resolved = tokens
    .map((token) => styles.getPropertyValue(token).trim())
    .filter(Boolean);
  return resolved.length >= 3 ? [...resolved, '#f59e0b'] : [...DEFAULT_CONFETTI_COLORS];
}

/**
 * Unified perfect-score congratulation banner + full-viewport celebratory
 * confetti burst. Triggered ONLY after the student opens a released 100%
 * assignment grade or released live-class result. Auto-fires once per graded
 * item (persisted per student) with a subtle replay button and full
 * prefers-reduced-motion support.
 */
export const ConfettiCongratulation: React.FC<ConfettiCongratulationProps> = ({
  studentId,
  studentName,
  targetKey,
  workTitle,
}) => {
  const t = useT();
  const [burstEpoch, setBurstEpoch] = useState(0);
  const [isBursting, setIsBursting] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    readReducedMotionPreference
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Track live changes to OS reduced-motion preference
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Auto-trigger full-viewport burst once per (studentId, targetKey)
  useEffect(() => {
    if (!studentId || !targetKey) return;
    const celebrated = loadCelebratedTargets(studentId);
    const shouldFire = shouldAutoTriggerCelebration({
      studentId,
      targetKey,
      celebratedTargets: celebrated,
      prefersReducedMotion,
    });
    if (!celebrated[targetKey]) {
      markTargetCelebrated(studentId, targetKey);
    }
    if (shouldFire) {
      setIsBursting(true);
      setBurstEpoch((prev) => prev + 1);
    }
  }, [studentId, targetKey, prefersReducedMotion]);

  const handleReplay = useCallback(() => {
    if (prefersReducedMotion) return;
    setIsBursting(true);
    setBurstEpoch((prev) => prev + 1);
  }, [prefersReducedMotion]);

  // Full-viewport non-blocking canvas burst animation loop
  useEffect(() => {
    if (!isBursting || burstEpoch === 0 || prefersReducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setIsBursting(false);
      return;
    }

    let width = window.innerWidth;
    let height = window.innerHeight;
    const applyCanvasSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    applyCanvasSize();
    window.addEventListener('resize', applyCanvasSize);

    let particles: ConfettiParticle[] = createConfettiBurstParticles(width, height, {
      colors: resolveThemeConfettiColors(),
    });

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const frame = (now: number) => {
      const dtMs = now - lastTime;
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      particles = particles.map((p) => stepConfettiParticle(p, dtMs));

      for (const p of particles) {
        if (p.opacity <= 0.01) continue;
        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        const tiltScale = Math.max(0.25, Math.abs(Math.cos(p.tilt)));
        ctx.scale(1, tiltScale);
        ctx.fillStyle = p.color;

        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.width * 0.5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.width * 0.5, -p.height * 0.5, p.width, p.height);
        }
        ctx.restore();
      }

      const elapsed = now - startTime;
      if (elapsed < CONFETTI_BURST_DURATION_MS + 300 && hasActiveConfettiParticles(particles, height)) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        setIsBursting(false);
      }
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', applyCanvasSize);
    };
  }, [isBursting, burstEpoch, prefersReducedMotion]);

  const firstName = getFirstName(studentName, t('perfectScore.fallbackName'));

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        className="relative overflow-hidden rounded-2xl border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)] px-4 py-3.5 flex items-center justify-between gap-3"
      >
        <div className="flex items-start gap-3 min-w-0">
          <span
            className="w-9 h-9 rounded-xl bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] flex items-center justify-center shrink-0 shadow-xs"
            aria-hidden="true"
          >
            <Award className="w-4 h-4" />
          </span>

          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--text-ink)] leading-snug">
              {t('perfectScore.title', { name: firstName })}
            </p>
            <p className="text-xs text-[var(--text-ink-2)] mt-0.5 leading-relaxed">
              {t('perfectScore.subtitle', { title: workTitle })}
            </p>
          </div>
        </div>

        {!prefersReducedMotion && (
          <button
            type="button"
            onClick={handleReplay}
            aria-label={t('perfectScore.replayBurst')}
            title={t('perfectScore.replayBurst')}
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl border border-[var(--semantic-success)]/30 bg-[var(--bg-surface)]/80 hover:bg-[var(--bg-surface)] text-[var(--semantic-success)] inline-flex items-center justify-center gap-1.5 text-xs font-semibold shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--semantic-success)]"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{t('perfectScore.replayShort')}</span>
          </button>
        )}
      </div>

      {isBursting &&
        !prefersReducedMotion &&
        typeof document !== 'undefined' &&
        createPortal(
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="fixed inset-0 z-50 pointer-events-none"
          />,
          document.body
        )}
    </>
  );
};
