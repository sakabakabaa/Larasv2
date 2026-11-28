import React, { useCallback, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download } from 'lucide-react';
import type { ActivityElement, ActivityMeta, Attachment } from '../../types/lms';
import {
  groupIntoActivities,
  readSavedLessonStep,
  shouldShowLessonStepper,
  writeSavedLessonStep,
} from '../../shared/activities';
import { downloadTextFile } from '../../utils/formatters';
import { useI18n } from '../../i18n';
import { VisualBlocksRenderer } from '../VisualBlocksRenderer';
import { ActivityBody } from './ActivityBody';
import { ActivityStepper } from './ActivityStepper';

function storageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface LessonReaderData {
  id: string;
  title: string;
  week: number;
  topic: string;
  duration: string;
  elements?: ActivityElement[];
  activities?: ActivityMeta[] | null;
  attachments: Attachment[];
  contentBlocks: string[];
  slides?: { title: string; points: string[] }[];
  completed: boolean;
  studentsCompletedCount: number;
}

interface LessonReaderProps {
  lesson: LessonReaderData;
  role: string;
  /** Scopes the remembered step per viewer in this browser. */
  viewerId?: string;
  /** Back button for the real page; omitted in the Builder preview. */
  backSlot?: React.ReactNode;
  /** Extra header action (e.g. "Edit in Visual Builder" for lecturers). */
  headerAction?: React.ReactNode;
  onToggleComplete: () => void;
  /** Builder preview: same layout, but no persistence, no scrolling, and completion is disabled. */
  preview?: boolean;
}

/**
 * The student lesson reader. Used by the dedicated lesson page and by the Builder preview so
 * both always render exactly the same thing.
 */
