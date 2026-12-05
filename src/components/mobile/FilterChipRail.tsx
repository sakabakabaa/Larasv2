import React from 'react';

export interface FilterChipItem {
  id: string;
  label: string;
  accentColor?: string;
  count?: number;
}

interface FilterChipRailProps {
  items: FilterChipItem[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel?: string;
  /** Optional secondary group (e.g. course code toggles) separated by a crisp vertical hairline. */
  secondaryItems?: FilterChipItem[];
  secondaryActiveId?: string;
  onSecondarySelect?: (id: string) => void;
  className?: string;
}

/**
 * YouTube / Threads-inspired horizontal scrollable pill rail for mobile (< lg).
 * Uses high-contrast ink pills for the primary filter and subtle brand-tinted pills
 * for optional secondary toggles so both filters can be combined with one thumb tap.
 */
export const FilterChipRail: React.FC<FilterChipRailProps> = ({
  items,
  activeId,
  onSelect,
  ariaLabel,
  secondaryItems,
  secondaryActiveId,
  onSecondarySelect,
  className = '',
}) => {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`flex items-center gap-2 overflow-x-auto no-scrollbar ${className}`}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(item.id)}
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap transition-all tactile-press ${
              active
                ? 'bg-[var(--text-ink)] text-[var(--bg-surface)]'
                : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] active:bg-[var(--bg-surface-3)]'
            }`}
          >
            {item.accentColor && (
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.accentColor }}
                aria-hidden="true"
              />
            )}
            <span>{item.label}</span>
            {typeof item.count === 'number' && item.count > 0 && (
              <span
                className={`font-mono-tabular text-[10.5px] leading-none ${
                  active ? 'text-[var(--bg-surface)]/75' : 'text-[var(--text-ink-3)]'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}

      {secondaryItems && secondaryItems.length > 0 && onSecondarySelect && (
        <>
          <span
            className="h-4 w-px bg-[var(--border-subtle)] shrink-0 mx-0.5"
            aria-hidden="true"
          />
          {secondaryItems.map((item) => {
            const active = item.id === secondaryActiveId;
            return (
              <button
                key={`sec-${item.id}`}
                type="button"
                aria-pressed={active}
                onClick={() => onSecondarySelect(active ? 'all' : item.id)}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap transition-all tactile-press ${
                  active
                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] ring-1 ring-[var(--brand-action)]/35'
                    : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] active:bg-[var(--bg-surface-2)]'
                }`}
              >
                {item.accentColor && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: item.accentColor }}
                    aria-hidden="true"
                  />
                )}
                <span>{item.label}</span>
              </button>
            );
          })}
        </>
      )}
    </div>
  );
};
