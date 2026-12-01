import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpenCheck, CheckCircle2, ChevronDown, ChevronUp, Download, Maximize2, Minimize2, NotebookPen, Save } from 'lucide-react';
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
  objectives?: string[];
  lecturerNotes?: string;
  outcomeCodes?: string[];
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
  /** Lecturer-only save callback for unified Rencana Ajar fields on this lesson. */
  onSavePlanMeta?: (patch: { objectives: string[]; lecturerNotes: string; outcomeCodes: string[] }) => Promise<void>;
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
  onSavePlanMeta,
  preview = false,
}) => {
  const { t } = useI18n();
  const isStaff = role === 'dosen' || role === 'admin';
  const [presentMode, setPresentMode] = useState(false);
  const [planDrawerOpen, setPlanDrawerOpen] = useState(false);
  const [objectivesDraft, setObjectivesDraft] = useState((lesson.objectives ?? []).join('\n'));
  const [lecturerNotesDraft, setLecturerNotesDraft] = useState(lesson.lecturerNotes ?? '');
  const [outcomesDraft, setOutcomesDraft] = useState((lesson.outcomeCodes ?? []).join(', '));
  const [savingMeta, setSavingMeta] = useState(false);

  useEffect(() => {
    setObjectivesDraft((lesson.objectives ?? []).join('\n'));
    setLecturerNotesDraft(lesson.lecturerNotes ?? '');
    setOutcomesDraft((lesson.outcomeCodes ?? []).join(', '));
  }, [lesson.id, lesson.objectives, lesson.lecturerNotes, lesson.outcomeCodes]);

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

  useEffect(() => {
    if (!presentMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresentMode(false);
      else if (showStepper && e.key === 'ArrowRight') setActiveIndex(safeIndex + 1);
      else if (showStepper && e.key === 'ArrowLeft') setActiveIndex(safeIndex - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentMode, showStepper, safeIndex, setActiveIndex]);

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePlanMeta) return;
    setSavingMeta(true);
    try {
      await onSavePlanMeta({
        objectives: objectivesDraft.split('\n').map((s) => s.trim()).filter(Boolean),
        lecturerNotes: lecturerNotesDraft.trim(),
        outcomeCodes: outcomesDraft.split(',').map((s) => s.trim()).filter(Boolean),
      });
    } finally {
      setSavingMeta(false);
    }
  };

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

  const visibleObjectives = lesson.objectives ?? [];

  return (
    <div
      data-lesson-page=""
      className={
        presentMode
          ? 'fixed inset-0 z-50 bg-[var(--bg-canvas)] overflow-y-auto px-6 sm:px-12 py-6 space-y-5'
          : '@container max-w-4xl mx-auto px-3 @[520px]:px-6 py-3.5 @[520px]:py-6 space-y-4 min-w-0 overflow-x-hidden'
      }
    >
      {!presentMode && backSlot}

      <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl px-4 @[520px]:px-5 py-4 flex flex-wrap items-start justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--brand-text)] break-words">
            {t('courseOv.lessonMeta', {
              week: lesson.week,
              topic: lesson.topic,
              duration: lesson.duration,
            })}
          </p>
          <h1 className={`${presentMode ? 'text-2xl sm:text-3xl' : 'text-lg @[520px]:text-2xl'} font-bold text-[var(--text-ink)] mt-1 break-words`}>
            {lesson.title}
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isStaff && !preview && (
            <button
              type="button"
              onClick={() => setPresentMode((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] text-xs font-semibold hover:bg-[var(--bg-surface-3)] transition-colors whitespace-nowrap"
            >
              {presentMode ? <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" /> : <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{presentMode ? t('lessonPlanMeta.exitPresent') : t('lessonPlanMeta.present')}</span>
            </button>
          )}
          {!presentMode && headerAction}
        </div>
      </header>

      {visibleObjectives.length > 0 && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl px-4 @[520px]:px-5 py-3.5 space-y-1.5">
          <p className="text-xs font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
            <BookOpenCheck className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
            <span>{t('lessonPlanMeta.whatYouWillLearn')}</span>
          </p>
          <ul className="list-disc pl-5 text-xs text-[var(--text-ink-2)] space-y-1">
            {visibleObjectives.map((obj, idx) => (
              <li key={idx}>{obj}</li>
            ))}
          </ul>
        </section>
      )}

      {isStaff && !preview && !presentMode && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setPlanDrawerOpen((v) => !v)}
            className="w-full px-4 @[520px]:px-5 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]/60 transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <NotebookPen className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
              <span>{t('lessonPlanMeta.drawerTitle')}</span>
            </span>
            {planDrawerOpen ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
          </button>
          {planDrawerOpen && (
            <form onSubmit={handleSaveMeta} className="px-4 @[520px]:px-5 pb-4 pt-2 border-t border-[var(--border-subtle)] space-y-3 text-xs">
              <div>
                <label className="block font-medium text-[var(--text-ink-2)] mb-1">
                  {t('lessonPlanMeta.objectivesLabel')}
                </label>
                <textarea
                  rows={2}
                  value={objectivesDraft}
                  onChange={(e) => setObjectivesDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-ink-2)] mb-1">
                  {t('lessonPlanMeta.notesLabel')}
                </label>
                <textarea
                  rows={3}
                  value={lecturerNotesDraft}
                  onChange={(e) => setLecturerNotesDraft(e.target.value)}
                  placeholder={t('lessonPlanMeta.notesPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-ink-2)] mb-1">
                  {t('lessonPlanMeta.outcomesLabel')}
                </label>
                <input
                  type="text"
                  value={outcomesDraft}
                  onChange={(e) => setOutcomesDraft(e.target.value)}
                  placeholder={t('lessonPlanMeta.outcomesPlaceholder')}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-tabular text-[var(--text-ink)]"
                />
              </div>
              {onSavePlanMeta && (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingMeta}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold btn-brand disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{savingMeta ? t('lessonPlanMeta.saving') : t('lessonPlanMeta.save')}</span>
                  </button>
                </div>
              )}
            </form>
          )}
        </section>
      )}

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
