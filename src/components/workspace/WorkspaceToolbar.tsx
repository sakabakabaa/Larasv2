import React from 'react';
import { WS_TOOLBAR_H } from './tokens';

export interface WorkspaceToolbarProps {
  /** Leading slot: left panel toggle, back/breadcrumb, title, or primary context controls. */
  leading?: React.ReactNode;
  /** Center slot: view/mode segmented switcher. */
  center?: React.ReactNode;
  /** Trailing slot: status indicator, secondary actions, ONE primary CTA, right panel toggle. */
  trailing?: React.ReactNode;
  /**
   * Visual density:
   * - `default`: calm Finder/Calendar layout with optically centered `center` track on lg+.
   * - `dense`: tighter spacing for tool-heavy screens (Builder, Grading) without forcing equal side tracks.
   */
  density?: 'default' | 'dense';
  /**
   * Let the leading slot shrink (selects truncate) and keep the center truly centered,
   * so the trailing actions are never pushed out of view on narrow desktops.
   */
  fluid?: boolean;
  /**
   * Below lg, let the title give way so the center switch stays put when the title text changes.
   * The title needs a fixed width on phones for the same reason.
   */
  steadyCenter?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Unified single-row workspace toolbar (`--ws-toolbar-h` = 52px, `bg-surface`, subtle bottom border).
 * Never wraps into two rows; collapses gracefully on small viewports via horizontal overflow scroll.
 */
export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  leading,
  center,
  trailing,
  density = 'default',
  fluid = false,
  steadyCenter = false,
  ariaLabel,
  className = '',
}) => {
  const isDense = density === 'dense';
  const slotGap = isDense ? 'gap-1.5' : 'gap-1.5 sm:gap-2';
  const centerSymmetric = Boolean(center) && !isDense;

  return (
    <header
      data-workspace-toolbar=""
      data-density={density}
      aria-label={ariaLabel}
      className={`${WS_TOOLBAR_H} px-3 sm:px-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 min-w-0 overflow-x-auto no-scrollbar ${className}`.trim()}
    >
      <div
        className={`flex items-center ${slotGap} min-w-0 ${
          fluid
            ? 'flex-1 basis-0'
            : centerSymmetric
            ? steadyCenter
              ? 'shrink-0 sm:shrink sm:flex-1'
              : 'shrink-0 lg:shrink lg:flex-1'
            : 'shrink-0'
        }`}
      >
        {leading}
      </div>

      {center && (
        <div className={`flex items-center justify-center ${slotGap} shrink-0`}>
          {center}
        </div>
      )}

      <div
        className={`flex items-center justify-end ${slotGap} shrink-0 ${
          fluid ? 'flex-1 basis-0' : centerSymmetric ? 'lg:flex-1' : ''
        }`}
      >
        {trailing}
      </div>
    </header>
  );
};
