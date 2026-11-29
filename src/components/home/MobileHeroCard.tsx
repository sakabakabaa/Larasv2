import React from 'react';
import { AlertTriangle, ArrowRight, Radio } from 'lucide-react';
import { AnimatedProgressBar } from '../motion';

export interface MobileHeroCardProps {
  /** Small label above the content, e.g. "Up next". */
  eyebrow: string;
  /** "HH:MM:SS" countdown digits; null or a placeholder with dashes hides the digits. */
  timeText: string | null;
  title: string;
  meta?: string | null;
  subtitle?: string | null;
  /** Subtitle is an overdue warning: shown with a warning icon, still white on the gradient. */
  subtitleOverdue?: boolean;
  /** Extra line under the subtitle (for example the check-in count). */
  extra?: string | null;
  progressPct: number | null;
  ctaLabel: string;
  onCta: () => void;
}

/**
 * Phone version of the desktop brand hero: same gradient, clock watermark, big
 * tabular time with dimmed seconds, translucent CTA pill and bottom progress bar.
 * It is the only primary button on the mobile Home.
 */
export const MobileHeroCard: React.FC<MobileHeroCardProps> = ({
  eyebrow,
  timeText,
  title,
  meta,
  subtitle,
  subtitleOverdue = false,
  extra,
  progressPct,
  ctaLabel,
  onCta,
}) => {
  const hasDigits = !!timeText && !timeText.includes('-');
  const digits = hasDigits ? timeText.split(':') : null;
  const hhmm = digits ? digits.slice(0, 2).join(':') : '';
  const ss = digits ? digits[2] ?? '00' : '';

  return (
    <section className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-[var(--brand-900)] via-[var(--brand-700)] to-[var(--brand-action)] text-white p-5 shadow-[0_16px_38px_rgba(127,29,22,0.28)]">
      {/* Subtle oversized translucent clock watermark, as on desktop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        className="pointer-events-none absolute -right-3 top-3 w-28 h-28 text-white/[0.14]"
        fill="none"
      >
        <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="9" />
        <path
          d="M60 32V60L78 72"
          stroke="currentColor"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div className="relative z-10 space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-white/70">
            {eyebrow}
          </p>
          {hasDigits && (
            <div className="mt-1.5 font-mono-tabular text-[32px] font-bold tracking-tight leading-none">
              <span>{hhmm}</span>
              <span className="text-white/55">:{ss}</span>
            </div>
          )}
          <h2
            className={`${hasDigits ? 'mt-2.5 text-base' : 'mt-1.5 text-xl'} font-bold tracking-tight pr-16 leading-snug`}
          >
            {title}
          </h2>
          {meta && <p className="mt-0.5 text-xs font-medium text-white/75 pr-16">{meta}</p>}
          {subtitle && (
            <p
              className={`mt-1.5 text-[12.5px] leading-snug ${
                subtitleOverdue ? 'font-semibold text-white flex items-start gap-1.5' : 'font-medium text-white/85'
              }`}
            >
              {subtitleOverdue && <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />}
              <span>{subtitle}</span>
            </p>
          )}
          {extra && (
            <p className="mt-1 font-mono-tabular text-xs font-semibold text-white/90">{extra}</p>
          )}
        </div>

        <button
          type="button"
          onClick={onCta}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-black/25 hover:bg-black/35 backdrop-blur-xs text-sm font-semibold text-white transition-colors"
        >
          <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{ctaLabel}</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </button>

        {progressPct !== null && (
          <AnimatedProgressBar
            percent={Math.min(100, Math.max(0, progressPct))}
            glow
            className="h-2 rounded-full bg-black/25 overflow-hidden"
            barClassName="bg-[var(--bg-surface)]"
          />
        )}
      </div>
    </section>
  );
};
