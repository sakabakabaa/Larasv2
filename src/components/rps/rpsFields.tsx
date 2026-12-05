import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useI18n } from '../../i18n';
import { AnimatedPopover } from '../motion';

export const RPS_INPUT_CLASS =
  'w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35 focus:border-[var(--border-strong)]';

interface AutoTextareaProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
  /** Minimum visible lines; the box grows with its content, so long text is never clipped. */
  rows?: number;
  /** Behaves like a one-line input: Enter is ignored and pasted line breaks become spaces. */
  singleLine?: boolean;
}

/** A textarea that sizes itself to its text. Replaces single-line inputs that cut long titles off. */
export const AutoTextarea: React.FC<AutoTextareaProps> = ({
  value,
  onChange,
  placeholder,
  ariaLabel,
  id,
  className = '',
  rows = 1,
  singleLine = false,
}) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${node.scrollHeight}px`;
  }, []);
  useLayoutEffect(fit, [value, fit]);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    let width = node.clientWidth;
    const observer = new ResizeObserver(() => {
      if (node.clientWidth !== width) {
        width = node.clientWidth;
        fit();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [fit]);
  return (
    <textarea
      ref={ref}
      id={id}
      rows={rows}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(event) => onChange(singleLine ? event.target.value.replace(/\s*\n+\s*/g, ' ') : event.target.value)}
      onKeyDown={singleLine ? (event) => event.key === 'Enter' && event.preventDefault() : undefined}
      className={`${RPS_INPUT_CLASS} resize-none overflow-hidden leading-snug ${className}`}
    />
  );
};

interface FieldShellProps {
  label?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
  htmlFor?: string;
}

export const FieldShell: React.FC<FieldShellProps> = ({ label, hint, className = '', children, htmlFor }) => (
  <div className={`min-w-0 space-y-1 ${className}`}>
    {label && (
      <label htmlFor={htmlFor} className="block text-[11px] font-semibold text-[var(--text-ink-2)]">
        {label}
      </label>
    )}
    {children}
    {hint && <p className="text-[11px] text-[var(--text-ink-3)]">{hint}</p>}
  </div>
);

interface TextFieldProps {
  label?: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
  multiline?: boolean;
  rows?: number;
  list?: string;
}

export const TextField: React.FC<TextFieldProps> = ({
  label,
  hint,
  value,
  onChange,
  placeholder,
  className,
  inputClassName = '',
  ariaLabel,
  multiline = false,
  rows = 3,
  list,
}) => {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} className={className} htmlFor={id}>
      {list ? (
        <input
          id={id}
          type="text"
          value={value}
          list={list}
          placeholder={placeholder}
          aria-label={label ? undefined : ariaLabel}
          onChange={(event) => onChange(event.target.value)}
          className={`${RPS_INPUT_CLASS} ${inputClassName}`}
        />
      ) : (
        <AutoTextarea
          id={id}
          value={value}
          rows={multiline ? rows : 1}
          singleLine={!multiline}
          placeholder={placeholder}
          ariaLabel={label ? undefined : ariaLabel}
          onChange={onChange}
          className={inputClassName}
        />
      )}
    </FieldShell>
  );
};

interface NumberFieldProps {
  label?: string;
  hint?: string;
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
  placeholder?: string;
}

export const NumberField: React.FC<NumberFieldProps> = ({
  label,
  hint,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  className,
  inputClassName = '',
  ariaLabel,
  placeholder,
}) => {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} className={className} htmlFor={id}>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value ?? ''}
        placeholder={placeholder}
        aria-label={label ? undefined : ariaLabel}
        onChange={(event) => {
          const raw = event.target.value;
          if (raw === '') return onChange(null);
          const parsed = Number(raw);
          if (!Number.isFinite(parsed)) return;
          onChange(Math.min(max, Math.max(min, parsed)));
        }}
        className={`${RPS_INPUT_CLASS} font-mono-tabular ${inputClassName}`}
      />
    </FieldShell>
  );
};

interface MoreDetailsProps {
  /** How many of the hidden fields already hold a value. */
  filled?: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
}

/** Rarely used fields stay one click away instead of crowding the row. */
export const MoreDetails: React.FC<MoreDetailsProps> = ({ filled = 0, defaultOpen = false, children, className = '' }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
      >
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        <span>{open ? t('rps.lessDetails') : t('rps.moreDetails')}</span>
        {filled > 0 && !open && (
          <span className="px-1.5 py-px rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-[10px] font-semibold font-mono-tabular">
            {filled}
          </span>
        )}
      </button>
      {open && (
        <div id={panelId} className="mt-2.5 grid gap-3 sm:grid-cols-2">
          {children}
        </div>
      )}
    </div>
  );
};

export interface PickerOption {
  code: string;
  label: string;
  group?: string;
}

interface ChipPickerProps {
  options: PickerOption[];
  selected: string[];
  onToggle: (code: string) => void;
  addLabel: string;
  ariaLabel: string;
  emptyLabel: string;
}

/** Selected codes as chips, with a small checklist popover to change them. */
export const ChipPicker: React.FC<ChipPickerProps> = ({ options, selected, onToggle, addLabel, ariaLabel, emptyLabel }) => {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const toggleOpen = () => {
    if (!open && rootRef.current) {
      // Open toward the free side so the list is never clipped by the scrolling page area.
      const rect = rootRef.current.getBoundingClientRect();
      const bounds = rootRef.current.closest('[data-rps-main]')?.getBoundingClientRect();
      const right = bounds ? bounds.right : window.innerWidth;
      setAlignRight(rect.left + 320 > right - 8);
    }
    setOpen((value) => !value);
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const groups = options.reduce<Record<string, PickerOption[]>>((acc, option) => {
    const key = option.group ?? '';
    (acc[key] ??= []).push(option);
    return acc;
  }, {});

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={toggleOpen}
        className="w-full min-h-[32px] flex flex-wrap items-center gap-1 px-1.5 py-1 rounded-lg border border-dashed border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)] text-left"
      >
        {selected.length === 0 ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-ink-3)] px-1">
            <Plus className="w-3 h-3" aria-hidden="true" />
            {emptyLabel}
          </span>
        ) : (
          selected.map((code) => (
            <span
              key={code}
              className="px-1.5 py-px rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold font-mono-tabular"
            >
              {code}
            </span>
          ))
        )}
      </button>
      <AnimatedPopover
        open={open}
        placement={alignRight ? 'bottom-right' : 'bottom-left'}
        role="listbox"
        ariaLabel={addLabel}
        ariaMultiselectable
        className={`absolute z-30 mt-1 ${alignRight ? 'right-0' : 'left-0'} min-w-[220px] max-w-[320px] max-h-64 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl p-1.5`}
      >
          {options.length === 0 && (
            <p className="px-2 py-1.5 text-[11px] text-[var(--text-ink-3)]">{emptyLabel}</p>
          )}
          {Object.entries(groups).map(([group, items]) => (
            <div key={group || 'all'}>
              {group && (
                <p className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                  {group}
                </p>
              )}
              {items.map((option) => {
                const checked = selected.includes(option.code);
                return (
                  <button
                    key={option.code}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    onClick={() => onToggle(option.code)}
                    className="w-full flex items-start gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-surface-2)] text-left"
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        checked
                          ? 'bg-[var(--brand-action)] border-[var(--brand-action)] text-white'
                          : 'border-[var(--border-strong)]'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12px] font-semibold text-[var(--text-ink)] font-mono-tabular">
                        {option.code}
                      </span>
                      {option.label && (
                        <span className="block text-[11px] text-[var(--text-ink-3)] line-clamp-2">{option.label}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
      </AnimatedPopover>
    </div>
  );
};

export function countFilled(values: Array<string | number | null | undefined>): number {
  return values.filter((value) => (typeof value === 'number' ? true : Boolean(value && String(value).trim()))).length;
}

interface CodeInputProps {
  value: string;
  onCommit: (next: string) => void;
  ariaLabel: string;
  className?: string;
}

/** Codes are identifiers, so renames apply on blur/Enter instead of on every keystroke. */
export const CodeInput: React.FC<CodeInputProps> = ({ value, onCommit, ariaLabel, className = '' }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (!next || next === value) {
      setDraft(value);
      return;
    }
    onCommit(next);
  };
  return (
    <input
      type="text"
      value={draft}
      aria-label={ariaLabel}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        if (event.key === 'Escape') setDraft(value);
      }}
      className={`${RPS_INPUT_CLASS.replace('w-full ', '')} font-mono-tabular font-semibold ${className}`}
    />
  );
};

interface ConfirmDeleteButtonProps {
  onConfirm: () => void;
  label: string;
  confirmLabel: string;
  icon: React.ReactNode;
}

/** Two-step delete: first click arms the button, a second click within 3 seconds deletes. */
export const ConfirmDeleteButton: React.FC<ConfirmDeleteButtonProps> = ({ onConfirm, label, confirmLabel, icon }) => {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      aria-label={armed ? confirmLabel : label}
      title={armed ? confirmLabel : label}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
      className={`shrink-0 inline-flex items-center gap-1 h-8 rounded-lg text-[11px] font-semibold transition-colors ${
        armed
          ? 'px-2 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/40'
          : 'w-8 justify-center text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-2)]'
      }`}
    >
      {icon}
      {armed && <span>{confirmLabel}</span>}
    </button>
  );
};

export const WeekChips: React.FC<{ weeks: number[]; emptyLabel: string; weekLabel: (week: number) => string }> = ({
  weeks,
  emptyLabel,
  weekLabel,
}) =>
  weeks.length === 0 ? (
    <span className="text-[11px] text-[var(--semantic-warning)]">{emptyLabel}</span>
  ) : (
    <span className="flex flex-wrap gap-1">
      {weeks.map((week) => (
        <span
          key={week}
          className="px-1.5 py-px rounded-md bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] text-[11px] font-mono-tabular"
        >
          {weekLabel(week)}
        </span>
      ))}
    </span>
  );

/** Horizontal scroller that shows a soft edge while more content waits off to the right. */
export const ScrollFade: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    setMore(node.scrollLeft + node.clientWidth < node.scrollWidth - 2);
  }, []);
  useEffect(() => {
    measure();
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [measure]);
  return (
    <div className={`relative ${className}`}>
      <div ref={ref} onScroll={measure} className="overflow-x-auto">
        {children}
      </div>
      {more && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-10 rounded-r-2xl bg-gradient-to-l from-[var(--bg-surface)] to-transparent"
        />
      )}
    </div>
  );
};
