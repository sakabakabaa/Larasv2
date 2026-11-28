import React from 'react';
import { X } from 'lucide-react';
import { SegmentedControl, type SegmentedOption } from './WorkspaceControls';
import { WS_FOCUS_RING } from './tokens';

export interface WorkspacePanelProps {
  /** Surface tone: crisp white/elevated `surface` (inspectors) or soft `muted` (side rails). */
  surface?: 'surface' | 'muted';
  className?: string;
  children: React.ReactNode;
}

export const WorkspacePanel: React.FC<WorkspacePanelProps> = ({
  surface = 'surface',
  className = '',
  children,
}) => (
  <div
    data-workspace-panel=""
    className={`flex flex-col h-full min-h-0 ${
      surface === 'muted' ? 'bg-[var(--bg-surface-2)]/70' : 'bg-[var(--bg-surface)]'
    } ${className}`.trim()}
  >
    {children}
  </div>
);

export interface PanelHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  eyebrow?: React.ReactNode;
  leading?: React.ReactNode;
  actions?: React.ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  className?: string;
}

/**
 * Shared workspace panel / inspector header bar with consistent padding, typography, and close button.
 */
export const PanelHeader: React.FC<PanelHeaderProps> = ({
  title,
  subtitle,
  eyebrow,
  leading,
  actions,
  onClose,
  closeLabel = 'Close',
  className = '',
}) => (
  <div
    data-workspace-panel-header=""
    className={`px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2 shrink-0 ${className}`.trim()}
  >
    <div className="flex items-center gap-2.5 min-w-0 flex-1">
      {leading}
      <div className="min-w-0 flex-1">
        {eyebrow && (
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] truncate">
            {eyebrow}
          </p>
        )}
        <div className="text-[13px] font-semibold text-[var(--text-ink)] truncate leading-snug">
          {title}
        </div>
        {subtitle && (
          <p className="text-[11px] text-[var(--text-ink-3)] truncate leading-tight mt-0.5">
            {subtitle}
          </p>
        )}
      </div>
    </div>

    {(actions || onClose) && (
      <div className="flex items-center gap-1 shrink-0">
        {actions}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
            className={`w-7 h-7 rounded-[8px] inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0 ${WS_FOCUS_RING}`}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    )}
  </div>
);

export interface InspectorTabsProps<T extends string> {
  tabs: ReadonlyArray<SegmentedOption<T>>;
  activeTab: T;
  onChange: (tab: T) => void;
  ariaLabel: string;
  layoutId?: string;
  trailing?: React.ReactNode;
  className?: string;
}

/**
 * Shared panel / inspector tab bar using the unified SegmentedControl grammar.
 */
export function InspectorTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
  layoutId,
  trailing,
  className = '',
}: InspectorTabsProps<T>): React.ReactElement {
  return (
    <div
      data-workspace-inspector-tabs=""
      className={`px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-2 shrink-0 ${className}`.trim()}
    >
      <div className="flex-1 min-w-0">
        <SegmentedControl
          options={tabs}
          value={activeTab}
          onChange={onChange}
          ariaLabel={ariaLabel}
          layoutId={layoutId}
          fullWidth
          size="sm"
        />
      </div>
      {trailing}
    </div>
  );
}
