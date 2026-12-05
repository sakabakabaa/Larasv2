import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ListFilter } from 'lucide-react';
import { useT } from '../../i18n';
import { AnimatedPortalPopover } from '../motion';

const MENU_WIDTH_PX = 224; // w-56

export interface HeaderSortMenuProps {
  /** Column name, used in the button's aria-label. */
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Direction of the current sort when it is applied to this column. */
  sortDir: 'asc' | 'desc' | null;
  filterActive: boolean;
  /** Which edge of the button the menu aligns to. Use 'left' for the Student column. */
  align?: 'left' | 'right';
  children: React.ReactNode;
}

/**
 * Excel-style sort and filter button for a grid column header.
 * The menu uses position: fixed (measured from the button on open) so the sticky
 * grid header and its overflow-hidden frame never clip it. It closes on scroll.
 */
export function HeaderSortMenu({
  label,
  open,
  onOpenChange,
  sortDir,
  filterActive,
  align = 'right',
  children,
}: HeaderSortMenuProps) {
  const t = useT();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const desiredLeft = align === 'left' ? rect.left : rect.right - MENU_WIDTH_PX;
    const left = Math.max(8, Math.min(desiredLeft, window.innerWidth - MENU_WIDTH_PX - 8));
    const top = rect.bottom + 4;
    setPos({ top, left, maxHeight: Math.max(160, window.innerHeight - top - 8) });
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = (e: Event) => {
      const target = e.target;
      if (menuRef.current && target instanceof Node && menuRef.current.contains(target)) return;
      onOpenChange(false);
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, onOpenChange]);

  const highlighted = Boolean(sortDir) || filterActive;

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        data-penilaian-popover
        aria-label={t('penilaian.colSort.menuAria', { column: label })}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={`relative inline-flex items-center justify-center gap-0.5 h-[22px] min-w-[22px] px-0.5 rounded hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] before:absolute before:-inset-[5px] before:content-[''] ${
          highlighted || open
            ? 'text-[var(--brand-text)]'
            : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
        }`}
      >
        <span className="relative inline-flex">
          <ListFilter className="w-3.5 h-3.5" aria-hidden="true" />
          {filterActive && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[var(--brand-action)] ring-1 ring-[var(--bg-surface)]"
            />
          )}
        </span>
        {sortDir === 'asc' && <ArrowUp className="w-3 h-3" aria-hidden="true" />}
        {sortDir === 'desc' && <ArrowDown className="w-3 h-3" aria-hidden="true" />}
      </button>

      <AnimatedPortalPopover
        open={open && Boolean(pos)}
        placement={align === 'left' ? 'bottom-left' : 'bottom-right'}
        role="menu"
        ariaLabel={label}
        panelRef={menuRef}
        dataPenilaianPopover
        onMouseDown={(e) => e.stopPropagation()}
        onExitComplete={() => setPos(null)}
        style={
          pos
            ? { position: 'fixed', top: pos.top, left: pos.left, maxHeight: pos.maxHeight }
            : undefined
        }
        className="w-56 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-50 py-1 text-xs normal-case tracking-normal font-normal text-[var(--text-ink)]"
      >
        {children}
      </AnimatedPortalPopover>
    </div>
  );
}

export function MenuSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[var(--border-subtle)] mt-1 pt-1 first:border-t-0 first:mt-0 first:pt-0">
      <p className="px-3 pt-1 pb-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
        {title}
      </p>
      {children}
    </div>
  );
}

export function MenuItem({
  active,
  onClick,
  trailing,
  children,
}: {
  active: boolean;
  onClick: () => void;
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      onClick={onClick}
      className="w-full min-h-8 px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
    >
      <span className="w-3.5 shrink-0 flex justify-center">
        {active && <Check className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />}
      </span>
      <span
        className={`flex-1 min-w-0 truncate ${
          active ? 'font-semibold text-[var(--text-ink)]' : 'text-[var(--text-ink-2)]'
        }`}
      >
        {children}
      </span>
      {trailing !== undefined && (
        <span className="shrink-0 font-mono tabular-nums text-[10.5px] text-[var(--text-ink-3)]">
          {trailing}
        </span>
      )}
    </button>
  );
}
