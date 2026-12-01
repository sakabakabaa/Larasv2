import React from 'react';
import { useT } from '../../i18n';
import type { ClassSection } from '../../data/api/types';
import type { SectionSelection } from '../../shared/penilaianSort';
import type { RosterCounts } from '../../shared/rosterView';
import { Select } from '../ui/controls';

/** Display label for a class selection: All, Unassigned or `Class A`. */
export function useClassSelectionLabel(sections: readonly ClassSection[]) {
  const t = useT();
  return (selection: SectionSelection): string => {
    if (selection === 'all') return t('sections.all');
    if (selection === 'unassigned') return t('sections.unassigned');
    const name = sections.find((sec) => sec.id === selection)?.name ?? '';
    return t('sections.label', { name });
  };
}

/**
 * Class filter: All, Unassigned and each class, with counts. Render it only when
 * the course has at least one class.
 */
export const ClassFilterSelect: React.FC<{
  value: SectionSelection;
  onChange: (value: SectionSelection) => void;
  sections: readonly ClassSection[];
  counts: RosterCounts;
  className?: string;
}> = ({ value, onChange, sections, counts, className }) => {
  const t = useT();
  const withCount = (label: string, count: number) =>
    t('sections.optionWithCount', { label, count });
  return (
    <Select
      aria-label={t('sections.filterLabel')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={className}
    >
      <option value="all">{withCount(t('sections.all'), counts.all)}</option>
      <option value="unassigned">{withCount(t('sections.unassigned'), counts.unassigned)}</option>
      {sections.map((sec) => (
        <option key={sec.id} value={sec.id}>
          {withCount(t('sections.label', { name: sec.name }), counts.bySection[sec.id] ?? 0)}
        </option>
      ))}
    </Select>
  );
};
