import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ActivityElement } from '../../types/lms';
import type { ActivityGroup } from '../../shared/activities';
import { READING_FOLD_DEFAULT_OPEN_TYPES, isElementRequired } from '../../shared/liveClassHelpers';
import { useI18n } from '../../i18n';
import { ActivityBody } from '../activities';
import { ActivityElementRenderer } from '../ActivityElementRenderer';
import { FocusFoldMaterials } from './FocusFoldMaterials';

interface LiveActivityCardProps {
  group: ActivityGroup;
  /** Full element list of the session, used only for the element numbering. */
  allElements: ActivityElement[];
  answers: Record<string, unknown>;
  onAnswerChange: (elementId: string, value: unknown) => void;
  readOnly: boolean;
  showPlannedTime: boolean;
  bookReference?: string;
  foldOpenById: Record<string, boolean>;
  onToggleFold: (element: ActivityElement) => void;
}

/**
 * The body of one student step: the activity header plus its elements stacked in order.
 * Shared by the real student live class and the Builder preview.
 */
export const LiveActivityCard: React.FC<LiveActivityCardProps> = ({
  group,
  allElements,
  answers,
  onAnswerChange,
  readOnly,
  showPlannedTime,
  bookReference,
  foldOpenById,
  onToggleFold,
}) => {
  const { t } = useI18n();
  const multi = group.elements.length > 1;

  return (
    <ActivityBody group={group} showPlannedTime={showPlannedTime} bookReference={bookReference}>
      {group.elements.map((element) => {
        const elementRequired = isElementRequired(element);
        const foldOpen =
          foldOpenById[element.id] ?? READING_FOLD_DEFAULT_OPEN_TYPES.has(element.type);
        const globalIndex = allElements.findIndex((el) => el.id === element.id);

        return (
          <section
            key={element.id}
            data-activity-element={element.id}
            className={
              multi
                ? 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40 p-3 @[520px]:p-4 space-y-3 min-w-0'
                : 'space-y-3 min-w-0'
            }
          >
            {multi && (
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h3 className="text-sm @[520px]:text-base font-semibold text-[var(--text-ink)] break-words">
                  {element.title}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                    elementRequired
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                  }`}
                >
                  {t(elementRequired ? 'liveClass.focus.requiredPill' : 'liveClass.focus.optionalPill')}
                </span>
              </div>
            )}

            {/* Collapsible fold: "Petunjuk & materi" */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 @[520px]:px-4 py-3 min-w-0">
              <button
                type="button"
                onClick={() => onToggleFold(element)}
                aria-expanded={foldOpen}
                className="w-full min-h-[36px] flex items-center justify-between gap-2 text-left text-xs @[520px]:text-sm font-semibold text-[var(--text-ink)]"
              >
                <span>{t('liveClass.focus.instructionsFold')}</span>
                {foldOpen ? (
                  <ChevronUp className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
                )}
              </button>

              {foldOpen && <FocusFoldMaterials element={element} showSubtitles />}
            </div>

            {/* Answer area below */}
            {elementRequired ? (
              <div className="space-y-2">
                <ActivityElementRenderer
                  element={element}
                  index={globalIndex >= 0 ? globalIndex : 0}
                  value={answers[element.id]}
                  onChange={(val) => onAnswerChange(element.id, val)}
                  readOnly={readOnly}
                  showResults={false}
                  focusMode
                  activityShowIndonesianSubtitle
                />
              </div>
            ) : (
              <p className="text-xs text-[var(--text-ink-3)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2.5">
                {t('liveClass.focus.materialOnlyNote')}
              </p>
            )}
          </section>
        );
      })}
    </ActivityBody>
  );
};
