import { Assignment, Submission } from '../types/lms';
import { TODAY_ISO } from '../data/seedData';

export function daysBetween(isoA: string, isoB: string): number {
  const a = new Date(isoA + 'T00:00:00');
  const b = new Date(isoB + 'T00:00:00');
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatDueLabel(dueDate: string, dueTime?: string): string {
  const diff = daysBetween(TODAY_ISO, dueDate);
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
  const diff = daysBetween(TODAY_ISO, assignment.dueDate);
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

export function isAiDraftStale(submission: Submission): boolean {
  if (!submission.aiDraft) return false;
  const currentRev = submission.revisions.length || 1;
  return submission.aiDraft.generatedForRevision < currentRev;
}

export function getStatusPillClasses(tone: StatusDisplay['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border border-emerald-200/80';
    case 'amber':
      return 'bg-amber-50 text-amber-800 border border-amber-200/80';
    case 'rose':
      return 'bg-rose-50 text-rose-800 border border-rose-200/80';
    case 'indigo':
      return 'bg-indigo-50 text-indigo-800 border border-indigo-200/80';
    default:
      return 'bg-gray-100 text-gray-700 border border-gray-200/80';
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
