import React from 'react';
import { PanelLeft, PanelRight, Search, X } from 'lucide-react';
import { SlidingTabIndicator } from '../motion';
import {
  COLLAPSE_LABEL_CLASSES,
  type CollapseBreakpoint,
  WS_CONTROL_H,
  WS_CONTROL_RADIUS,
  WS_CONTROL_SIZE,
  WS_FOCUS_RING,
  WS_INNER_RADIUS,
} from './tokens';
import { Select, type SelectProps } from '../ui/controls';

export interface ToolbarIconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  /** Accessible label and tooltip text. */
  label: string;
  /** Optional tooltip override; defaults to `label`. */
  title?: string;
  /** Icon node rendered inside the square control. */
  icon?: React.ReactNode;
  /** Active/pressed visual state. */
  active?: boolean;
  /** Outlined surface variant vs subtle ghost variant. */
  bordered?: boolean;
  /** Optional tone for active/emphasis state. */
  tone?: 'neutral' | 'brand' | 'danger';
  /** Optional notification dot or micro-badge positioned top-right. */
  badge?: React.ReactNode;
}

export const ToolbarIconButton = React.forwardRef<HTMLButtonElement, ToolbarIconButtonProps>(
  (
    {
      label,
      title,
      icon,
      children,
      active = false,
      bordered = false,
      tone = 'neutral',
      badge,
      className = '',
      type = 'button',
      ...rest
    },
    ref
  ) => {
    const toneClass = active
      ? tone === 'danger'
        ? 'border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
        : 'border-[var(--brand-action)]/25 bg-[var(--brand-tint)] text-[var(--brand-text)]'
      : bordered
      ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
      : 'border-transparent bg-transparent text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]';

    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={title ?? label}
        aria-pressed={rest['aria-pressed'] ?? (active ? true : undefined)}
        className={`relative inline-flex items-center justify-center ${WS_CONTROL_SIZE} ${WS_CONTROL_RADIUS} border transition-colors shrink-0 disabled:opacity-35 disabled:pointer-events-none ${toneClass} ${WS_FOCUS_RING} ${className}`.trim()}
        {...rest}
      >
        {icon ?? children}
        {badge}
      </button>
    );
  }
);
ToolbarIconButton.displayName = 'ToolbarIconButton';

export interface PanelToggleProps {
  side: 'left' | 'right';
  open: boolean;
  onToggle: () => void;
  /** Accessible label (and default tooltip text). */
  label: string;
  /** Optional tooltip override when different from aria-label. */
  title?: string;
  /** Optional custom icon; defaults to PanelLeft / PanelRight. */
  icon?: React.ReactNode;
  className?: string;
}

/**
 * Unified left/right panel toggle control.
 * Neutral quiet appearance when closed; subtle brand accent only when open.
 */
