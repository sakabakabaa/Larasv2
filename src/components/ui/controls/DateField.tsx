import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { formatIsoParts, isInRange, isValidIso } from '../../../shared/controls/calendarMath';
import { formatDisplayDate, parseTypedDate } from '../../../shared/controls/dateFormat';
import { Calendar } from './Calendar';
import { Popover } from './Popover';
import { useCoarsePointer } from './useCoarsePointer';

export interface FieldChangeEvent {
  target: { value: string; name?: string };
  currentTarget: { value: string; name?: string };
}

type DataAttributes = {
  [key: `data-${string}`]: string | number | boolean | undefined;
};

export interface DateFieldProps extends DataAttributes {
  value?: string;
  defaultValue?: string;
  onChange?: (event: FieldChangeEvent) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  id?: string;
  name?: string;
  placeholder?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  onBlur?: React.FocusEventHandler<HTMLElement>;
  onFocus?: React.FocusEventHandler<HTMLElement>;
}

function getLocalTodayIso(): string {
  const now = new Date();
  return formatIsoParts(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export const DateField: React.FC<DateFieldProps> = ({
  value,
  defaultValue = '',
  onChange,
  min,
  max,
  disabled = false,
  required,
  className = '',
  id,
  name,
  placeholder,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  onBlur,
  onFocus,
  ...rest
}) => {
  const isCoarse = useCoarsePointer();
  const { locale, t } = useI18n();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(defaultValue);
  const currentValue = isControlled ? value : internalValue;

  const formatted = useMemo(
    () => (currentValue && isValidIso(currentValue) ? formatDisplayDate(currentValue, locale) : ''),
    [currentValue, locale]
  );

  const [draft, setDraft] = useState<string>(formatted);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setDraft(formatted);
  }, [formatted]);

  const dataAttrs = useMemo(() => {
    const out: Record<string, string | number | boolean | undefined> = {};
    for (const [k, v] of Object.entries(rest)) {
      if (k.startsWith('data-')) out[k] = v;
    }
    return out;
  }, [rest]);

  if (isCoarse) {
    return (
      <input
        type="date"
        id={id}
        name={name}
        min={min}
        max={max}
        disabled={disabled}
        required={required}
        value={isControlled ? value : undefined}
        defaultValue={!isControlled ? defaultValue : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        className={className}
        onBlur={onBlur as React.FocusEventHandler<HTMLInputElement> | undefined}
        onFocus={onFocus as React.FocusEventHandler<HTMLInputElement> | undefined}
        onChange={(event) => {
          const next = event.target.value;
          if (!isControlled) setInternalValue(next);
          onChange?.({
            target: { value: next, name },
            currentTarget: { value: next, name },
          });
        }}
        {...dataAttrs}
      />
    );
  }

  const emitValue = (nextIso: string) => {
    if (!isControlled) setInternalValue(nextIso);
    if (nextIso !== currentValue) {
      onChange?.({
        target: { value: nextIso, name },
        currentTarget: { value: nextIso, name },
      });
    }
  };

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      if (!required) {
        emitValue('');
      } else {
        setDraft(formatted);
      }
      return;
    }
    const parsed = parseTypedDate(trimmed, locale);
    if (parsed && isInRange(parsed, min, max)) {
      emitValue(parsed);
      setDraft(formatDisplayDate(parsed, locale));
    } else {
      setDraft(formatted);
    }
  };

  const todayIso = getLocalTodayIso();
  const resolvedPlaceholder =
    placeholder ?? (locale === 'id' ? t('controls.date.placeholderId') : t('controls.date.placeholderEn'));

  return (
    <>
      {name && (
        <input
          type="hidden"
          name={name}
          value={currentValue}
          disabled={disabled}
          required={required}
        />
      )}
      <div
        ref={wrapperRef}
        data-disabled={disabled ? 'true' : undefined}
        className={`ctl-select ctl-date-field ${className}`.trim()}
        {...dataAttrs}
      >
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="text"
          autoComplete="off"
          disabled={disabled}
          required={required}
          value={draft}
          placeholder={resolvedPlaceholder}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={onFocus as React.FocusEventHandler<HTMLInputElement> | undefined}
          onBlur={(e) => {
            commitDraft();
            onBlur?.(e);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
              setOpen(false);
            } else if (e.key === 'ArrowDown' && e.altKey) {
              e.preventDefault();
              setOpen(true);
            } else if (e.key === 'Escape') {
              setDraft(formatted);
              setOpen(false);
            }
          }}
          className="ctl-date-input"
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={t('controls.date.openCalendar')}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            if (!disabled) setOpen((prev) => !prev);
          }}
          className="ctl-select-chevron"
        >
          <ChevronsUpDown className="w-3 h-3 stroke-[2.25]" aria-hidden="true" />
        </button>
      </div>

      <Popover
        open={open}
        onOpenChange={setOpen}
        triggerRef={wrapperRef}
        matchTriggerWidth={false}
        maxHeight={360}
      >
        <Calendar
          value={currentValue}
          todayIso={todayIso}
          min={min}
          max={max}
          onSelect={(iso) => {
            emitValue(iso);
            setOpen(false);
          }}
          onClear={() => {
            if (!required) emitValue('');
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      </Popover>
    </>
  );
};
