import React from 'react';
import { Check, Circle, Clock, FileText, Send, X } from 'lucide-react';
import { isElementAnswered, isElementRequired } from '../../shared/liveClassHelpers';
import { isActivityDone, type ActivityGroup } from '../../shared/activities';
import { AnimatedDrawer } from '../motion';
import { useI18n } from '../../i18n';

interface StudentKegiatanDrawerProps {
  open: boolean;
  onClose: () => void;
  groups: ActivityGroup[];
  answers: Record<string, unknown>;
  viewedOptionalIds: ReadonlySet<string>;
  activeIndex: number;
  onSelectActivity: (index: number) => void;
  showPlannedTime: boolean;
  teacherNote: string;
  doneRequired: number;
  totalRequired: number;
  remainingRequired: number;
  isSubmitted: boolean;
  isOffline?: boolean;
  sessionClosed?: boolean;
  submitting: boolean;
  overLengthBlocked: boolean;
  /** Builder preview: shows the same drawer but submitting is disabled. */
  previewOnly?: boolean;
  onSubmitAll: () => void;
}

export const StudentKegiatanDrawer: React.FC<StudentKegiatanDrawerProps> = ({
  open,
  onClose,
  groups,
  answers,
  viewedOptionalIds,
  activeIndex,
  onSelectActivity,
  showPlannedTime,
  teacherNote,
  doneRequired,
  totalRequired,
  remainingRequired,
  isSubmitted,
  isOffline = false,
  sessionClosed = false,
  submitting,
  overLengthBlocked,
  previewOnly = false,
  onSubmitAll,
}) => {
  const { t } = useI18n();

  const submitDisabled =
    previewOnly ||
    isSubmitted ||
    submitting ||
    isOffline ||
    sessionClosed ||
    overLengthBlocked ||
    remainingRequired > 0;

  let submitDisabledReason = '';
  if (previewOnly) {
    submitDisabledReason = t('liveClass.preview.submitDisabled');
  } else if (isSubmitted) {
    submitDisabledReason = t('liveClass.drawer.submitDisabledAlready');
  } else if (isOffline) {
    submitDisabledReason = t('liveClass.banner.offlineSubmitDisabled');
  } else if (sessionClosed) {
    submitDisabledReason = t('liveClass.closedBannerFallback');
  } else if (overLengthBlocked) {
    submitDisabledReason = t('liveClass.drawer.submitDisabledOverLength');
  } else if (remainingRequired > 0) {
    submitDisabledReason = t('liveClass.drawer.submitDisabledIncomplete', {
      count: remainingRequired,
    });
  }

  return (
    <AnimatedDrawer
      open={open}
      side="right"
      onClose={onClose}
      ariaLabel={t('liveClass.drawer.title')}
      panelClassName="w-full sm:w-[400px] max-w-full h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col shadow-xl"
    >
      {/* Drawer header */}
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--text-ink)]">
            {t('liveClass.drawer.title')}
          </h2>
          <p className="text-xs text-[var(--text-ink-3)] font-mono-tabular mt-0.5">
            {t('liveClass.drawer.progressSummary', {
              done: doneRequired,
              total: totalRequired,
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('liveClass.drawer.closeAria')}
          className="p-2 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable timeline + teacher note */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {showPlannedTime && (
          <p className="text-xs text-[var(--text-ink-3)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2.5 leading-relaxed">
            {t('liveClass.drawer.plannedHint')}
          </p>
        )}

        {/* Timeline list */}
        <ol className="space-y-1.5">
          {groups.map((group, idx) => {
            const required = group.required;
            const done = isActivityDone(group, answers, viewedOptionalIds);
            const isCurrent = idx === activeIndex;
            const multi = group.elements.length > 1;

            return (
              <li key={group.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectActivity(idx);
                    onClose();
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors flex items-start gap-3 ${
                    isCurrent
                      ? 'bg-[var(--brand-tint)] border-[var(--brand-action)]/45'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:bg-[var(--bg-canvas)]'
                  }`}
                >
                  {/* Status dot */}
                  <span
                    className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                      done
                        ? 'bg-[var(--semantic-success)] text-white'
                        : isCurrent
                        ? 'bg-[var(--brand-action)] text-white'
                        : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-3)]'
                    }`}
                    aria-label={t(
                      done
                        ? 'liveClass.drawer.statusDone'
                        : isCurrent
                        ? 'liveClass.drawer.statusCurrent'
                        : 'liveClass.drawer.statusPending'
                    )}
                  >
                    {done ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Circle className="w-2.5 h-2.5 fill-current" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs sm:text-sm font-medium text-[var(--text-ink)] leading-snug break-words">
                        <span className="font-mono-tabular text-[var(--text-ink-3)] mr-1.5">
                          {idx + 1}.
                        </span>
                        {group.title}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-ink-3)]">
                      <span
                        className={`px-1.5 py-0.5 rounded font-medium ${
                          required
                            ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                            : 'bg-[var(--bg-canvas)] text-[var(--text-ink-3)]'
                        }`}
                      >
                        {t(required ? 'liveClass.focus.requiredPill' : 'liveClass.focus.optionalPill')}
                      </span>
                      {multi && (
                        <span className="font-mono-tabular">
                          {t('liveClass.focus.elementsCount', { count: group.elements.length })}
                        </span>
                      )}
                      {showPlannedTime && group.plannedMinutes > 0 && (
                        <span className="inline-flex items-center gap-1 font-mono-tabular">
                          <Clock className="w-3 h-3" />
                          {t('liveClass.focus.plannedMinutesShort', { count: group.plannedMinutes })}
                        </span>
                      )}
                    </div>

                    {multi && (
                      <ul className="pt-1.5 space-y-1" aria-label={group.title}>
                        {group.elements.map((el) => {
                          const elRequired = isElementRequired(el);
                          const elDone = elRequired
                            ? isElementAnswered(el, answers[el.id])
                            : viewedOptionalIds.has(el.id);
                          return (
                            <li
                              key={el.id}
                              className="flex items-center gap-2 text-[11px] text-[var(--text-ink-2)]"
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                                  elDone
                                    ? 'bg-[var(--semantic-success)] text-white'
                                    : 'border border-[var(--border-strong)]'
                                }`}
                                aria-hidden="true"
                              >
                                {elDone && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="truncate">{el.title}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ol>

        {/* Teacher note card */}
        <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
          <p className="text-xs font-semibold text-[var(--text-ink)] inline-flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[var(--brand-text)]" />
            {t('liveClass.drawer.teacherNoteTitle')}
          </p>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">{teacherNote}</p>
        </div>
      </div>

      {/* Footer submit all */}
      <div className="px-5 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2">
        <button
          type="button"
          disabled={submitDisabled}
          onClick={onSubmitAll}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          <Send className="w-4 h-4" />
          <span>
            {submitting
              ? t('liveClass.student.submitting')
              : t('liveClass.drawer.submitAllBtn')}
          </span>
        </button>
        {submitDisabled && submitDisabledReason && (
          <p className="text-xs text-[var(--text-ink-3)] leading-snug text-center">
            {submitDisabledReason}
          </p>
        )}
      </div>
    </AnimatedDrawer>
  );
};
