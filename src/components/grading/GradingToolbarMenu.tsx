import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, MoreHorizontal } from 'lucide-react';
import { AnimatedPopover } from '../motion';
import { WS_CONTROL_H, WS_CONTROL_RADIUS, WS_FOCUS_RING } from '../workspace';

export interface GradingMenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  /** Omit the item entirely when false. */
  hidden?: boolean;
  disabled?: boolean;
  /** Turns the row into a checkable toggle (menuitemcheckbox); menu stays open on select. */
  checked?: boolean;
  /** Quiet right-aligned detail such as a count. */
  hint?: React.ReactNode;
  title?: string;
}

export interface GradingMenuGroup {
  id: string;
  label: string;
  items: GradingMenuItem[];
}

interface GradingToolbarMenuProps {
  /** Visible trigger label. */
  label: string;
  /** Accessible name of the trigger. */
  ariaLabel: string;
  groups: GradingMenuGroup[];
  /** Show a small attention dot on the trigger. */
  showIndicator?: boolean;
  /** Screen reader text for the dot. */
  indicatorLabel?: string;
  /** Optional leading icon on the trigger button (defaults to MoreHorizontal). */
  icon?: React.ReactNode;
}

const MENU_WIDTH = 264;

/**
 * Compact "More" menu for the Grading Studio toolbar. Keyboard accessible
 * (Arrow keys, Home/End, Escape, Tab) and rendered in a portal so the toolbar's
 * horizontal overflow never clips it.
 */
export const GradingToolbarMenu: React.FC<GradingToolbarMenuProps> = ({
  label,
  ariaLabel,
  groups,
  showIndicator = false,
  indicatorLabel,
  icon,
}) => {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visibleGroups = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.hidden) }))
    .filter((g) => g.items.length > 0);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    setPos({ top: rect.bottom + 6, left });
  }, []);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    place();
    setOpen(true);
  };

  const enabledItems = (): HTMLElement[] =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []
    );

  // Move focus into the menu once it mounts.
  useLayoutEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => enabledItems()[0]?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Keep studio shortcuts (J/K, G) from firing while the menu has focus.
    e.stopPropagation();
    const items = enabledItems();
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' && !open) {
      e.preventDefault();
      place();
      setOpen(true);
    }
  };

  const runItem = (item: GradingMenuItem) => {
    if (item.disabled) return;
    const isToggle = item.checked !== undefined;
    if (!isToggle) close(false);
    item.onSelect();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={toggle}
        onKeyDown={onTriggerKeyDown}
        className={`relative ${WS_CONTROL_H} ${WS_CONTROL_RADIUS} px-2 sm:px-2.5 border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
          open
            ? 'border-[var(--brand-action)]/25 bg-[var(--brand-tint)] text-[var(--brand-text)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
        } ${WS_FOCUS_RING}`}
      >
        {icon ?? <MoreHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
        <span className="hidden sm:inline">{label}</span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 text-[var(--text-ink-3)] transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
        {showIndicator && (
          <>
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--brand-action)] ring-2 ring-[var(--bg-surface)]"
            />
            {indicatorLabel && <span className="sr-only">{indicatorLabel}</span>}
          </>
        )}
      </button>

      {pos &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: pos.top, left: pos.left, width: MENU_WIDTH }}
            className="fixed z-50"
            onKeyDown={onMenuKeyDown}
          >
            <AnimatedPopover
              open={open}
              placement="bottom-right"
              role="menu"
              ariaLabel={ariaLabel}
              className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-1.5 text-xs"
            >
              <div id={menuId}>
                {visibleGroups.map((group, gi) => (
                  <div
                    key={group.id}
                    role="group"
                    aria-label={group.label}
                    className={gi > 0 ? 'mt-1 pt-1 border-t border-[var(--border-subtle)]' : ''}
                  >
                    <p
                      aria-hidden="true"
                      className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]"
                    >
                      {group.label}
                    </p>
                    {group.items.map((item) => {
                      const isToggle = item.checked !== undefined;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role={isToggle ? 'menuitemcheckbox' : 'menuitem'}
                          aria-checked={isToggle ? item.checked : undefined}
                          aria-disabled={item.disabled ? true : undefined}
                          tabIndex={-1}
                          title={item.title}
                          onClick={() => runItem(item)}
                          className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left font-medium transition-colors ${
                            item.disabled
                              ? 'opacity-45 cursor-not-allowed text-[var(--text-ink-3)]'
                              : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:bg-[var(--bg-surface-2)]'
                          } focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]/45`}
                        >
                          <span className="shrink-0 text-[var(--text-ink-3)] [&>svg]:w-3.5 [&>svg]:h-3.5">
                            {item.icon}
                          </span>
                          <span className="flex-1 min-w-0 truncate">{item.label}</span>
                          {item.hint !== undefined && (
                            <span className="shrink-0 font-mono-tabular text-[11px] text-[var(--text-ink-3)]">
                              {item.hint}
                            </span>
                          )}
                          {isToggle && (
                            <Check
                              className={`w-3.5 h-3.5 shrink-0 text-[var(--brand-action)] ${
                                item.checked ? 'opacity-100' : 'opacity-0'
                              }`}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </AnimatedPopover>
          </div>,
          document.body
        )}
    </>
  );
};
