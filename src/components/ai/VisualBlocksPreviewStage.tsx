import React, { useMemo, useState } from 'react';
import { CheckCircle2, Eye, RotateCcw } from 'lucide-react';
import type { ActivityElement, ActivityMeta } from '../../types/lms';
import { groupIntoActivities } from '../../shared/activities';
import { VisualBlocksRenderer } from '../VisualBlocksRenderer';
import { useI18n } from '../../i18n';

interface VisualBlocksPreviewStageProps {
  elements: ActivityElement[];
  activities?: ActivityMeta[];
  courseId?: string;
  compact?: boolean;
}

export const VisualBlocksPreviewStage: React.FC<VisualBlocksPreviewStageProps> = ({
  elements,
  activities,
  courseId,
  compact = false,
}) => {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [showResults, setShowResults] = useState(false);
  const [activeGroupIdx, setActiveGroupIdx] = useState(0);

  const groups = useMemo(
    () => groupIntoActivities(elements, activities, { legacy: 'single' }),
    [elements, activities]
  );

  const safeGroupIdx = activeGroupIdx < groups.length ? activeGroupIdx : 0;
  const activeGroup = groups[safeGroupIdx];
  const visibleElements = groups.length > 1 && activeGroup ? activeGroup.elements : elements;

  const totalPoints = useMemo(
    () => elements.reduce((sum, el) => sum + (el.points ?? 0), 0),
    [elements]
  );
  const totalMinutes = useMemo(
    () => elements.reduce((sum, el) => sum + (el.plannedMinutes ?? 0), 0),
    [elements]
  );

  const hasInteractiveQuestions = useMemo(
    () =>
      elements.some((el) =>
        [
          'mcq',
          'multi_select',
          'gap_fill',
          'sort_list',
          'pair_match',
          'categorize',
          'hotspot',
          'short_answer',
        ].includes(el.type)
      ),
    [elements]
  );

  const handleReset = () => {
    setAnswers({});
    setShowResults(false);
  };

  if (elements.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--text-ink-3)]">
        {t('aiStudio.visualBuilder.emptyPreview')}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden">
      {/* Sandbox toolbar */}
      <div className="px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-[11px] text-[var(--text-ink-2)]">
          <Eye className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
          <span className="font-semibold text-[var(--text-ink)]">
            {t('aiStudio.visualBuilder.sandboxLabel')}
          </span>
          <span className="text-[var(--text-ink-3)] font-mono-tabular">
            {elements.length} {isEn ? 'blocks' : 'blok'}
            {totalPoints > 0 ? ` · ${totalPoints} ${isEn ? 'pts' : 'poin'}` : ''}
            {totalMinutes > 0 ? ` · ~${totalMinutes} ${isEn ? 'min' : 'mnt'}` : ''}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {hasInteractiveQuestions && (
            <button
              type="button"
              onClick={() => setShowResults((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                showResults
                  ? 'bg-[var(--brand-action)] text-white'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              <span>
                {showResults
                  ? t('aiStudio.visualBuilder.hideAnswers')
                  : t('aiStudio.visualBuilder.checkAnswers')}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>{t('aiStudio.visualBuilder.resetPreview')}</span>
          </button>
        </div>
      </div>

      {/* Multi-part activity tabs when multiple parts exist */}
      {groups.length > 1 && (
        <div className="px-3 pt-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-1 overflow-x-auto">
          {groups.map((grp, idx) => {
            const active = idx === safeGroupIdx;
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => setActiveGroupIdx(idx)}
                className={`px-2.5 py-1.5 text-[11px] font-semibold border-b-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[var(--brand-action)] text-[var(--brand-text)]'
                    : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {idx + 1}. {grp.title || `${isEn ? 'Part' : 'Bagian'} ${idx + 1}`} ({grp.elements.length})
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Student-View Renderer */}
      <div
        className={`p-3.5 sm:p-4 overflow-y-auto ${
          compact ? 'max-h-[420px]' : 'max-h-none'
        }`}
      >
        <VisualBlocksRenderer
          elements={visibleElements}
          courseId={courseId}
          answers={answers}
          onAnswerChange={(elementId, val) =>
            setAnswers((prev) => ({ ...prev, [elementId]: val }))
          }
          showResults={showResults}
          previewMode={true}
        />
      </div>
    </div>
  );
};
