import React, { useEffect, useState } from 'react';
import { Award } from 'lucide-react';
import { useT } from '../../i18n';
import {
  getFirstName,
  loadCelebratedTargets,
  markTargetCelebrated,
} from '../../shared/notifications';

interface PerfectScoreBannerProps {
  studentId: string;
  studentName: string;
  targetKey: string;
  workTitle: string;
}

interface ConfettiPiece {
  id: number;
  leftPct: number;
  delayMs: number;
  durationMs: number;
  color: string;
  rotation: number;
  size: number;
}

const CONFETTI_COLORS = [
  'var(--semantic-success-solid)',
  'var(--brand-action)',
  'var(--semantic-warning)',
  'var(--semantic-info)',
];

const CONFETTI_PIECES: ConfettiPiece[] = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  leftPct: 6 + ((i * 17) % 88),
  delayMs: (i % 6) * 55,
  durationMs: 1150 + (i % 4) * 160,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  rotation: ((i * 47) % 360) - 180,
  size: i % 3 === 0 ? 7 : 5,
}));

/**
 * Congratulatory banner shown ONLY on the opened grade view when a student
 * earns 100% on a released assignment or released live-class result.
 * Plays a subtle one-time confetti burst respecting prefers-reduced-motion.
 */
export const PerfectScoreBanner: React.FC<PerfectScoreBannerProps> = ({
  studentId,
  studentName,
  targetKey,
  workTitle,
}) => {
  const t = useT();
  const [showBurst, setShowBurst] = useState(false);

  useEffect(() => {
    if (!studentId || !targetKey) return;
    const celebrated = loadCelebratedTargets(studentId);
    if (celebrated[targetKey]) return;

    markTargetCelebrated(studentId, targetKey);

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) return;

    setShowBurst(true);
    const timer = window.setTimeout(() => setShowBurst(false), 1800);
    return () => window.clearTimeout(timer);
  }, [studentId, targetKey]);

  const firstName = getFirstName(studentName, t('perfectScore.fallbackName'));

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative overflow-hidden rounded-2xl border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)] px-4 py-3.5 flex items-start gap-3"
    >
      {showBurst && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <style>{`
            @keyframes larasConfettiFall {
              0% { transform: translateY(-10px) rotate(0deg) scale(1); opacity: 0.95; }
              75% { opacity: 0.9; }
              100% { transform: translateY(84px) rotate(220deg) scale(0.8); opacity: 0; }
            }
          `}</style>
          {CONFETTI_PIECES.map((piece) => (
            <span
              key={piece.id}
              style={{
                position: 'absolute',
                top: 0,
                left: `${piece.leftPct}%`,
                width: `${piece.size}px`,
                height: `${piece.size * 1.4}px`,
                borderRadius: '2px',
                backgroundColor: piece.color,
                transform: `rotate(${piece.rotation}deg)`,
                animation: `larasConfettiFall ${piece.durationMs}ms ease-out ${piece.delayMs}ms forwards`,
              }}
            />
          ))}
        </div>
      )}

      <span
        className="relative z-10 w-9 h-9 rounded-xl bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] flex items-center justify-center shrink-0 shadow-xs"
        aria-hidden="true"
      >
        <Award className="w-4 h-4" />
      </span>

      <div className="relative z-10 min-w-0">
        <p className="text-sm font-bold text-[var(--text-ink)] leading-snug">
          {t('perfectScore.title', { name: firstName })}
        </p>
        <p className="text-xs text-[var(--text-ink-2)] mt-0.5 leading-relaxed">
          {t('perfectScore.subtitle', { title: workTitle })}
        </p>
      </div>
    </div>
  );
};
