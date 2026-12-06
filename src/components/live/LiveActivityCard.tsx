import React from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { ActivityElement } from '../../types/lms';
import type { ActivityGroup } from '../../shared/activities';
import { READING_FOLD_DEFAULT_OPEN_TYPES, isElementRequired } from '../../shared/liveClassHelpers';
import { useI18n } from '../../i18n';
import { ActivityBody } from '../activities';
import { ActivityElementRenderer } from '../ActivityElementRenderer';
import { FocusFoldMaterials, hasFoldMaterials } from './FocusFoldMaterials';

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

const normTitle = (s?: string | null) =>
  (s ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/[\s·:–—-]+$/g, '').trim();

/** True when an element heading would only repeat the activity title or the attached file's own label. */
function titleRepeats(element: { title?: string; linkLabel?: string; mediaName?: string }, group: { title: string }): boolean {
  const own = normTitle(element.title);
  if (!own) return true;
  return own === normTitle(group.title) || own === normTitle(element.linkLabel) || own === normTitle(element.mediaName);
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
      {group.elements.map((element, elementIdx) => {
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
                ? 'space-y-3 min-w-0 border-t border-[var(--border-subtle)] pt-4 first:border-t-0 first:pt-0'
                : 'space-y-3 min-w-0'
            }
          >
            {multi && !titleRepeats(element, group) && (
              <h3 className="text-sm @[520px]:text-base font-semibold text-[var(--text-ink)] break-words min-w-0">
                {element.title}
              </h3>
            )}

            {/* Read-only material: show it directly, no fold to open. */}
            {!elementRequired && (
              <FocusFoldMaterials element={element} showSubtitles titleShownAbove={multi} bare />
            )}

            {/* Collapsible fold: "Petunjuk & materi" (only when it has something the title does not already say) */}
            {elementRequired && hasFoldMaterials(element, true, multi) && (
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => onToggleFold(element)}
                  aria-expanded={foldOpen}
                  className="w-full min-h-[40px] flex items-center justify-between gap-2 text-left text-xs @[520px]:text-sm font-semibold text-[var(--text-ink-2)]"
                >
                  <span>{t('liveClass.focus.instructionsFold')}</span>
                  {foldOpen ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
                  )}
                </button>

                {foldOpen && <FocusFoldMaterials element={element} showSubtitles titleShownAbove={multi} />}
              </div>
            )}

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
              // One note per run of read-only items, not after every file/image.
              (group.elements[elementIdx + 1] === undefined || isElementRequired(group.elements[elementIdx + 1])) && (
              <p className="flex items-center gap-1.5 text-xs text-[var(--text-ink-3)]">
                <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {t('liveClass.focus.materialOnlyNote')}
              </p>
              )
            )}
          </section>
        );
      })}
    </ActivityBody>
  );
};
