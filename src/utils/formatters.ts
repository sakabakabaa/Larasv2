import { Assignment, Submission } from '../types/lms';
import { api } from '../data/api';
import {
  computeRubricHash,
  computeSubmissionContentHash,
  evaluateAiDraftStaleness,
} from '../shared/gradingRules';

export function daysBetween(isoA: string, isoB: string): number {
  const a = new Date(isoA + 'T00:00:00');
  const b = new Date(isoB + 'T00:00:00');
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatDueLabel(dueDate: string, dueTime?: string): string {
  const diff = daysBetween(api.schedule.getTodayIso(), dueDate);
  if (diff === 0) return dueTime ? `Today, ${dueTime}` : 'Due Today';
  if (diff === 1) return dueTime ? `Tomorrow, ${dueTime}` : 'Due Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff < -1) return `${Math.abs(diff)} days ago`;
  if (diff <= 6) {
    const d = new Date(dueDate + 'T00:00:00');
    const weekday = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    return dueTime ? `${weekday}, ${dueTime}` : weekday;
  }
  const d = new Date(dueDate + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export interface StatusDisplay {
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate';
}

export function getEffectiveScore(submission?: Submission): number | undefined {
  if (!submission) return undefined;
  return submission.overrideScore !== undefined ? submission.overrideScore : submission.score;
}

export function getStudentAssignmentStatus(
  assignment: Assignment,
  submission?: Submission
): StatusDisplay {
  // Students only see grades after lecturer releases them
  const effScore = getEffectiveScore(submission);
  if (submission?.status === 'graded' && submission.released && effScore !== undefined) {
    const pct = Math.round((effScore / assignment.points) * 100);
    return { label: `Graded: ${pct}%`, tone: 'emerald' };
  }
  if (submission?.status === 'submitted' || (submission?.status === 'graded' && !submission.released)) {
    return { label: 'Submitted', tone: 'emerald' };
  }
  const diff = daysBetween(api.schedule.getTodayIso(), assignment.dueDate);
  if (submission?.status === 'missing' || diff < 0) {
    return { label: 'Missing', tone: 'rose' };
  }
  if (diff === 0) {
    return { label: 'Due Today', tone: 'amber' };
  }
  if (diff === 1) {
    return { label: 'Due Tomorrow', tone: 'amber' };
  }
  if (diff <= 5) {
    return { label: `Due in ${diff} days`, tone: 'slate' };
  }
  return { label: `Due ${formatDueLabel(assignment.dueDate)}`, tone: 'slate' };
}

export function isAiDraftStale(submission: Submission, assignment?: Assignment | null): boolean {
  if (!submission.aiDraft) return false;
  const currentRev = submission.revisions.length;
  const currentContentHash = computeSubmissionContentHash({
    textResponse: submission.textResponse,
    attachmentText: submission.attachmentText,
    attachmentName: submission.attachmentName,
    linkUrl: submission.linkUrl,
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
  return new Date(parsed).toLocaleString('id-ID', {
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
  if (pct >= 93) return 'A';
  if (pct >= 90) return 'A-';
  if (pct >= 87) return 'B+';
  if (pct >= 83) return 'B';
  if (pct >= 80) return 'B-';
  if (pct >= 77) return 'C+';
  if (pct >= 73) return 'C';
  if (pct >= 70) return 'C-';
  return 'D';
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
  if (hour < 12) return 'Selamat pagi';
  if (hour < 17) return 'Selamat siang';
  return 'Selamat malam';
}

export function formatLiveClock(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatFullDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatFocusHMS(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}


const NAME_TITLES = new Set(['dr', 'drs', 'dra', 'prof', 'ir', 'h', 'hj', 'mr', 'mrs', 'ms']);

/** Name used in greetings: keeps leading titles but only the first real name ("Dr. Elena Rostova" becomes "Dr. Elena"). */
export function greetingName(fullName: string | undefined | null): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'User';
  const out: string[] = [];
  for (const part of parts) {
    out.push(part);
    if (!NAME_TITLES.has(part.toLowerCase().replace(/\./g, ''))) break;
  }
  return out.join(' ');
}
