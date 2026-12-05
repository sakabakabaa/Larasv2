import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Circle } from 'lucide-react';
import { ActivityElement } from '../types/lms';
import { groupElementsIntoRows } from '../data/builderCatalog';
import { ActivityElementRenderer } from './ActivityElementRenderer';
import { useT } from '../i18n';

export interface QuestionBlockMeta {
  questionNumber: number;
  required: boolean;
  answered: boolean;
  error?: string;
}

interface VisualBlocksRendererProps {
  elements: ActivityElement[];
  courseId?: string;
  readOnly?: boolean;
  showResults?: boolean;
  answers?: Record<string, unknown>;
  onAnswerChange?: (elementId: string, val: unknown) => void;
  questionMetaById?: Record<string, QuestionBlockMeta>;
  /** When true (lecturer Student preview), shows Question N labels without Answered/Unanswered badges. */
  previewMode?: boolean;
}

export const VisualBlocksRenderer: React.FC<VisualBlocksRendererProps> = ({
  elements,
  courseId,
  readOnly = false,
  showResults = false,
  answers,
  onAnswerChange,
  questionMetaById,
  previewMode = false,
}) => {
  const t = useT();
  const [localAnswers, setLocalAnswers] = useState<Record<string, unknown>>({});
  const effectiveAnswers = answers ?? localAnswers;

  const handleChange = (elementId: string, val: unknown) => {
    if (onAnswerChange) {
      onAnswerChange(elementId, val);
    } else {
      setLocalAnswers((prev) => ({ ...prev, [elementId]: val }));
    }
  };

  const rows = groupElementsIntoRows(elements);

  return (
    <div className="@container space-y-4 min-w-0 max-w-full">
      {rows.map((row) => (
        <div
          key={row.id}
          className={
            row.isTwoCol
              ? 'grid grid-cols-1 @[600px]:grid-cols-2 gap-4 items-stretch'
              : 'grid grid-cols-1 gap-4'
          }
        >
          {row.items.map(({ element, index }) => {
            const meta = questionMetaById?.[element.id];
            return (
              <div
                key={element.id}
                data-element-id={element.id}
                className={`min-w-0 flex flex-col gap-1.5 scroll-mt-24 ${
                  meta?.error
                    ? 'p-1.5 -m-1.5 rounded-2xl ring-2 ring-[var(--semantic-danger)]/55 bg-[var(--semantic-danger-tint)]/35'
                    : ''
                }`}
              >
                {meta && (
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold font-mono-tabular text-[var(--text-ink-3)] uppercase tracking-wide">
                      {t('assignmentDetail.interactive.questionLabel', { number: meta.questionNumber })}
                    </span>
                    {!previewMode &&
                      (meta.error ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--semantic-danger)]">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          {t('assignmentDetail.interactive.statusUnanswered')}
                        </span>
                      ) : meta.answered ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--semantic-success)]">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          {t('assignmentDetail.interactive.statusAnswered')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-ink-3)]">
                          <Circle className="w-3 h-3 shrink-0" aria-hidden="true" />
                          {t('assignmentDetail.interactive.statusUnanswered')}
                        </span>
                      ))}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <ActivityElementRenderer
                    element={element}
                    index={index}
                    courseId={courseId}
                    value={effectiveAnswers[element.id]}
                    onChange={(val) => handleChange(element.id, val)}
                    readOnly={readOnly}
                    showResults={showResults}
                  />
                </div>

                {meta?.error && (
                  <p
                    role="alert"
                    className="px-2 py-1 text-xs font-medium text-[var(--semantic-danger)] flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{meta.error}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};
