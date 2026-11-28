import React, { useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import type { ActivityElement, ActivityMeta } from '../../types/lms';
import {
  groupIntoActivities,
  isActivityDone,
  type ActivityGroup,
} from '../../shared/activities';
import {
  READING_FOLD_DEFAULT_OPEN_TYPES,
  countActivityProgress,
  formatJakartaTime24,
  formatRemainingDuration,
  isElementRequired,
} from '../../shared/liveClassHelpers';
import { useI18n } from '../../i18n';
import { ActivityStepper } from '../activities';
import { LiveActivityCard } from './LiveActivityCard';
import {
  LiveActivitiesButton,
  LiveConnectionButton,
  LiveFocusHeader,
  LiveSaveChip,
  LiveTimePill,
} from './LiveFocusChrome';
import { StudentKegiatanDrawer } from './StudentKegiatanDrawer';

interface LiveStudentPreviewProps {
  courseLabel: string;
  title: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[] | null;
  /** Length of the class in minutes, shown as the time pill like students see it. */
  classMinutes?: number;
  showPlannedTime?: boolean;
}

/**
 * Builder preview of the student live class. It renders the same header, stepper and activity
 * card components as the real student view, with throw-away local answers.
 */
export const LiveStudentPreview: React.FC<LiveStudentPreviewProps> = ({
  courseLabel,
  title,
  elements,
  activities,
  classMinutes,
  showPlannedTime = true,
}) => {
  const { t, locale } = useI18n();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const groups = useMemo<ActivityGroup[]>(
    () => groupIntoActivities(elements, activities, { legacy: 'per-element' }),
    [elements, activities]
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [foldOpenById, setFoldOpenById] = useState<Record<string, boolean>>({});
  const [viewedOptionalIds, setViewedOptionalIds] = useState<Set<string>>(() => new Set());
  const [drawerOpen, setDrawerOpen] = useState(false);

  const safeIndex = Math.min(activeIndex, Math.max(0, groups.length - 1));
  const currentGroup = groups[safeIndex];
  const isLast = safeIndex >= groups.length - 1;

  useEffect(() => {
    if (activeIndex !== safeIndex) setActiveIndex(safeIndex);
  }, [activeIndex, safeIndex]);

  // Same rule as the student view: opening an activity marks its material elements as visited.
  useEffect(() => {
    if (!currentGroup) return;
    const unseen = currentGroup.elements.filter((el) => !isElementRequired(el)).map((el) => el.id);
    if (unseen.length === 0) return;
    setViewedOptionalIds((prev) => {
      if (unseen.every((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      unseen.forEach((id) => next.add(id));
      return next;
    });
  }, [currentGroup]);

  const progress = countActivityProgress(elements, answers, viewedOptionalIds);
  const toggleFold = (element: ActivityElement) =>
    setFoldOpenById((prev) => ({
      ...prev,
      [element.id]: !(prev[element.id] ?? READING_FOLD_DEFAULT_OPEN_TYPES.has(element.type)),
    }));
  const bookReference = currentGroup
    ? (currentGroup.elements.find((el) => el.linkLabel)?.linkLabel ??
        currentGroup.elements.find((el) => el.mediaName)?.mediaName ??
        '')
    : '';
  const teacherNote =
    elements.find((el) => el.type === 'text' && el.bodyText)?.bodyText ??
    t('liveClass.drawer.teacherNoteFallback');

  return (
    <div data-student-preview="live" className="@container max-w-3xl mx-auto px-3 @[520px]:px-6 py-3.5 @[520px]:py-6 space-y-4 min-w-0 overflow-x-hidden">
      <LiveFocusHeader
        kicker={courseLabel}
        title={title}
        actions={
          <>
            <LiveSaveChip label={t('liveClass.focus.savedAt', { time: formatJakartaTime24(new Date()) })} />
            <LiveConnectionButton offline={false} disabled />
            <LiveActivitiesButton onClick={() => setDrawerOpen(true)} />
          </>
        }
      />

      {currentGroup ? (
        <ActivityStepper
          steps={groups.map((group) => ({
            id: group.id,
            title: group.title,
            done: isActivityDone(group, answers, viewedOptionalIds),
          }))}
          activeIndex={safeIndex}
          onSelectStep={setActiveIndex}
          counterLabel={t('liveClass.focus.activityCounter', {
            current: Math.min(safeIndex + 1, Math.max(1, groups.length)),
            total: groups.length,
          })}
          navAriaLabel={t('liveClass.drawer.title')}
          getDotAriaLabel={(index, title) => t('liveClass.focus.dotAria', { index, title })}
          headerRight={
            classMinutes && classMinutes > 0 ? (
              <LiveTimePill
                label={t('liveClass.focus.timeRemaining', {
                  duration: formatRemainingDuration(classMinutes * 60_000, localeKey),
                })}
              />
            ) : undefined
          }
          footerLeft={
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('liveClass.focus.saveBtn')}</span>
            </button>
          }
          footerHint={
            <p className="text-[11px] text-[var(--text-ink-3)]">{t('liveClass.preview.saveDisabled')}</p>
          }
          prevLabel={t('liveClass.focus.prevBtn')}
          compactPrev
          nextLabel={t('liveClass.focus.nextBtn')}
          lastLabel={t('liveClass.focus.finishBtn')}
          onPrev={() => setActiveIndex((idx) => Math.max(0, idx - 1))}
          onNext={() => {
            if (isLast) setDrawerOpen(true);
            else setActiveIndex((idx) => Math.min(groups.length - 1, idx + 1));
          }}
        >
          <LiveActivityCard
            group={currentGroup}
            allElements={elements}
            answers={answers}
            onAnswerChange={(id, value) => setAnswers((prev) => ({ ...prev, [id]: value }))}
            readOnly={false}
            showPlannedTime={showPlannedTime}
            bookReference={bookReference}
            foldOpenById={foldOpenById}
            onToggleFold={toggleFold}
          />
        </ActivityStepper>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-8 text-center text-sm text-[var(--text-ink-3)]">
          {t('liveClass.lecturer.activitiesEmpty')}
        </div>
      )}

      <StudentKegiatanDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        groups={groups}
        answers={answers}
        viewedOptionalIds={viewedOptionalIds}
        activeIndex={safeIndex}
        onSelectActivity={setActiveIndex}
        showPlannedTime={showPlannedTime}
        teacherNote={teacherNote}
        doneRequired={progress.doneRequired}
        totalRequired={progress.totalRequired}
        remainingRequired={progress.remainingRequired}
        isSubmitted={false}
        submitting={false}
        overLengthBlocked={false}
        previewOnly
        onSubmitAll={() => undefined}
      />
    </div>
  );
};
