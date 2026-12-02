import React from 'react';
import { Users } from 'lucide-react';
import { useT } from '../../i18n';
import type { SectionSelection } from '../../shared/penilaianSort';
import { Select } from '../ui/controls';

interface ClassScopeControlProps {
  sections: ReadonlyArray<{ id: string; name: string }>;
  counts: { total: number; unassigned: number; bySectionId: Record<string, number> };
  value: SectionSelection;
  onChange: (next: SectionSelection) => void;
  /** False while the course's classes are still loading (renders a stable placeholder). */
  ready: boolean;
  /** Tighter sizing for the 48px expanded-mode top bar. */
  compact?: boolean;
}

/**
 * The one class (kelas) scope control for Penilaian. Same component in the page and in
 * expanded mode so the lecturer always finds it in the same, labelled place.
 * Wide screens get a labelled segmented control, narrow ones a select.
 */
export const ClassScopeControl: React.FC<ClassScopeControlProps> = ({
  sections,
  counts,
  value,
  onChange,
  ready,
  compact = false,
}) => {
  const t = useT();
  const h = compact ? 'h-8' : 'h-9';

  if (!ready) {
    return (
      <div
        aria-hidden="true"
        className={`inline-flex items-center gap-1 px-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${h}`}
      >
        <div className="h-5 w-14 rounded-lg bg-[var(--bg-surface-2)] animate-pulse" />
        <div className="h-5 w-11 rounded-lg bg-[var(--bg-surface-3)] animate-pulse" />
        <div className="h-5 w-11 rounded-lg bg-[var(--bg-surface-3)] animate-pulse" />
      </div>
    );
  }
  if (sections.length === 0) return null;

  const options: Array<{ id: SectionSelection; label: string; count: number }> = [
    { id: 'all', label: t('penilaian.classAll'), count: counts.total },
    ...sections.map((s) => ({ id: s.id as SectionSelection, label: s.name, count: counts.bySectionId[s.id] ?? 0 })),
    ...(counts.unassigned > 0
      ? [{ id: 'unassigned' as SectionSelection, label: t('penilaian.classUnassigned'), count: counts.unassigned }]
      : []),
  ];

  return (
    <div className="inline-flex items-center gap-2 shrink-0">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink-2)]">
        <Users className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
        <span className={compact ? 'hidden xl:inline' : ''}>{t('penilaian.classLabel')}</span>
      </span>

      {/* Narrow screens: one select */}
      <Select
        aria-label={t('penilaian.classLabel')}
        value={value}
        onChange={(e) => onChange(e.target.value as SectionSelection)}
        className={`md:hidden ${h} px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]`}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label} ({o.count})
          </option>
        ))}
      </Select>

      {/* Wide screens: segmented control */}
      <div
        role="group"
        aria-label={t('penilaian.classLabel')}
        className={`hidden md:inline-flex items-center p-0.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${h}`}
      >
        {options.map((o) => {
          const active = value === o.id;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => onChange(o.id)}
              aria-pressed={active}
              className={`h-full px-3 rounded-[10px] text-xs transition-colors ${
                active
                  ? 'bg-[var(--brand-action)] text-white font-semibold'
                  : 'text-[var(--text-ink-2)] font-medium hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              {o.label}
              <span className={`ml-1 tabular-nums ${active ? 'text-white/80' : 'text-[var(--text-ink-3)]'}`}>
                {o.count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
