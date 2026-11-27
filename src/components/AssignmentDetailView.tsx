import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  History,
  LayoutGrid,
  Link2,
  MessageSquareText,
  Mic,
  Square,
  Upload,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT, type TKey } from '../i18n';
import {
  downloadTextFile,
  formatDueLabel,
  getEffectiveScore,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { VisualBlocksRenderer } from './VisualBlocksRenderer';
import { ForbiddenState } from './states';
import { MilestoneCheckBurst, SlidingTabIndicator } from './motion';

/** Revision modes are stored enum values; the UI shows translated labels for them. */
const SUBMISSION_MODE_KEY: Record<string, TKey> = {
  typed: 'assignmentDetail.mode.typed',
  file: 'assignmentDetail.mode.file',
  audio: 'assignmentDetail.mode.audio',
  paper_scan: 'assignmentDetail.mode.paperScan',
};

interface AssignmentDetailViewProps {
  courseId: string;
  assignmentId: string;
  viaToken?: boolean;
}

export const AssignmentDetailView: React.FC<AssignmentDetailViewProps> = ({
  courseId,
  assignmentId,
  viaToken,
}) => {
  const {
    role,
    authUser,
    assignments,
    getCourseById,
    getStudentSubmission,
    submitAssignment,
    markFeedbackRead,
    navigate,
  } = useLMS();
  const t = useT();

  const course = getCourseById(courseId);
  const assignment = assignments.find((a) => a.id === assignmentId);
  const submission = assignment ? getStudentSubmission(assignment.id) : undefined;

  const [mode, setMode] = useState<'typed' | 'file' | 'audio'>('typed');
  const [textResponse, setTextResponse] = useState(submission?.textResponse ?? '');
  const [attachmentName, setAttachmentName] = useState(submission?.attachmentName ?? '');
  const [recording, setRecording] = useState(false);
  const [audioSec, setAudioSec] = useState(submission?.audioDurationSec ?? 0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  if (authUser && role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (!course || !assignment) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-12 text-center">
        <p className="text-sm text-[var(--text-ink-2)]">{t('assignmentDetail.notFound')}</p>
        <button
          type="button"
          onClick={() => navigate({ view: authUser ? 'home' : 'login' })}
          className="mt-4 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
        >
          {t('assignmentDetail.goBack')}
        </button>
      </div>
    );
  }

  const status = getStudentAssignmentStatus(assignment, submission);
  const effScore = getEffectiveScore(submission);
  const isReleased = Boolean(submission?.status === 'graded' && submission.released && effScore !== undefined);
  const revisionsUsed = submission?.revisions.length ?? 0;
  const attemptsLeft = Math.max(0, assignment.allowedAttempts - revisionsUsed);

  const toggleRecording = () => {
    if (recording) {
      setRecording(false);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (audioSec === 0) setAudioSec(12);
    } else {
      setAudioSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setAudioSec((s) => s + 1);
      }, 1000);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'typed' && !textResponse.trim()) return;
    if (mode === 'file' && !attachmentName) return;
    if (mode === 'audio' && audioSec === 0) return;

    submitAssignment(assignment.id, {
      mode,
      textResponse:
        mode === 'typed'
          ? textResponse.trim()
          : mode === 'audio'
          ? `Audio oral response (${audioSec}s recorded)`
          : textResponse.trim() || `Uploaded file: ${attachmentName}`,
      attachmentName: mode === 'file' ? attachmentName : mode === 'audio' ? `oral_recording_${audioSec}s.webm` : undefined,
      audioDurationSec: mode === 'audio' ? audioSec : undefined,
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() =>
            navigate(
              authUser
                ? { view: 'tugas', courseId: course.id }
                : { view: 'login' }
            )
          }
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
        >
          <ArrowLeft className="w-4 h-4" />
          {authUser ? t('assignmentDetail.backToCourse', { code: course.code }) : t('assignmentDetail.signInLaras')}
        </button>

        {viaToken && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25/80">
            <Link2 className="w-3.5 h-3.5" />
            {t('assignmentDetail.viaToken')}
          </span>
        )}
      </div>

      {/* Header Card */}
      <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-[var(--text-ink-3)] uppercase">
              {course.code} · {assignment.category}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusPillClasses(
                status.tone
              )}`}
            >
              {status.label}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-ink)] tracking-tight">
            {assignment.title}
          </h1>
          <p className="text-xs text-[var(--text-ink-3)] tabular-nums flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {t('assignmentDetail.due', { date: formatDueLabel(assignment.dueDate, assignment.dueTime) })}
            </span>
            <span>{t('assignmentDetail.points', { points: assignment.points })}</span>
            <span>
              {t('assignmentDetail.revisions', { used: revisionsUsed, max: assignment.allowedAttempts })}
            </span>
          </p>
        </div>

        {role === 'dosen' && authUser && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                navigate({
                  view: 'builder',
                  courseId: course.id,
                  targetType: 'assignment',
                  targetId: assignment.id,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint)] whitespace-nowrap transition-colors"
            >
              <LayoutGrid className="w-4 h-4" />
              {t('assignmentDetail.visualBuilder')}
            </button>
            <button
              type="button"
              onClick={() =>
                navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id, assignmentId: assignment.id })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
            >
              <ClipboardCheck className="w-4 h-4" />
              {t('assignmentDetail.openGradingQueue')}
            </button>
          </div>
        )}
      </header>

      {/* Main Split Grid: Brief & Rubric | Hand-In & Feedback */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Brief, Instructions, Rubric */}
        <div className="lg:col-span-7 space-y-5">
          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('assignmentDetail.briefTitle')}</h2>
            <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">{assignment.brief}</p>
            <ol className="list-decimal list-inside space-y-1.5 text-sm text-[var(--text-ink-2)]">
              {assignment.instructions.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>

            {assignment.attachments.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t('assignmentDetail.referenceFiles')}
                </p>
                {assignment.attachments.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => downloadTextFile(att.name, att.content)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-between text-xs"
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-[var(--text-ink)]">
                      <FileText className="w-4 h-4 text-[var(--text-ink-3)]" />
                      {att.name}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[var(--brand-text)]">
                      {att.size} <Download className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {assignment.elements && assignment.elements.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('assignmentDetail.blocksTitle')}
                </h2>
                <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                  {t('assignmentDetail.blocks', { count: assignment.elements.length })}
                </span>
              </div>
              <VisualBlocksRenderer elements={assignment.elements} />
            </section>
          )}

          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('assignmentDetail.rubricTitle')}</h2>
              <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                {t('assignmentDetail.ptsTotal', { points: assignment.points })}
              </span>
            </div>
            <div className="space-y-3">
              {assignment.rubric.map((crit) => {
                const earned = isReleased ? submission?.rubricScores?.[crit.id] : undefined;
                return (
                  <div key={crit.id} className="p-3.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[var(--text-ink)]">{crit.title}</p>
                      <span className="text-xs font-mono font-medium text-[var(--text-ink-2)] tabular-nums">
                        {earned !== undefined ? t('assignmentDetail.criterionEarned', { earned, max: crit.maxPoints }) : t('assignmentDetail.criterionMax', { max: crit.maxPoints })}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {crit.levels.map((lvl) => (
                        <div key={lvl.label} className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px]">
                          <p className="font-semibold text-[var(--text-ink-2)]">
                            {lvl.label} ({lvl.points})
                          </p>
                          <p className="text-[var(--text-ink-3)] mt-0.5">{lvl.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: Student Hand-In / Released Grade & Feedback */}
        <div className="lg:col-span-5 space-y-5">
          {/* Released Grade & Feedback Card */}
          {isReleased && submission && effScore !== undefined && (
            <section className="bg-[var(--bg-surface)] border border-[var(--semantic-success)]/30 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-[var(--semantic-success)]">
                    {t('assignmentDetail.releasedGrade')}
                  </p>
                  <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-0.5">
                    {effScore} / {assignment.points}{' '}
                    <span className="text-sm text-[var(--semantic-success)]">
                      ({Math.round((effScore / assignment.points) * 100)}%)
                    </span>
                  </p>
                </div>
                <MilestoneCheckBurst size={28} />
              </div>

              {submission.feedback && (
                <div className="p-3.5 rounded-lg bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30/70 space-y-1">
                  <p className="text-xs font-semibold text-[var(--semantic-success)]">{t('assignmentDetail.lecturerFeedback')}</p>
                  <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">{submission.feedback}</p>
                </div>
              )}

              {/* Inline Text Annotations */}
              {submission.annotations.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-ink-2)] flex items-center gap-1.5">
                    <MessageSquareText className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                    {t('assignmentDetail.annotations', { count: submission.annotations.length })}
                  </p>
                  {submission.annotations.map((ann) => (
                    <div key={ann.id} className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs space-y-1">
                      <p className="font-mono text-[11px] text-[var(--brand-text)] bg-[var(--brand-tint)] px-2 py-0.5 rounded inline-block">
                        &ldquo;{ann.quote}&rdquo;
                      </p>
                      <p className="text-[var(--text-ink-2)]">{ann.comment}</p>
                      <p className="text-[11px] text-[var(--text-ink-3)]">
                        {ann.author} · {ann.createdAt}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Feedback Uptake Tracking */}
              {role === 'mahasiswa' && (
                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--text-ink-3)]">
                    {submission.feedbackActedOn
                      ? t('assignmentDetail.markedRead')
                      : submission.feedbackReadAt
                      ? t('assignmentDetail.readAt', { at: submission.feedbackReadAt })
                      : t('assignmentDetail.confirmReviewed')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!submission.feedbackReadAt && (
                      <button
                        type="button"
                        onClick={() => markFeedbackRead(submission.id, false)}
                        className="px-2.5 py-1 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                      >
                        {t('assignmentDetail.markRead')}
                      </button>
                    )}
                    {!submission.feedbackActedOn && (
                      <button
                        type="button"
                        onClick={() => markFeedbackRead(submission.id, true)}
                        className="px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]"
                      >
                        {t('assignmentDetail.applyAct')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Unreleased Grade Notice (Never reveals unpublished score!) */}
          {role === 'mahasiswa' && submission?.status === 'graded' && !submission.released && (
            <div
              role="status"
              className="p-4 rounded-xl bg-[var(--semantic-info-tint)] border border-[var(--semantic-info)]/30 text-xs text-[var(--text-ink)] flex items-start gap-2.5"
            >
              <Clock className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[var(--text-ink)]">{t('assignmentDetail.hiddenTitle')}</p>
                <p className="text-[var(--text-ink-2)] mt-0.5">
                  {t('assignmentDetail.hiddenBody')}
                </p>
              </div>
            </div>
          )}

          {/* Student Hand-In Box */}
          {!authUser ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3 text-center">
              <p className="text-sm font-medium text-[var(--text-ink)]">{t('assignmentDetail.signInToSubmit')}</p>
              <button
                type="button"
                onClick={() => navigate({ view: 'login' })}
                className="w-full py-2.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('assignmentDetail.signInEmailNim')}
              </button>
            </div>
          ) : role === 'mahasiswa' ? (
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {revisionsUsed > 0 ? t('assignmentDetail.submitNewRevision') : t('assignmentDetail.submitWork')}
                </h2>
                <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                  {t('assignmentDetail.attemptsLeft', { count: attemptsLeft })}
                </span>
              </div>

              {/* Submission Mode Switcher: Typed | File | Audio */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[var(--bg-surface-3)]">
                {(
                  [
                    { id: 'typed', labelKey: 'assignmentDetail.tab.typed' },
                    { id: 'file', labelKey: 'assignmentDetail.tab.file' },
                    { id: 'audio', labelKey: 'assignmentDetail.tab.audio' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`relative py-1.5 rounded-md text-xs font-medium transition-colors ${
                      mode === m.id ? 'text-[var(--text-ink)]' : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {mode === m.id && (
                      <SlidingTabIndicator
                        layoutId="assignment-submit-mode"
                        className="rounded-md bg-[var(--bg-surface)] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{t(m.labelKey)}</span>
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'typed' && (
                  <textarea
                    rows={6}
                    value={textResponse}
                    onChange={(e) => setTextResponse(e.target.value)}
                    placeholder={t('assignmentDetail.responsePlaceholder')}
                    className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                  />
                )}

                {mode === 'file' && (
                  <div className="space-y-2.5">
                    <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] cursor-pointer text-xs text-[var(--text-ink-2)]">
                      <Upload className="w-5 h-5 text-[var(--brand-text)]" />
                      <span>{attachmentName || t('assignmentDetail.choosePlaceholder')}</span>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setAttachmentName(f.name);
                        }}
                      />
                    </label>
                    <textarea
                      rows={2}
                      value={textResponse}
                      onChange={(e) => setTextResponse(e.target.value)}
                      placeholder={t('assignmentDetail.notePlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                    />
                  </div>
                )}

                {mode === 'audio' && (
                  <div className="p-5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-center space-y-3">
                    <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                      00:{String(audioSec).padStart(2, '0')}
                    </p>
                    <button
                      type="button"
                      onClick={toggleRecording}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors ${
                        recording
                          ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] hover:bg-[var(--semantic-danger-solid-hover)]'
                          : 'bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
                      }`}
                    >
                      {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      {recording ? t('assignmentDetail.stopRecording') : audioSec > 0 ? t('assignmentDetail.reRecord') : t('assignmentDetail.startRecording')}
                    </button>
                    <p className="text-[11px] text-[var(--text-ink-3)]">
                      {t('assignmentDetail.recordHint')}
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={attemptsLeft === 0}
                  className="w-full py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40 transition-colors"
                >
                  {attemptsLeft === 0
                    ? t('assignmentDetail.maxAttempts')
                    : revisionsUsed > 0
                    ? t('assignmentDetail.submitRevision', { number: revisionsUsed + 1 })
                    : t('assignmentDetail.submit')}
                </button>
              </form>

              {/* Revision History */}
              {submission && submission.revisions.length > 0 && (
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-ink-2)] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                    {t('assignmentDetail.revisionHistory', { count: submission.revisions.length })}
                  </p>
                  <div className="space-y-1.5">
                    {submission.revisions.map((rev) => (
                      <div
                        key={rev.version}
                        className="p-2.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text-ink)]">
                            {t('assignmentDetail.revisionLabel', { version: rev.version, mode: SUBMISSION_MODE_KEY[rev.mode] ? t(SUBMISSION_MODE_KEY[rev.mode]) : rev.mode.replace('_', ' ') })}
                          </p>
                          {rev.attachmentName && (
                            <p className="text-[11px] text-[var(--text-ink-3)] truncate">{rev.attachmentName}</p>
                          )}
                        </div>
                        <span className="text-[11px] text-[var(--text-ink-3)] shrink-0">{rev.submittedAt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};
