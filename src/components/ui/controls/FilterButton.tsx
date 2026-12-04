import React, { useRef, useState } from 'react';
import { Check, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Popover } from './Popover';

export interface FilterButtonProps {
  /** Number of active non-default filters; displays a count pill badge when > 0. */
  activeCount?: number;
  /** Highlights the trigger when a non-default sort is active even if activeCount is 0. */
  hasCustomSort?: boolean;
  /** Visible trigger label (defaults to "Filter"). */
  label?: string;
  /** Hide the text label below a breakpoint for dense toolbars. */
  compactLabelBelow?: 'never' | 'sm' | 'xl';
  /** Accessible label for the trigger button. */
  ariaLabel?: string;
  /** Optional tooltip text. */
  title?: string;
  /** Popover header title (defaults to label). */
  headerTitle?: string;
  /** Size variant: 'md' (h-9 rounded-xl) for standard toolbars, 'sm' (h-8 rounded-[8px]) for compact workspace toolbars. */
  size?: 'sm' | 'md';
  /** Horizontal alignment of the popover relative to the button. */
  align?: 'start' | 'end';
  /** Optional width/padding classes for the popover panel. */
  panelClassName?: string;
  /** Optional reset handler; renders a Reset button in the popover header when filters are active. */
  onReset?: () => void;
  /** Label for the Reset button (defaults to "Reset"). */
  resetLabel?: string;
  /** Controlled open state (optional). */
  open?: boolean;
  /** Controlled open change handler (optional). */
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: React.ReactNode | ((helpers: { close: () => void }) => React.ReactNode);
}

export const FilterButton: React.FC<FilterButtonProps> = ({
  activeCount = 0,
  hasCustomSort = false,
  label = 'Filter',
  compactLabelBelow = 'never',
  ariaLabel,
  title,
  headerTitle,
  size = 'md',
  align = 'end',
  panelClassName = 'w-[280px] p-3.5',
  onReset,
  resetLabel = 'Reset',
  open: controlledOpen,
  onOpenChange,
  className = '',
  children,
}) => {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const isActive = open || activeCount > 0 || hasCustomSort;
  const sizeClasses =
    size === 'sm'
      ? 'h-8 px-2.5 rounded-[8px] text-xs'
      : 'h-9 px-3 rounded-xl text-xs';

  const labelVisClass =
    compactLabelBelow === 'xl'
      ? 'hidden xl:inline'
      : compactLabelBelow === 'sm'
      ? 'hidden sm:inline'
      : '';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel ?? label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={title ?? label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        className={`relative inline-flex items-center justify-center gap-1.5 border font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${sizeClasses} ${
          isActive
            ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
        } ${className}`.trim()}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className={labelVisClass}>{label}</span>
        {activeCount > 0 && (
          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-white text-[10px] font-bold font-mono-tabular leading-none">
            {activeCount}
          </span>
        )}
      </button>

      <Popover
        open={open}
        onOpenChange={setOpen}
        triggerRef={triggerRef}
        align={align}
        matchTriggerWidth={false}
        maxHeight={480}
        className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl overflow-y-auto ${panelClassName}`.trim()}
      >
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
            <span className="text-xs font-bold text-[var(--text-ink)]">
              {headerTitle ?? label}
            </span>
            {onReset && (activeCount > 0 || hasCustomSort) && (
              <button
                type="button"
                onClick={() => onReset()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                {resetLabel}
              </button>
            )}
          </div>

          {typeof children === 'function'
            ? children({ close: () => setOpen(false) })
            : children}
        </div>
      </Popover>
    </>
  );
};

export const FilterSection: React.FC<{
  label: string;
  children: React.ReactNode;
}> = ({ label, children }) => (
  <div className="space-y-1.5">
    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
      {label}
    </p>
    {children}
  </div>
);

export interface FilterOptionItem {
  value: string;
  label: string;
  count?: number;
}

export const FilterOptionList: React.FC<{
  options: readonly FilterOptionItem[];
  value: string;
  onChange: (value: string) => void;
  layout?: 'pills' | 'list';
}> = ({ options, value, onChange, layout = 'pills' }) => {
  if (layout === 'list') {
    return (
      <div className="space-y-0.5">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition-colors ${
                active
                  ? 'bg-[var(--brand-tint-soft)] text-[var(--brand-text)] font-semibold'
                  : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <span className="truncate">{opt.label}</span>
              <span className="inline-flex items-center gap-1.5 shrink-0">
                {typeof opt.count === 'number' && (
                  <span className="text-[10px] font-mono-tabular text-[var(--text-ink-3)]">
                    {opt.count}
                  </span>
                )}
                {active && <Check className="w-3.5 h-3.5 text-[var(--brand-action)]" aria-hidden="true" />}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
              active
                ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)] text-[var(--brand-text)] font-semibold'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className="text-[10px] font-mono-tabular opacity-75">{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
};
