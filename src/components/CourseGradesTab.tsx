import React, { useRef, useState } from 'react';
import { CheckCircle2, Clock, Edit3, History, Lock, Send, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { ApiError, generateRequestId } from '../data/api';
import { Course, GradeReleaseAction, Submission } from '../types/lms';
import { formatIsoTimestamp, getEffectiveScore, percentToLetter } from '../utils/formatters';
import { ErrorState } from './states';
import { useT, type TKey } from '../i18n';
import { AnimatedModal } from './motion';

const RELEASE_ACTION_KEY: Record<GradeReleaseAction, TKey> = {
  publish: 'courseGrades.release.publish',
  republish: 'courseGrades.release.republish',
  unrelease: 'courseGrades.release.unrelease',
  post_release_edit: 'courseGrades.release.postReleaseEdit',
};

export const CourseGradesTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    assignments,
    submissions,
    students,
    releaseHistory,
    getStudentSubmission,
    getCourseStudentAverage,
    releaseBatchForCourseOrAssignment,
    overrideSubmissionGrade,
    navigate,
  } = useLMS();
  const t = useT();

  const courseAsgs = assignments.filter((a) => a.courseId === course.id);
  const courseHistory = releaseHistory.filter((h) => h.courseId === course.id);

  // Override modal state
  const [overrideTarget, setOverrideTarget] = useState<{
    sub: Submission;
    maxPoints: number;
    label: string;
  } | null>(null);
  const [overrideScore, setOverrideScore] = useState(0);
  const [overrideReason, setOverrideReason] = useState('');
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState<ApiError | null>(null);
  const pendingReleaseReqRef = useRef<string | null>(null);

  if (role !== 'dosen' && role !== 'mahasiswa') {
    return null;
  }

  if (role === 'mahasiswa') {
    const avg = getCourseStudentAverage(course.id);
    const hasHiddenGraded = courseAsgs.some((asg) => {
      const sub = getStudentSubmission(asg.id);
      return Boolean(sub?.status === 'graded' && !sub.released);
    });
    return (
      <div className="space-y-6">
        {hasHiddenGraded && (
          <div
            role="status"
            className="rounded-xl border border-[var(--semantic-info)]/30 bg-[var(--semantic-info-tint)] px-4 py-3 flex items-start gap-2.5 text-xs"
          >
            <Lock className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[var(--text-ink)]">{t('courseGrades.hiddenTitle')}</p>
              <p className="text-[var(--text-ink-2)] mt-0.5">
                {t('courseGrades.hiddenDesc')}
              </p>
            </div>
          </div>
        )}

        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('courseGrades.published')}
            </p>
            <p className="text-3xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
              {avg !== null ? `${avg}% (${percentToLetter(avg)})` : t('courseGrades.awaitingRelease')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {course.weights.map((w) => (
              <div
                key={w.category}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs tabular-nums"
              >
                <span className="font-medium text-[var(--text-ink-2)]">{w.category}</span>{' '}
                <span className="font-mono text-[var(--text-ink-3)]">{w.weight}%</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-medium">{t('courseGrades.colAssignment')}</th>
                <th className="py-3 px-4 font-medium">{t('courseGrades.colCategory')}</th>
                <th className="py-3 px-4 font-medium">{t('courseGrades.colScore')}</th>
                <th className="py-3 px-4 font-medium">{t('courseGrades.colFeedback')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {courseAsgs.map((asg) => {
                const sub = getStudentSubmission(asg.id);
                const eff = getEffectiveScore(sub);
                const visible = Boolean(sub?.status === 'graded' && sub.released && eff !== undefined);
                return (
                  <tr
                    key={asg.id}
                    onClick={() => navigate({ view: 'assignment', courseId: course.id, assignmentId: asg.id })}
                    className="hover:bg-[var(--bg-surface-2)] cursor-pointer"
                  >
                    <td className="py-3 px-4 font-medium text-[var(--text-ink)]">{asg.title}</td>
                    <td className="py-3 px-4 text-[var(--text-ink-2)]">{asg.category}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {visible ? (
                        <span className="font-semibold text-[var(--semantic-success)]">
                          {eff} / {asg.points} ({Math.round((eff! / asg.points) * 100)}%)
                        </span>
                      ) : sub?.status === 'submitted' || (sub?.status === 'graded' && !sub.released) ? (
                        <span className="inline-flex items-center gap-1 text-[var(--text-ink-3)] font-sans">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {t('courseGrades.hiddenUntilReleased')}
                        </span>
                      ) : (
                        <span className="text-[var(--text-ink-3)]">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {visible && sub?.feedback ? (
                        sub.feedbackActedOn ? (
                          <span className="text-[var(--semantic-success)] font-medium inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {t('courseGrades.readActed')}
                          </span>
                        ) : sub.feedbackReadAt ? (
                          <span className="text-[var(--brand-text)]">{t('courseGrades.read')}</span>
                        ) : (
                          <span className="text-[var(--semantic-warning)] font-medium">{t('courseGrades.unread')}</span>
                        )
                      ) : (
                        <span className="text-[var(--text-ink-3)]">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // DOSEN WEIGHTED GRADEBOOK
  const unreleasedInCourse = submissions.filter(
    (s) => s.courseId === course.id && s.status === 'graded' && !s.released
  ).length;

  const releasedSubs = submissions.filter((s) => s.courseId === course.id && s.released);
  const feedbackReadPct = releasedSubs.length
    ? Math.round((releasedSubs.filter((s) => s.feedbackReadAt).length / releasedSubs.length) * 100)
    : 0;

  const handleReleaseCourseGrades = async () => {
    if (releasing) return;
    setReleasing(true);
    setReleaseError(null);
    const reqId = pendingReleaseReqRef.current ?? generateRequestId();
    pendingReleaseReqRef.current = reqId;
    const res = await releaseBatchForCourseOrAssignment(course.id, undefined, reqId);
    setReleasing(false);
    if (res.ok) {
      pendingReleaseReqRef.current = null;
    } else {
      setReleaseError(res.error);
    }
  };

  const handleSaveOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget || !overrideReason.trim()) return;
    overrideSubmissionGrade(overrideTarget.sub.id, overrideScore, overrideReason.trim());
    setOverrideTarget(null);
    setOverrideReason('');
  };

  return (
    <div className="space-y-6">
      {releaseError && (
        <ErrorState
          error={releaseError}
          title={t('courseGrades.releaseFailed')}
          onRetry={handleReleaseCourseGrades}
        />
      )}

      {/* Gradebook Summary Header */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] font-medium">
              {t('courseGrades.feedbackUptake')}
            </p>
            <p className="text-xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-0.5">
              {t('courseGrades.percentRead', { pct: feedbackReadPct })}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] font-medium">
              {t('courseGrades.unreleasedDrafts')}
            </p>
            <p className="text-xl font-mono font-semibold text-[var(--brand-text)] tabular-nums mt-0.5">
              {unreleasedInCourse}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {course.weights.map((w) => (
              <span
                key={w.category}
                className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] tabular-nums"
              >
                {w.category}: {w.weight}%
              </span>
            ))}
          </div>
        </div>

        {unreleasedInCourse > 0 && (
          <button
            type="button"
            disabled={releasing}
            onClick={() => void handleReleaseCourseGrades()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            {releasing ? t('courseGrades.publishing') : t('courseGrades.publishAll', { count: unreleasedInCourse })}
          </button>
        )}
      </div>

      {/* Weighted Gradebook Matrix */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-medium">{t('courseGrades.colStudent')}</th>
                {courseAsgs.map((a) => (
                  <th key={a.id} className="py-3 px-3 font-medium whitespace-nowrap">
                    {a.title.slice(0, 22)}
                    {a.title.length > 22 ? '…' : ''}
                  </th>
                ))}
                <th className="py-3 px-4 font-medium text-right">{t('courseGrades.colCourseAvg')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {students.map((stu) => {
                const avg = getCourseStudentAverage(course.id, stu.id, true);
                return (
                  <tr key={stu.id} className="hover:bg-[var(--bg-surface-2)]/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-[var(--text-ink)]">{stu.name}</p>
                      <p className="font-mono text-[11px] text-[var(--text-ink-3)]">{stu.nim}</p>
                    </td>
                    {courseAsgs.map((asg) => {
                      const sub = submissions.find(
                        (s) => s.assignmentId === asg.id && s.studentId === stu.id
                      );
                      const eff = getEffectiveScore(sub);
                      return (
                        <td key={asg.id} className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                          {sub && eff !== undefined ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span
                                className={
                                  sub.released
                                    ? 'font-semibold text-[var(--text-ink)]'
                                    : 'font-semibold text-[var(--brand-text)]'
                                }
                              >
                                {eff}/{asg.points}
                              </span>
                              {!sub.released && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--brand-tint)] text-[var(--brand-text)]">
                                  {t('courseGrades.draftBadge')}
                                </span>
                              )}
                              {sub.overrideScore !== undefined && (
                                <span
                                  title={t('courseGrades.overrideReasonTitle', { reason: sub.overrideReason ?? '' })}
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]"
                                >
                                  OVR
                                </span>
                              )}
                              <button
                                type="button"
                                title={t('courseGrades.overrideTitle')}
                                onClick={() => {
                                  setOverrideTarget({
                                    sub,
                                    maxPoints: asg.points,
                                    label: `${stu.name} · ${asg.title}`,
                                  });
                                  setOverrideScore(eff);
                                  setOverrideReason(sub.overrideReason ?? '');
                                }}
                                className="p-1 text-[var(--text-ink-3)] hover:text-[var(--brand-text)]"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            </div>
                          ) : sub?.status === 'submitted' ? (
                            <span className="text-[var(--semantic-warning)]">{t('courseGrades.needsGrade')}</span>
                          ) : (
                            <span className="text-[var(--text-ink-3)]">-</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                      {avg !== null ? `${avg}% (${percentToLetter(avg)})` : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Release History */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
          <History className="w-4 h-4 text-[var(--text-ink-3)]" />
          {t('courseGrades.historyTitle')}
        </h3>
        {courseHistory.length === 0 ? (
          <p className="text-xs text-[var(--text-ink-3)]">{t('courseGrades.historyEmpty')}</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {courseHistory.map((h) => {
              const actionCls =
                h.action === 'unrelease'
                  ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                  : h.action === 'post_release_edit'
                  ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                  : h.action === 'republish'
                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]';
              return (
                <div key={h.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${actionCls}`}>
                        {t(RELEASE_ACTION_KEY[h.action ?? 'publish'])}
                      </span>
                      <p className="text-[var(--text-ink-2)]">
                        <strong>{h.assignmentTitle}</strong> · {t('courseGrades.releasedBy', { count: h.count, by: h.releasedBy })}
                      </p>
                    </div>
                    {h.details && (
                      <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{h.details}</p>
                    )}
                  </div>
                  <span className="text-[var(--text-ink-3)] font-mono tabular-nums whitespace-nowrap">
                    {formatIsoTimestamp(h.releasedAt)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Manual Override Modal */}
      <AnimatedModal
        open={Boolean(overrideTarget)}
        onBackdropClick={() => setOverrideTarget(null)}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        {overrideTarget && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">{t('courseGrades.overrideHeading')}</h3>
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-ink-2)]">{overrideTarget.label}</p>
            <form onSubmit={handleSaveOverride} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('courseGrades.overrideScore', { max: overrideTarget.maxPoints })}
                </label>
                <input
                  type="number"
                  min={0}
                  max={overrideTarget.maxPoints}
                  value={overrideScore}
                  onChange={(e) => setOverrideScore(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('courseGrades.overrideReasonLabel')}
                </label>
                <textarea
                  required
                  rows={2}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder={t('courseGrades.overrideReasonPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOverrideTarget(null)}
                  className="px-3.5 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                >
                  {t('courseGrades.saveOverride')}
                </button>
              </div>
            </form>
          </>
        )}
      </AnimatedModal>
    </div>
  );
};
