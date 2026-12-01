import React, { useEffect, useMemo, useState } from 'react';
import { DateField, type FieldChangeEvent } from './DateField';
import { TimeField } from './TimeField';
import { useCoarsePointer } from './useCoarsePointer';

type DataAttributes = {
  [key: `data-${string}`]: string | number | boolean | undefined;
};

export interface DateTimeFieldProps extends DataAttributes {
  value?: string;
  defaultValue?: string;
  onChange?: (event: FieldChangeEvent) => void;
  min?: string;
  max?: string;
  step?: number;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  id?: string;
  name?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  onBlur?: React.FocusEventHandler<HTMLElement>;
  onFocus?: React.FocusEventHandler<HTMLElement>;
}

function splitDateTime(val?: string): { date: string; time: string } {
  if (!val || !val.includes('T')) return { date: '', time: '' };
  const [datePart, timePart] = val.split('T');
  return { date: datePart ?? '', time: (timePart ?? '').slice(0, 5) };
}

export const DateTimeField: React.FC<DateTimeFieldProps> = ({
  value,
  defaultValue = '',
  onChange,
  min,
  max,
  step,
  disabled = false,
  required,
  className = '',
  id,
  name,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  onBlur,
  onFocus,
  ...rest
}) => {
  const isCoarse = useCoarsePointer();
  const isControlled = value !== undefined;
  const [internalVal, setInternalVal] = useState<string>(defaultValue);
  const currentVal = isControlled ? value : internalVal;

  const parsed = splitDateTime(currentVal);
  const [draftDate, setDraftDate] = useState<string>(parsed.date);
  const [draftTime, setDraftTime] = useState<string>(parsed.time);

  useEffect(() => {
    const next = splitDateTime(currentVal);
    if (next.date || next.time) {
      setDraftDate(next.date);
      setDraftTime(next.time);
    } else if (!currentVal && !draftDate && !draftTime) {
      setDraftDate('');
      setDraftTime('');
    }
  }, [currentVal]);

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
        type="datetime-local"
        id={id}
        name={name}
        min={min}
        max={max}
        step={step}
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
          if (!isControlled) setInternalVal(next);
          onChange?.({
            target: { value: next, name },
            currentTarget: { value: next, name },
          });
        }}
        {...dataAttrs}
      />
    );
  }

  const minSplit = splitDateTime(min);
  const maxSplit = splitDateTime(max);

  const emitCombined = (nextDate: string, nextTime: string) => {
    const combined = nextDate && nextTime ? `${nextDate}T${nextTime}` : '';
    if (!isControlled) setInternalVal(combined);
    if (combined !== currentVal) {
      onChange?.({
        target: { value: combined, name },
        currentTarget: { value: combined, name },
      });
    }
  };

  return (
    <>
      {name && (
        <input
          type="hidden"
          name={name}
          value={currentVal}
          disabled={disabled}
          required={required}
        />
      )}
      <div
        role="group"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        className={`inline-flex items-center gap-1.5 ${className}`.trim()}
        {...dataAttrs}
      >
        <DateField
          id={id}
          value={draftDate}
          min={minSplit.date || undefined}
          max={maxSplit.date || undefined}
          disabled={disabled}
          required={required}
          onFocus={onFocus}
          onBlur={onBlur}
          onChange={(e) => {
            const nextDate = e.target.value;
            setDraftDate(nextDate);
            emitCombined(nextDate, draftTime);
          }}
          className="flex-1 min-w-[132px]"
        />
        <TimeField
          value={draftTime}
          min={draftDate && draftDate === minSplit.date ? minSplit.time : undefined}
          max={draftDate && draftDate === maxSplit.date ? maxSplit.time : undefined}
          step={step}
          disabled={disabled}
          required={required}
          onFocus={onFocus}
          onBlur={onBlur}
          onChange={(e) => {
            const nextTime = e.target.value;
            setDraftTime(nextTime);
            emitCombined(draftDate, nextTime);
          }}
          className="w-[106px] shrink-0"
        />
      </div>
    </>
  );
};
