import React, { useCallback, useEffect, useRef } from 'react';
import { useT } from '../../i18n';
import type { ClassSection } from '../../data/api/types';
import type { SectionSelection } from '../../shared/penilaianSort';
import type { RosterCounts } from '../../shared/rosterView';
import { AnimatedPopover } from '../motion';

/** Props the trigger button must spread so the menu can open, close and return focus. */
export interface MenuTriggerProps {
  ref: React.RefObject<HTMLButtonElement | null>;
  type: 'button';
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  onClick: () => void;
}

const ITEM_SELECTOR = '[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])';

const menuItemBase =
  'w-full px-3 py-2 text-left text-xs focus:outline-none focus-visible:bg-[var(--bg-surface-2)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]/40 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed';

/** Shared look for menu rows so the "More" menu and the column menus stay consistent. */
export const menuItemClass = `${menuItemBase} text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]`;
export const menuItemDangerClass = `${menuItemBase} text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]`;

export const MenuSeparator: React.FC = () => (
  <div role="separator" className="my-1 border-t border-[var(--border-subtle)]" />
);

/**
 * Accessible dropdown menu. The trigger opens it by click, tap, ArrowDown or ArrowUp.
 * Inside, Arrow keys, Home and End move between items, Escape closes and returns focus
 * to the trigger, Tab closes, and choosing an item closes and returns focus. A press
 * outside closes it (pointer events, so touch works).
 */
export const DropdownMenu: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  renderTrigger: (props: MenuTriggerProps) => React.ReactNode;
  ariaLabel: string;
  placement?: 'bottom-right' | 'bottom-left';
  menuClassName?: string;
  className?: string;
  children: React.ReactNode;
}> = ({
  open,
  onOpenChange,
  renderTrigger,
  ariaLabel,
  placement = 'bottom-right',
  menuClassName = 'w-56',
  className = '',
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(
    (returnFocus: boolean) => {
      onOpenChange(false);
      if (returnFocus) triggerRef.current?.focus();
    },
    [onOpenChange]
  );

  const getItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);

  // Close on a press outside. Pointer events cover mouse, pen and touch.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, onOpenChange]);

  // Move focus into the menu when it opens.
  useEffect(() => {
    if (!open) return;
    getItems()[0]?.focus({ preventScroll: true });
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!open) {
      if (
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        triggerRef.current?.contains(e.target as Node)
      ) {
        e.preventDefault();
        onOpenChange(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    const items = getItems();
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else if (e.key === 'ArrowUp') next = current <= 0 ? items.length - 1 : current - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next >= 0) {
      e.preventDefault();
      items[next].focus({ preventScroll: true });
    }
  };

  // Choosing an item closes the menu and returns focus to the trigger.
  const onMenuClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[role="menuitem"], [role="menuitemcheckbox"]')) {
      close(true);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`} onKeyDown={onKeyDown}>
      {renderTrigger({
        ref: triggerRef,
        type: 'button',
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        onClick: () => onOpenChange(!open),
      })}
      <AnimatedPopover
        open={open}
        placement={placement}
        role="menu"
        ariaLabel={ariaLabel}
        className={`absolute top-full mt-1 z-40 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg py-1.5 font-normal ${
          placement === 'bottom-right' ? 'right-0' : 'left-0'
        } ${menuClassName}`}
      >
        <div ref={menuRef} onClick={onMenuClick}>
          {children}
        </div>
      </AnimatedPopover>
    </div>
  );
};

/**
 * Class filter as a segmented control: All, each class and Unassigned, with counts.
 * Use it for four classes or fewer; larger courses keep the select.
 */
export const ClassSegmentedControl: React.FC<{
  value: SectionSelection;
  onChange: (value: SectionSelection) => void;
  sections: readonly ClassSection[];
  counts: RosterCounts;
}> = ({ value, onChange, sections, counts }) => {
  const t = useT();
  const options: { value: SectionSelection; label: string; count: number }[] = [
    { value: 'all', label: t('sections.all'), count: counts.all },
    ...sections.map((sec) => ({
      value: sec.id,
      label: t('sections.label', { name: sec.name }),
      count: counts.bySection[sec.id] ?? 0,
    })),
    { value: 'unassigned', label: t('sections.unassigned'), count: counts.unassigned },
  ];
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('sections.filterLabel')}
      className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5"
    >
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 h-7 text-xs whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 ${
              active
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] font-medium shadow-sm'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {opt.label}
            <span className="font-mono-tabular text-[10.5px] text-[var(--text-ink-3)]">
              {opt.count}
            </span>
          </button>
        );
      })}
    </div>
  );
};
