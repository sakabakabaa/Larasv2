import React, { useEffect, useState } from 'react';
import { ArrowUpDown, ListFilter, Search, Users, X } from 'lucide-react';
import { useT, type TKey } from '../../i18n';
import type { ClassSection } from '../../data/api/types';
import type { GradingQueueFilter, GradingQueueSort } from '../../shared/gradingRules';
import type { PenilaianSortKey, SectionSelection } from '../../shared/penilaianSort';
import type { RosterCounts } from '../../shared/rosterView';
import { ClassFilterSelect, useClassSelectionLabel } from '../course/ClassFilterSelect';
import { Select } from '../ui/controls';

interface RailOption<V extends string> {
  value: V;
  labelKey: TKey;
  shortKey: TKey;
}

export const STUDIO_SORT_OPTIONS: Array<RailOption<PenilaianSortKey>> = [
  { value: 'name-asc', labelKey: 'sections.sort.nameAsc', shortKey: 'gradingStudio.rail.sortShort.nameAsc' },
  { value: 'name-desc', labelKey: 'sections.sort.nameDesc', shortKey: 'gradingStudio.rail.sortShort.nameDesc' },
  { value: 'nim-asc', labelKey: 'sections.sort.nimAsc', shortKey: 'gradingStudio.rail.sortShort.nimAsc' },
  { value: 'score-desc', labelKey: 'sections.sort.scoreDesc', shortKey: 'gradingStudio.rail.sortShort.scoreDesc' },
  { value: 'score-asc', labelKey: 'sections.sort.scoreAsc', shortKey: 'gradingStudio.rail.sortShort.scoreAsc' },
  { value: 'newest', labelKey: 'gradingQueue.sort.newest', shortKey: 'gradingStudio.rail.sortShort.newest' },
];

export const STUDIO_STATUS_OPTIONS: Array<RailOption<GradingQueueFilter>> = [
  { value: 'all', labelKey: 'gradingQueue.filter.all', shortKey: 'gradingQueue.filter.all' },
  { value: 'needs_grading', labelKey: 'tugas.group.needsGrading', shortKey: 'tugas.group.needsGrading' },
  { value: 'draft', labelKey: 'gradingInspector.status.draft', shortKey: 'gradingInspector.status.draft' },
  { value: 'published', labelKey: 'gradingInspector.status.published', shortKey: 'gradingInspector.status.published' },
  { value: 'pending_ai', labelKey: 'gradingQueue.filter.pendingAi', shortKey: 'gradingStudio.rail.filterShort.pendingAi' },
  { value: 'ready_to_approve', labelKey: 'gradingQueue.filter.readyToApprove', shortKey: 'gradingStudio.rail.filterShort.ready' },
  { value: 'graded', labelKey: 'gradingQueue.filter.graded', shortKey: 'gradingQueue.filter.graded' },
  { value: 'late', labelKey: 'gradingQueue.filter.late', shortKey: 'gradingQueue.filter.late' },
  { value: 'not_submitted', labelKey: 'gradingQueue.filter.notSubmitted', shortKey: 'gradingStudio.rail.filterShort.notSubmitted' },
];

/**
 * A compact select face (icon + short label) with the real native <select>
 * stretched invisibly over it. The collapsed control stays short while the
 * popup list shows the full, untruncated option labels.
 */
const RailSelectFace: React.FC<{
  icon: React.ReactNode;
  text: string;
  title: string;
  className?: string;
  children: React.ReactNode;
}> = ({ icon, text, title, className = '', children }) => (
  <div
    title={title}
    className={`relative min-w-0 h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--border-strong)] transition-colors focus-within:ring-2 focus-within:ring-[var(--brand-action)]/35 ${className}`}
  >
    <span className="pointer-events-none absolute inset-0 flex items-center gap-1 pl-1.5 pr-1.5">
      <span className="shrink-0 text-[var(--text-ink-3)] [&>svg]:w-3 [&>svg]:h-3" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 truncate text-[10.5px] font-medium leading-none">{text}</span>
    </span>
    {children}
  </div>
);

