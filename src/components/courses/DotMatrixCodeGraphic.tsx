import React, { useMemo } from 'react';
import { buildDotMatrixLayout } from '../../shared/dotMatrixFont';

export interface DotMatrixCodeGraphicProps {
  code: string | null | undefined;
  /** 'brand' uses subtle LARAS crimson dots; 'muted' uses calm neutral ink dots (past/archived) */
  tone?: 'brand' | 'muted';
  /** 'card' for the main course directory centerpiece; 'compact' for small home dashboard tiles */
  variant?: 'card' | 'compact';
  className?: string;
}

/**
 * Pure vector SVG dot-matrix typographic graphic for LARAS course codes.
 * Crisp at every DPI, theme-reactive across light/dark modes, and automatically scaled.
 */
export const DotMatrixCodeGraphic: React.FC<DotMatrixCodeGraphicProps> = ({
  code,
  tone = 'brand',
  variant = 'card',
  className = '',
}) => {
  const layout = useMemo(
    () =>
      buildDotMatrixLayout(code ?? '', {
        dotStep: 10,
        dotRadius: variant === 'compact' ? 3.35 : 3.15,
        charGapCols: 1.5,
        spaceCols: 3.2,
        maxChars: variant === 'compact' ? 9 : 12,
      }),
    [code, variant]
  );

  const toneClass =
    tone === 'muted'
      ? 'course-dot-matrix course-dot-matrix-muted text-[var(--text-ink-3)]'
      : 'course-dot-matrix text-[var(--brand-text)]';

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      preserveAspectRatio="xMidYMid meet"
      className={`block select-none pointer-events-none ${toneClass} ${className}`}
    >
      {layout.dots.map((dot, idx) => (
        <circle
          key={idx}
          cx={dot.cx}
          cy={dot.cy}
          r={layout.dotRadius}
          fill="currentColor"
        />
      ))}
    </svg>
  );
};

export interface DotMatrixCourseTileProps {
  code: string | null | undefined;
  muted?: boolean;
  className?: string;
}

/**
 * Compact LARAS-themed dot-matrix thumbnail surface for Home dashboard course cards.
 */
export const DotMatrixCourseTile: React.FC<DotMatrixCourseTileProps> = ({
  code,
  muted = false,
  className = '',
}) => (
  <div
    aria-hidden="true"
    className={`relative flex items-center justify-center overflow-hidden px-3 py-2 border border-[var(--border-subtle)]/70 ${
      muted ? 'course-dot-tile-muted' : 'course-dot-tile'
    } ${className}`}
  >
    <DotMatrixCodeGraphic
      code={code}
      tone={muted ? 'muted' : 'brand'}
      variant="compact"
      className="w-full max-h-[58%] h-auto"
    />
  </div>
);
