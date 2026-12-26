import { getFinalGrade, getOpenRevisionRequest } from '../shared/submissionRevisions';
import { Assignment, Submission } from '../types/lms';
import { api } from '../data/api';
import { formatDate, formatDateTime, formatNumber, formatTime } from '../i18n/core';
import { getCurrentLocale, t } from '../i18n/store';
import {
  computeRubricHash,
  computeSubmissionContentHash,
  evaluateAiDraftStaleness,
} from '../shared/gradingRules';
import { percentToIndonesianGrade } from '../shared/gradebook';

export function daysBetween(isoA: string, isoB: string): number {
  const a = new Date(isoA + 'T00:00:00');
  const b = new Date(isoB + 'T00:00:00');
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatDueLabel(dueDate: string, dueTime?: string): string {
  const diff = daysBetween(api.schedule.getTodayIso(), dueDate);
  if (diff === 0) {
    return dueTime
      ? t('formatters.due.todayWithTime', { time: dueTime })
      : t('formatters.due.today');
  }
  if (diff === 1) {
    return dueTime
      ? t('formatters.due.tomorrowWithTime', { time: dueTime })
      : t('formatters.due.tomorrow');
  }
  if (diff === -1) return t('formatters.due.yesterday');
  if (diff < -1) return t('formatters.due.daysAgo', { count: Math.abs(diff) });
  const locale = getCurrentLocale();
  const d = new Date(dueDate + 'T00:00:00');
  if (diff <= 6) {
    const weekday = formatDate(d, locale, { weekday: 'short', month: 'short', day: 'numeric' });
    return dueTime ? t('formatters.due.dateWithTime', { date: weekday, time: dueTime }) : weekday;
  }
  return formatDate(d, locale, { month: 'short', day: 'numeric' });
}

export interface StatusDisplay {
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate';
}

export function getEffectiveScore(submission?: Submission): number | undefined {
  if (!submission) return undefined;
  const own = submission.overrideScore !== undefined ? submission.overrideScore : submission.score;
  if (own !== undefined) return own;
  // A later revision is waiting to be graded: the previous graded round still counts (provisional).
  return getFinalGrade(submission)?.score;
}

export function getStudentAssignmentStatus(
  assignment: Assignment,
  submission?: Submission
): StatusDisplay {
  // An open revision request puts the task back in the student's to-do list.
  if (submission && getOpenRevisionRequest(submission)) {
    return { label: t('formatters.status.revisionRequested'), tone: 'amber' };
  }
  // Students only see grades after lecturer releases them
  const effScore = getEffectiveScore(submission);
  if (submission?.status === 'graded' && submission.released && effScore !== undefined) {
    const pct = formatNumber(Math.round((effScore / assignment.points) * 100), getCurrentLocale());
    return { label: t('formatters.status.graded', { pct }), tone: 'emerald' };
  }
  if (submission?.status === 'submitted' || (submission?.status === 'graded' && !submission.released)) {
    return { label: t('formatters.status.submitted'), tone: 'emerald' };
  }
  const diff = daysBetween(api.schedule.getTodayIso(), assignment.dueDate);
  if (submission?.status === 'missing' || diff < 0) {
    return { label: t('formatters.status.missing'), tone: 'rose' };
  }
  if (diff === 0) {
    return { label: t('formatters.due.today'), tone: 'amber' };
  }
  if (diff === 1) {
    return { label: t('formatters.due.tomorrow'), tone: 'amber' };
  }
  if (diff <= 5) {
    return { label: t('formatters.status.dueInDays', { count: diff }), tone: 'slate' };
  }
  return {
    label: t('formatters.status.dueDate', { date: formatDueLabel(assignment.dueDate) }),
    tone: 'slate',
  };
}

export function isAiDraftStale(submission: Submission, assignment?: Assignment | null): boolean {
  if (!submission.aiDraft) return false;
  const currentRev = submission.revisions.length;
  const currentContentHash = computeSubmissionContentHash({
    textResponse: submission.textResponse,
    attachmentText: submission.attachmentText,
    attachmentName: submission.attachmentName,
    linkUrl: submission.linkUrl,
    elementAnswers: submission.elementAnswers,
  });
  const currentRubricHash = assignment
    ? assignment.rubricHash ?? computeRubricHash(assignment.rubric)
    : undefined;
  return evaluateAiDraftStaleness({
    draft: submission.aiDraft,
    submissionRevisionCount: currentRev,
    currentContentHash,
    currentRubricHash,
    rubricUpdatedAt: assignment?.updatedAt,
  }).stale;
}

export function formatIsoTimestamp(isoOrLabel: string | undefined | null): string {
  if (!isoOrLabel) return '—';
  const parsed = Date.parse(isoOrLabel);
  if (!Number.isFinite(parsed)) return isoOrLabel;
  return formatDateTime(parsed, getCurrentLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getStatusPillClasses(tone: StatusDisplay['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30';
    case 'amber':
      return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30';
    case 'rose':
      return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30';
    case 'indigo':
      return 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25';
    default:
      return 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]';
  }
}

export function percentToLetter(pct: number): string {
  return percentToIndonesianGrade(pct).letter;
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function getGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return t('formatters.greeting.morning');
  if (hour < 17) return t('formatters.greeting.afternoon');
  return t('formatters.greeting.evening');
}

export function formatLiveClock(date: Date): string {
  return formatTime(date, getCurrentLocale(), {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatFullDate(date: Date): string {
  return formatDate(date, getCurrentLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const NAME_TITLES = new Set(['dr', 'drs', 'dra', 'prof', 'ir', 'h', 'hj', 'mr', 'mrs', 'ms']);

/** Name used in greetings: keeps leading titles but only the first real name ("Dr. Elena Rostova" becomes "Dr. Elena"). */
export function greetingName(fullName: string | undefined | null): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return t('formatters.greeting.fallbackName');
  const out: string[] = [];
  for (const part of parts) {
    out.push(part);
    if (!NAME_TITLES.has(part.toLowerCase().replace(/\./g, ''))) break;
  }
  return out.join(' ');
}
