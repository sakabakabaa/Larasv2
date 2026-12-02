import React from 'react';
import type { AttendanceStatus } from '../../types/lms';
import {
  ATTENDANCE_EMPTY_SURFACE_CLASS,
  ATTENDANCE_VISUAL_SPEC,
  resolveAttendanceVisualKind,
} from '../../shared/attendanceVisualSpec';

export type AttendanceGlyphSize = 'xs' | 'sm' | 'md';

const GLYPH_SVG_CLASS: Record<AttendanceGlyphSize, string> = {
  xs: 'h-3 w-3',
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

const GLYPH_S_TEXT_CLASS: Record<AttendanceGlyphSize, string> = {
  xs: 'text-[10px] leading-none font-bold',
  sm: 'text-[11px] leading-none font-bold',
  md: 'text-xs leading-none font-bold',
};

export interface AttendanceStatusGlyphProps {
  status: AttendanceStatus | null | undefined;
  size?: AttendanceGlyphSize;
  /** Play crisp stroke/pop transition when a live value changes */
  animate?: boolean;
  className?: string;
}

/**
 * Unified LARAS Presensi glyph:
 * - present -> Checkmark SVG
 * - absent  -> Cross SVG
 * - excused -> Bold "S" (Sick / Excused)
 * - late    -> Clock SVG
 * - null    -> Quiet blank dash
 */
export const AttendanceStatusGlyph: React.FC<AttendanceStatusGlyphProps> = ({
  status,
  size = 'md',
  animate = false,
  className = '',
}) => {
  const kind = resolveAttendanceVisualKind(status);
  const svgClass = `${GLYPH_SVG_CLASS[size]} shrink-0 ${className}`;

  if (kind === 'check') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        className={svgClass}
      >
        <path
          d="M3.25 8.5L6.5 11.75L12.75 4.75"
          stroke="currentColor"
          strokeWidth="2.15"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={animate ? 'att-mark-stroke' : undefined}
        />
      </svg>
    );
  }

  if (kind === 'cross') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        className={svgClass}
      >
        <path
          d="M4.25 4.25L11.75 11.75"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          className={animate ? 'att-mark-stroke' : undefined}
        />
        <path
          d="M11.75 4.25L4.25 11.75"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          className={animate ? 'att-mark-stroke-delayed' : undefined}
        />
      </svg>
    );
  }

  if (kind === 'clock') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        className={`${svgClass} ${animate ? 'att-mark-pop' : ''}`}
      >
        <circle
          cx="8"
          cy="8"
          r="5.6"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <path
          d="M8 5.1V8.15L10.15 9.45"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (kind === 'sick') {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center font-mono tracking-tight select-none ${GLYPH_S_TEXT_CLASS[size]} ${
          animate ? 'att-mark-pop' : ''
        } ${className}`}
      >
        {ATTENDANCE_VISUAL_SPEC.excused.glyphText}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-block h-[1.5px] w-2 rounded-full bg-current opacity-45 ${
        animate ? 'att-mark-clear' : ''
      } ${className}`}
    />
  );
};

export interface AttendanceStatusTileProps {
  status: AttendanceStatus | null | undefined;
  /** Outgoing status used during a vertical drum-roll transition */
  previousStatus?: AttendanceStatus | null;
  size?: 'xs' | 'sm' | 'md';
  hasNote?: boolean;
  focused?: boolean;
  interactive?: boolean;
  /** Incrementing transition token; > 0 plays a single-shot vertical drum-roll animation */
  animKey?: number;
  className?: string;
}

const TILE_SIZE_CLASS: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'h-5 w-5 rounded-[6px]',
  sm: 'h-6 w-6 rounded-md',
  md: 'h-8 w-8 rounded-lg',
};

/**
 * Square visual indicator tile used in the desktop Presensi matrix, legend bar, and cell popover.
 * When `animKey > 0` and `previousStatus` is provided, plays a crisp vertical drum-roll transition
 * (outgoing glyph rolls up and out while incoming glyph rolls in from below).
 */
export const AttendanceStatusTile: React.FC<AttendanceStatusTileProps> = ({
  status,
  previousStatus,
  size = 'md',
  hasNote = false,
  focused = false,
  interactive = false,
  animKey = 0,
  className = '',
}) => {
  const toneClass = status
    ? ATTENDANCE_VISUAL_SPEC[status].surfaceClass
    : ATTENDANCE_EMPTY_SURFACE_CLASS;
  const shouldRoll = animKey > 0 && previousStatus !== undefined;

  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex items-center justify-center border select-none ${TILE_SIZE_CLASS[size]} ${toneClass} ${
        interactive ? 'att-cell-tile' : ''
      } ${
        focused
          ? 'ring-2 ring-[var(--brand-action)] ring-offset-1 ring-offset-[var(--bg-surface)]'
          : ''
      } ${className}`}
    >
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[inherit]">
        {shouldRoll ? (
          <span
            key={`out-${animKey}`}
            className="att-roll-out pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <AttendanceStatusGlyph status={previousStatus} size={size} />
          </span>
        ) : null}
        <span
          key={shouldRoll ? `in-${animKey}` : 'static'}
          className={`flex items-center justify-center ${shouldRoll ? 'att-roll-in' : ''}`}
        >
          <AttendanceStatusGlyph status={status} size={size} />
        </span>
      </span>
      {hasNote ? (
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-[var(--bg-surface)] bg-current"
        />
      ) : null}
    </span>
  );
};

export interface AttendanceStatusBadgeProps {
  status: AttendanceStatus | null | undefined;
  label: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Inline status badge pairing the shared LARAS Presensi glyph with localized text
 * for Student Live Class Results, Student Nilai rows, and Live Class check-in tables.
 */
export const AttendanceStatusBadge: React.FC<AttendanceStatusBadgeProps> = ({
  status,
  label,
  ariaLabel,
  className = '',
}) => {
  const toneClass = status
    ? ATTENDANCE_VISUAL_SPEC[status].surfaceClass
    : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border-[var(--border-subtle)]';

  return (
    <span
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${toneClass} ${className}`}
    >
      {status ? <AttendanceStatusGlyph status={status} size="xs" /> : null}
      <span>{label}</span>
    </span>
  );
};