export const LessonReader: React.FC<LessonReaderProps> = ({
  lesson,
  role,
  viewerId,
  backSlot,
  headerAction,
  onToggleComplete,
  preview = false,
}) => {
  const { t } = useI18n();

  const hasElements = Boolean(lesson.elements && lesson.elements.length > 0);
  const groups = useMemo(
    () =>
      hasElements
        ? groupIntoActivities(lesson.elements ?? [], lesson.activities, { legacy: 'single' })
        : [],
    [hasElements, lesson.elements, lesson.activities]
  );
  const showStepper = hasElements && shouldShowLessonStepper(groups);

  const [activeIndex, setActiveIndexState] = useState(() =>
    showStepper && !preview ? readSavedLessonStep(storageOrNull(), lesson.id, groups.length, viewerId) : 0
  );
  // Quiz answers inside a lesson are not saved to the server, but must survive moving between steps.
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const downloadsRef = useRef<HTMLDivElement | null>(null);

  const safeIndex = Math.min(Math.max(activeIndex, 0), Math.max(0, groups.length - 1));
  const isLast = !showStepper || safeIndex >= groups.length - 1;
  const currentGroup = groups[safeIndex];
  const attachments = lesson.attachments ?? [];
  const showDownloads = attachments.length > 0 && (!showStepper || isLast);

  const setActiveIndex = useCallback(
    (next: number) => {
      const clamped = Math.min(Math.max(next, 0), Math.max(0, groups.length - 1));
      setActiveIndexState(clamped);
      if (!preview) {
        writeSavedLessonStep(storageOrNull(), lesson.id, clamped, viewerId);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [groups.length, lesson.id, preview, viewerId]
  );

  const handleAnswerChange = useCallback((elementId: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [elementId]: value }));
  }, []);

  const jumpToDownloads = () => {
    setActiveIndex(groups.length - 1);
    window.setTimeout(() => {
      downloadsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  };

  const downloadsBlock = showDownloads ? (
    <div ref={downloadsRef} className="pt-2 space-y-2">
      <p className="text-xs font-bold text-[var(--text-ink-3)]">{t('courseOv.downloads')}</p>
      {attachments.map((att) => (
        <button
          key={att.id}
          type="button"
          onClick={() => downloadTextFile(att.name, att.content)}
          className="w-full min-h-[44px] px-3.5 @[520px]:px-4 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/45 text-xs flex items-center justify-between gap-3 text-left transition-colors"
        >
          <span className="font-semibold text-[var(--text-ink)] break-words min-w-0">{att.name}</span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--brand-text)] shrink-0">
            {att.size} <Download className="w-3.5 h-3.5" />
          </span>
        </button>
      ))}
    </div>
  ) : null;

  const completeControl =
    role === 'mahasiswa' ? (
      <button
        type="button"
        onClick={onToggleComplete}
        disabled={preview}
        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
          lesson.completed
            ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
            : 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]'
        }`}
      >
        <CheckCircle2 className="w-4 h-4" />
        <span>{lesson.completed ? t('courseOv.completed') : t('courseOv.markAsComplete')}</span>
      </button>
    ) : (
      <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
        {t('courseOv.studentsCompleted', { count: lesson.studentsCompletedCount })}
      </span>
    );

  const legacyContent = (
    <>
      {lesson.contentBlocks.map((block, i) => (
        <p key={i}>{block}</p>
      ))}

      {lesson.slides && lesson.slides.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <p className="text-xs font-bold text-[var(--text-ink-3)]">{t('courseOv.slideHighlights')}</p>
          {lesson.slides.map((sl, idx) => (
            <div
              key={idx}
              className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
            >
              <p className="font-bold text-[var(--text-ink)] text-xs">{sl.title}</p>
              <ul className="mt-1.5 list-disc list-inside text-xs text-[var(--text-ink-2)] space-y-1">
                {sl.points.map((pt, j) => (
                  <li key={j}>{pt}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </>
  );

  return (
    <div data-lesson-page="" className="@container max-w-4xl mx-auto px-3 @[520px]:px-6 py-3.5 @[520px]:py-6 space-y-4 min-w-0 overflow-x-hidden">
      {backSlot}

      <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl px-4 @[520px]:px-5 py-4 flex flex-wrap items-start justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--brand-text)] break-words">
            {t('courseOv.lessonMeta', {
              week: lesson.week,
              topic: lesson.topic,
              duration: lesson.duration,
            })}
          </p>
          <h1 className="text-lg @[520px]:text-2xl font-bold text-[var(--text-ink)] mt-1 break-words">
            {lesson.title}
          </h1>
        </div>
        {headerAction}
      </header>

      {showStepper && currentGroup ? (
        <ActivityStepper
          steps={groups.map((group) => ({ id: group.id, title: group.title }))}
          activeIndex={safeIndex}
          onSelectStep={setActiveIndex}
          counterLabel={t('lesson.stepper.stepCounter', {
            current: safeIndex + 1,
            total: groups.length,
          })}
          navAriaLabel={t('lesson.stepper.navAria')}
          getDotAriaLabel={(index, title) => t('lesson.stepper.dotAria', { index, title })}
          headerRight={
            attachments.length > 0 && !isLast ? (
              <button
                type="button"
                onClick={jumpToDownloads}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-text)] hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                {t('lesson.stepper.downloadsJump', { count: attachments.length })}
              </button>
            ) : undefined
          }
          prevLabel={t('lesson.stepper.prevBtn')}
          nextLabel={t('lesson.stepper.nextBtn')}
          hideNextOnLast
          onPrev={() => setActiveIndex(safeIndex - 1)}
          onNext={() => setActiveIndex(safeIndex + 1)}
          footerLeft={isLast || role !== 'mahasiswa' ? completeControl : undefined}
        >
          <ActivityBody group={currentGroup} showRequiredPill={false}>
            <VisualBlocksRenderer
              elements={currentGroup.elements}
              answers={answers}
              onAnswerChange={handleAnswerChange}
            />
          </ActivityBody>
          {downloadsBlock}
        </ActivityStepper>
      ) : (
        <article className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-3.5 @[520px]:p-6 space-y-5 text-sm text-[var(--text-ink-2)] leading-relaxed min-w-0">
          {hasElements ? <VisualBlocksRenderer elements={lesson.elements ?? []} /> : legacyContent}
          {downloadsBlock}
          <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
            {completeControl}
          </div>
        </article>
      )}
    </div>
  );
};
