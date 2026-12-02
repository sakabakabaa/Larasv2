// Pure visual specification for LARAS Presensi (Attendance) indicators.
// Shared across desktop matrix, mobile roll-call list, live class monitor, and student views.
import type { AttendanceStatus } from '../types/lms';
import type { AttendanceCode } from './attendanceMatrix';

export type AttendanceVisualKind = 'check' | 'clock' | 'sick' | 'cross' | 'empty';

export interface AttendanceStatusVisualSpec {
  status: AttendanceStatus;
  kind: Exclude<AttendanceVisualKind, 'empty'>;
  /** Primary keyboard shortcut shown in keycaps */
  shortcutKey: string;
  /** Secondary keyboard shortcut accepted by the matrix grid */
  alternateShortcutKey?: string;
  /** Canonical single-letter code preserved for Excel/CSV exports */
  exportCode: AttendanceCode;
  /** Tinted surface classes for matrix tiles, legend swatches, and inline badges */
  surfaceClass: string;
  /** Active solid classes for mobile roll-call toggle buttons */
  solidClass: string;
  /** Optional text glyph rendered instead of a vector icon */
  glyphText?: string;
}

export const ATTENDANCE_STATUS_ORDER: readonly AttendanceStatus[] = [
  'present',
  'late',
  'excused',
  'absent',
] as const;

export const ATTENDANCE_VISUAL_SPEC: Record<AttendanceStatus, AttendanceStatusVisualSpec> = {
  present: {
    status: 'present',
    kind: 'check',
    shortcutKey: 'H',
    alternateShortcutKey: 'V',
    exportCode: 'H',
    surfaceClass:
      'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/30',
    solidClass:
      'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] border-[var(--semantic-success-solid)]',
  },
  late: {
    status: 'late',
    kind: 'clock',
    shortcutKey: 'T',
    exportCode: 'T',
    surfaceClass:
      'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30',
    solidClass:
      'bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] border-[var(--semantic-warning-solid)]',
  },
  excused: {
    status: 'excused',
    kind: 'sick',
    shortcutKey: 'S',
    exportCode: 'S',
    glyphText: 'S',
    surfaceClass:
      'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border-[var(--semantic-info)]/30',
    solidClass:
      'bg-[var(--semantic-info)] text-white border-[var(--semantic-info)]',
  },
  absent: {
    status: 'absent',
    kind: 'cross',
    shortcutKey: 'A',
    alternateShortcutKey: 'X',
    exportCode: 'A',
    surfaceClass:
      'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/30',
    solidClass:
      'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] border-[var(--semantic-danger-solid)]',
  },
};

export const ATTENDANCE_EMPTY_SURFACE_CLASS =
  'border-dashed border-[var(--border-strong)] bg-transparent text-[var(--text-ink-3)]';

export function resolveAttendanceVisualKind(
  status: AttendanceStatus | null | undefined
): AttendanceVisualKind {
  if (!status) return 'empty';
  return ATTENDANCE_VISUAL_SPEC[status].kind;
}

export const ATTENDANCE_ROLL_SEQUENCE: readonly AttendanceStatus[] = [
  'present',
  'absent',
  'excused',
] as const;

/**
 * Click-to-roll cycle for Presensi cells:
 * Blank (or Late) -> Present (✓) -> Absent (×) -> Sick/Excused (S) -> Present (✓) ...
 */
export function nextRollAttendanceStatus(
  current: AttendanceStatus | null | undefined
): AttendanceStatus {
  if (!current) return ATTENDANCE_ROLL_SEQUENCE[0];
  const idx = ATTENDANCE_ROLL_SEQUENCE.indexOf(current);
  if (idx === -1) return ATTENDANCE_ROLL_SEQUENCE[0];
  return ATTENDANCE_ROLL_SEQUENCE[(idx + 1) % ATTENDANCE_ROLL_SEQUENCE.length];
}

/**
 * Returns true only when a live attendance value actually changed between renders
 * (so initial table mount and scrolling never trigger noisy animations).
 */
export function shouldAnimateAttendanceChange(
  previous: AttendanceStatus | null | undefined,
  next: AttendanceStatus | null | undefined
): boolean {
  return (previous ?? null) !== (next ?? null);
}