export const PanelToggle: React.FC<PanelToggleProps> = ({
  side,
  open,
  onToggle,
  label,
  title,
  icon,
  className = '',
}) => {
  const defaultIcon =
    side === 'left' ? (
      <PanelLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
    ) : (
      <PanelRight className="w-4 h-4 shrink-0" aria-hidden="true" />
    );

  return (
    <button
      type="button"
      data-workspace-panel-toggle={side}
      onClick={onToggle}
      aria-label={label}
      title={title ?? label}
      aria-pressed={open}
      className={`inline-flex items-center justify-center ${WS_CONTROL_SIZE} ${WS_CONTROL_RADIUS} border transition-colors shrink-0 ${
        open
          ? 'border-[var(--brand-action)]/25 bg-[var(--brand-tint)] text-[var(--brand-text)]'
          : 'border-transparent bg-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
      } ${WS_FOCUS_RING} ${className}`.trim()}
    >
      {icon ?? defaultIcon}
    </button>
  );
};

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  ariaLabel?: string;
  title?: string;
  /** Hide text label (icon-only) below a breakpoint or always. */
  iconOnlyBelow?: CollapseBreakpoint | 'always';
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  /** Optional framer-motion layoutId for smooth sliding thumb animation. */
  layoutId?: string;
  /** Use equal-width grid cells (ideal for panel/inspector tab bars). */
  fullWidth?: boolean;
  /** Optional compact height for tight inspector bars. */
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Unified calm segmented switcher: grey track (`bg-surface-2`) + elevated active thumb (`bg-surface`).
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  layoutId,
  fullWidth = false,
  size = 'md',
  className = '',
}: SegmentedControlProps<T>): React.ReactElement {
  const trackHeight = size === 'sm' ? 'h-7' : WS_CONTROL_H;
  const layoutClass = fullWidth ? 'grid w-full' : 'inline-flex shrink-0';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-workspace-segmented=""
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
      className={`${layoutClass} items-center ${trackHeight} p-0.5 ${WS_CONTROL_RADIUS} bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] ${className}`.trim()}
    >
      {options.map((option) => {
        const active = option.id === value;
        const labelVisibilityClass =
          option.iconOnlyBelow === 'always'
            ? 'sr-only'
            : option.iconOnlyBelow
            ? COLLAPSE_LABEL_CLASSES[option.iconOnlyBelow]
            : '';
        const isPureIcon = option.iconOnlyBelow === 'always';

        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={option.ariaLabel ?? (isPureIcon ? option.label : undefined)}
            title={option.title ?? option.label}
            onClick={() => onChange(option.id)}
            className={`relative h-full ${
              isPureIcon ? 'w-7 px-0' : fullWidth ? 'px-1 min-w-0 overflow-hidden' : 'px-2 sm:px-2.5'
            } ${WS_INNER_RADIUS} inline-flex items-center justify-center gap-1.5 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${fullWidth ? '' : 'shrink-0'} ${
              active
                ? 'text-[var(--text-ink)]'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            } ${WS_FOCUS_RING}`}
          >
            {active &&
              (layoutId ? (
                <SlidingTabIndicator
                  layoutId={layoutId}
                  className={`${WS_INNER_RADIUS} bg-[var(--bg-surface)] shadow-2xs border border-[var(--border-subtle)]/80`}
                />
              ) : (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 ${WS_INNER_RADIUS} bg-[var(--bg-surface)] shadow-2xs border border-[var(--border-subtle)]/80`}
                />
              ))}
            <span className={`relative z-10 inline-flex items-center justify-center min-w-0 ${fullWidth ? 'gap-1' : 'gap-1.5'}`}>
              {option.icon}
              <span className={`${labelVisibilityClass} ${fullWidth ? 'truncate min-w-0' : ''}`.trim()}>{option.label}</span>
              {option.badge}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface ToolbarSelectProps
  extends Omit<SelectProps, 'aria-label' | 'className' | 'children'> {
  ariaLabel: string;
  className?: string;
  children?: React.ReactNode;
}

export const ToolbarSelect: React.FC<ToolbarSelectProps> = ({
  ariaLabel,
  className = '',
  children,
  ...rest
}) => (
  <Select
    aria-label={ariaLabel}
    className={`${WS_CONTROL_H} px-2.5 ${WS_CONTROL_RADIUS} border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors truncate shrink-0 ${WS_FOCUS_RING} ${className}`.trim()}
    {...rest}
  >
    {children}
  </Select>
);

export type StatusPillTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

const STATUS_PILL_TONES: Record<StatusPillTone, { pill: string; dot: string }> = {
  neutral: {
    pill: 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border-[var(--border-subtle)]',
    dot: 'bg-[var(--text-ink-3)]',
  },
  brand: {
    pill: 'bg-[var(--brand-tint)] text-[var(--brand-text)] border-[var(--brand-action)]/20',
    dot: 'bg-[var(--brand-action)]',
  },
  success: {
    pill: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/25',
    dot: 'bg-[var(--semantic-success)]',
  },
  warning: {
    pill: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/25',
    dot: 'bg-[var(--semantic-warning)]',
  },
  danger: {
    pill: 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/25',
    dot: 'bg-[var(--semantic-danger)]',
  },
  info: {
    pill: 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border-[var(--semantic-info)]/25',
    dot: 'bg-[var(--semantic-info)]',
  },
};

export interface StatusPillProps {
  tone?: StatusPillTone;
  dot?: boolean;
  pulse?: boolean;
  icon?: React.ReactNode;
  children: React.ReactNode;
  role?: string;
  ariaLive?: 'polite' | 'assertive' | 'off';
  className?: string;
}

export const StatusPill: React.FC<StatusPillProps> = ({
  tone = 'neutral',
  dot = false,
  pulse = false,
  icon,
  children,
  role,
  ariaLive,
  className = '',
}) => {
  const styles = STATUS_PILL_TONES[tone];
  return (
    <span
      role={role}
      aria-live={ariaLive}
      className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-full border text-[11px] font-semibold whitespace-nowrap shrink-0 ${styles.pill} ${className}`.trim()}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${styles.dot} ${pulse ? 'animate-pulse' : ''}`}
        />
      )}
      {icon}
      <span>{children}</span>
    </span>
  );
};

export interface ToolbarPrimaryButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode;
  /** Accessible label & tooltip (important when `collapseLabelBelow` hides text on narrow screens). */
  label?: string;
  collapseLabelBelow?: CollapseBreakpoint;
  badge?: React.ReactNode;
}

/**
 * Single brand-red primary workspace CTA. Keep strictly ONE per workspace toolbar.
 */
export const ToolbarPrimaryButton = React.forwardRef<HTMLButtonElement, ToolbarPrimaryButtonProps>(
  (
    {
      icon,
      children,
      label,
      collapseLabelBelow,
      badge,
      className = '',
      type = 'button',
      title,
      ...rest
    },
    ref
  ) => {
    const resolvedLabel = label ?? (typeof children === 'string' ? children : undefined);
    return (
      <button
        ref={ref}
        type={type}
        data-workspace-primary-action=""
        aria-label={rest['aria-label'] ?? resolvedLabel}
        title={title ?? resolvedLabel}
        className={`inline-flex items-center justify-center gap-1.5 ${WS_CONTROL_H} px-2.5 sm:px-3 ${WS_CONTROL_RADIUS} bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-[var(--on-brand)] text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${WS_FOCUS_RING} ${className}`.trim()}
        {...rest}
      >
        {icon}
        {children != null && (
          <span className={collapseLabelBelow ? COLLAPSE_LABEL_CLASSES[collapseLabelBelow] : ''}>
            {children}
          </span>
        )}
        {badge}
      </button>
    );
  }
);
ToolbarPrimaryButton.displayName = 'ToolbarPrimaryButton';

export interface ToolbarSecondaryButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode;
  label?: string;
  collapseLabelBelow?: CollapseBreakpoint;
  active?: boolean;
  tone?: 'neutral' | 'danger';
  badge?: React.ReactNode;
}

/** Outlined secondary workspace action button matching the shared height and radius tokens. */
export const ToolbarSecondaryButton: React.FC<ToolbarSecondaryButtonProps> = ({
  icon,
  children,
  label,
  collapseLabelBelow,
  active = false,
  tone = 'neutral',
  badge,
  className = '',
  type = 'button',
  title,
  ...rest
}) => {
  const resolvedLabel = label ?? (typeof children === 'string' ? children : undefined);
  const styleClass =
    tone === 'danger'
      ? 'border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] hover:brightness-95'
      : active
      ? 'border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-[var(--brand-text)]'
      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]';

  return (
    <button
      type={type}
      aria-label={rest['aria-label'] ?? resolvedLabel}
      title={title ?? resolvedLabel}
      aria-pressed={rest['aria-pressed'] ?? (active ? true : undefined)}
      className={`inline-flex items-center justify-center gap-1.5 ${WS_CONTROL_H} px-2.5 ${WS_CONTROL_RADIUS} border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${styleClass} ${WS_FOCUS_RING} ${className}`.trim()}
      {...rest}
    >
      {icon}
      {children != null && (
        <span className={collapseLabelBelow ? COLLAPSE_LABEL_CLASSES[collapseLabelBelow] : ''}>
          {children}
        </span>
      )}
      {badge}
    </button>
  );
};

export interface ToolbarSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  clearLabel: string;
  ariaLabel?: string;
  className?: string;
}

export const ToolbarSearchInput: React.FC<ToolbarSearchInputProps> = ({
  value,
  onChange,
  placeholder,
  clearLabel,
  ariaLabel,
  className = '',
}) => (
  <div className={`relative min-w-0 ${className}`.trim()}>
    <Search
      className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
      aria-hidden="true"
    />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      className={`w-full ${WS_CONTROL_H} pl-8 pr-7 ${WS_CONTROL_RADIUS} border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:bg-[var(--bg-surface)] focus:border-[var(--border-strong)] transition-colors ${WS_FOCUS_RING}`}
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        aria-label={clearLabel}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)] hover:text-[var(--text-ink)] transition-colors"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    )}
  </div>
);

export const ToolbarDivider: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    aria-hidden="true"
    className={`w-px h-4 bg-[var(--border-subtle)] shrink-0 ${className}`.trim()}
  />
);

export const ToolbarTitle: React.FC<{
  as?: 'h1' | 'h2' | 'span' | 'div';
  children: React.ReactNode;
  className?: string;
}> = ({ as: Tag = 'h1', children, className = '' }) => (
  <Tag
    className={`text-[14px] sm:text-[15px] font-semibold tracking-tight text-[var(--text-ink)] truncate min-w-0 ${className}`.trim()}
  >
    {children}
  </Tag>
);