const OVERLAY_SELECT =
  'absolute inset-0 w-full h-full opacity-0 cursor-pointer bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs';

interface ParticipantRailFiltersProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  hasClasses: boolean;
  /** False while the classes load: the filter row keeps its place but stays hidden, so its boxes do not move. */
  ready: boolean;
  classValue: SectionSelection;
  onClassChange: (value: SectionSelection) => void;
  sections: readonly ClassSection[];
  classCounts: RosterCounts;
  statusValue: GradingQueueFilter;
  onStatusChange: (value: GradingQueueFilter) => void;
  sortValue: GradingQueueSort;
  onSortChange: (value: GradingQueueSort) => void;
}

/**
 * Participant rail filter header: search on its own row, then one row with
 * class (only when the course has classes), status and sort.
 */
export const ParticipantRailFilters: React.FC<ParticipantRailFiltersProps> = ({
  searchQuery,
  onSearchChange,
  hasClasses,
  ready,
  classValue,
  onClassChange,
  sections,
  classCounts,
  statusValue,
  onStatusChange,
  sortValue,
  onSortChange,
}) => {
  const t = useT();
  // Only for the first load; switching course later must not make the row disappear
  const [shown, setShown] = useState(ready);
  useEffect(() => {
    if (ready) setShown(true);
  }, [ready]);
  const classLabel = useClassSelectionLabel(sections);
  const classShort =
    classValue === 'all'
      ? t('sections.all')
      : classValue === 'unassigned'
      ? t('gradingStudio.rail.noClass')
      : classLabel(classValue);
  const statusOpt = STUDIO_STATUS_OPTIONS.find((o) => o.value === statusValue);
  const sortOpt = STUDIO_SORT_OPTIONS.find((o) => o.value === sortValue);

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search
          className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t('gradingQueue.searchPlaceholder')}
          aria-label={t('gradingQueue.searchPlaceholder')}
          className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/30"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label={t('gradingQueue.clearSearch')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className={`flex items-center gap-1.5 ${shown ? '' : 'invisible'}`}>
        {hasClasses && (
          <RailSelectFace
            icon={<Users />}
            text={classShort}
            title={`${t('sections.filterLabel')}: ${classLabel(classValue)}`}
            className="flex-[0.95_1_0]"
          >
            <ClassFilterSelect
              value={classValue}
              onChange={onClassChange}
              sections={sections}
              counts={classCounts}
              className={OVERLAY_SELECT}
            />
          </RailSelectFace>
        )}

        <RailSelectFace
          icon={<ListFilter />}
          text={statusOpt ? t(statusOpt.shortKey) : ''}
          title={`${t('gradingQueue.filterStatusAria')}: ${statusOpt ? t(statusOpt.labelKey) : ''}`}
          className="flex-[1.1_1_0]"
        >
          <Select
            aria-label={t('gradingQueue.filterStatusAria')}
            value={statusValue}
            onChange={(e) => onStatusChange(e.target.value as GradingQueueFilter)}
            className={OVERLAY_SELECT}
          >
            {STUDIO_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {t(opt.labelKey)}
              </option>
            ))}
          </Select>
        </RailSelectFace>

        <RailSelectFace
          icon={<ArrowUpDown />}
          text={sortOpt ? t(sortOpt.shortKey) : ''}
          title={`${t('gradingQueue.sortAria')}: ${sortOpt ? t(sortOpt.labelKey) : ''}`}
          className="flex-[1.15_1_0]"
        >
          <Select
            aria-label={t('gradingQueue.sortAria')}
            value={sortValue}
            onChange={(e) => onSortChange(e.target.value as GradingQueueSort)}
            className={OVERLAY_SELECT}
          >
            {STUDIO_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {t(opt.labelKey)}
              </option>
            ))}
          </Select>
        </RailSelectFace>
      </div>
    </div>
  );
};
