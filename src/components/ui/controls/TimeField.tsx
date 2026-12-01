import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { isValidTime } from '../../../shared/controls/dateFormat';
import type { FieldChangeEvent } from './DateField';
import { useCoarsePointer } from './useCoarsePointer';

type DataAttributes = {
  [key: `data-${string}`]: string | number | boolean | undefined;
};

export interface TimeFieldProps extends DataAttributes {
  value?: string;
  defaultValue?: string;
  onChange?: (event: FieldChangeEvent) => void;
  min?: string;
  max?: string;
  step?: number; // seconds, matching native <input type="time">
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

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function clampTime(hhmm: string, min?: string, max?: string): string {
  let mins = toMinutes(hhmm);
  if (min && isValidTime(min)) mins = Math.max(mins, toMinutes(min));
  if (max && isValidTime(max)) mins = Math.min(mins, toMinutes(max));
  return fromMinutes(mins);
}

export const TimeField: React.FC<TimeFieldProps> = ({
  value,
  defaultValue = '',
  onChange,
  min,
  max,
  step = 60,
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
  const { locale, t } = useI18n();
  const use12h = locale === 'en';
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(defaultValue);
  const currentValue = isControlled ? value : internalValue;
  const [activeSeg, setActiveSeg] = useState<'hour' | 'minute' | 'meridiem'>('hour');
  const digitBufRef = useRef<string>('');
  const hourRef = useRef<HTMLSpanElement>(null);
  const minRef = useRef<HTMLSpanElement>(null);
  const merRef = useRef<HTMLSpanElement>(null);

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
        type="time"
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

  const valid = isValidTime(currentValue);
  const [rawH, rawM] = valid ? currentValue.split(':').map(Number) : [0, 0];
  const isPm = rawH >= 12;
  const displayHour = valid
    ? use12h
      ? String(rawH % 12 === 0 ? 12 : rawH % 12).padStart(2, '0')
      : String(rawH).padStart(2, '0')
    : '--';
  const displayMin = valid ? String(rawM).padStart(2, '0') : '--';
  const minuteStep = Math.max(1, Math.round(step / 60));

  const emit = (next: string) => {
    const finalVal = next ? clampTime(next, min, max) : '';
    if (!isControlled) setInternalValue(finalVal);
    if (finalVal !== currentValue) {
      onChange?.({
        target: { value: finalVal, name },
        currentTarget: { value: finalVal, name },
      });
    }
  };

  const stepActive = (dir: 1 | -1) => {
    if (disabled) return;
    const baseH = valid ? rawH : 9;
    const baseM = valid ? rawM : 0;
    if (activeSeg === 'hour') {
      const nextH = (baseH + dir + 24) % 24;
      emit(`${String(nextH).padStart(2, '0')}:${String(baseM).padStart(2, '0')}`);
    } else if (activeSeg === 'minute') {
      emit(fromMinutes(baseH * 60 + baseM + dir * minuteStep));
    } else {
      const nextH = (baseH + 12) % 24;
      emit(`${String(nextH).padStart(2, '0')}:${String(baseM).padStart(2, '0')}`);
    }
  };

  const handleSegmentKeyDown = (
    seg: 'hour' | 'minute' | 'meridiem',
    e: React.KeyboardEvent<HTMLSpanElement>
  ) => {
    if (disabled) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      digitBufRef.current = '';
      stepActive(1);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      digitBufRef.current = '';
      stepActive(-1);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      digitBufRef.current = '';
      if (seg === 'hour') minRef.current?.focus();
      else if (seg === 'minute' && use12h) merRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      digitBufRef.current = '';
      if (seg === 'meridiem') minRef.current?.focus();
      else if (seg === 'minute') hourRef.current?.focus();
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      digitBufRef.current = '';
      if (!required) emit('');
      return;
    }
    if (seg === 'meridiem' && (e.key.toLowerCase() === 'a' || e.key.toLowerCase() === 'p')) {
      e.preventDefault();
      const baseH = valid ? rawH : 9;
      const baseM = valid ? rawM : 0;
      const wantPm = e.key.toLowerCase() === 'p';
      const nextH = wantPm ? (baseH % 12) + 12 : baseH % 12;
      emit(`${String(nextH).padStart(2, '0')}:${String(baseM).padStart(2, '0')}`);
      return;
    }
    if (/^\d$/.test(e.key) && (seg === 'hour' || seg === 'minute')) {
      e.preventDefault();
      const nextBuf = (digitBufRef.current + e.key).slice(-2);
      const num = Number(nextBuf);
      const baseH = valid ? rawH : 0;
      const baseM = valid ? rawM : 0;

      if (seg === 'hour') {
        const maxH = use12h ? 12 : 23;
        const val = num <= maxH ? num : Number(e.key);
        digitBufRef.current = num <= maxH && nextBuf.length === 1 ? nextBuf : '';
        let h24 = val;
        if (use12h) {
          const clamped12 = Math.max(1, Math.min(12, val || 12));
          h24 = isPm ? (clamped12 === 12 ? 12 : clamped12 + 12) : clamped12 === 12 ? 0 : clamped12;
        }
        emit(`${String(h24).padStart(2, '0')}:${String(baseM).padStart(2, '0')}`);
        if (nextBuf.length >= 2 || val > (use12h ? 1 : 2)) {
          digitBufRef.current = '';
          minRef.current?.focus();
        }
      } else {
        const val = num <= 59 ? num : Number(e.key);
        digitBufRef.current = num <= 59 && nextBuf.length === 1 ? nextBuf : '';
        emit(`${String(baseH).padStart(2, '0')}:${String(val).padStart(2, '0')}`);
        if (nextBuf.length >= 2 || val > 5) {
          digitBufRef.current = '';
          if (use12h) merRef.current?.focus();
        }
      }
    }
  };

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
        id={id}
        role="group"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        data-disabled={disabled ? 'true' : undefined}
        className={`ctl-select ctl-time-field ${className}`.trim()}
        onFocus={onFocus as React.FocusEventHandler<HTMLDivElement> | undefined}
        onBlur={onBlur as React.FocusEventHandler<HTMLDivElement> | undefined}
        {...dataAttrs}
      >
        <div className="ctl-time-segments">
          <span
            ref={hourRef}
            role="spinbutton"
            tabIndex={disabled ? -1 : 0}
            aria-label={t('controls.time.hour')}
            aria-valuenow={valid ? rawH : undefined}
            aria-valuemin={use12h ? 1 : 0}
            aria-valuemax={use12h ? 12 : 23}
            onFocus={() => {
              digitBufRef.current = '';
              setActiveSeg('hour');
            }}
            onKeyDown={(e) => handleSegmentKeyDown('hour', e)}
            className="ctl-time-seg"
          >
            {displayHour}
          </span>
          <span aria-hidden="true" className="ctl-time-colon">:</span>
          <span
            ref={minRef}
            role="spinbutton"
            tabIndex={disabled ? -1 : 0}
            aria-label={t('controls.time.minute')}
            aria-valuenow={valid ? rawM : undefined}
            aria-valuemin={0}
            aria-valuemax={59}
            onFocus={() => {
              digitBufRef.current = '';
              setActiveSeg('minute');
            }}
            onKeyDown={(e) => handleSegmentKeyDown('minute', e)}
            className="ctl-time-seg"
          >
            {displayMin}
          </span>
          {use12h && (
            <span
              ref={merRef}
              role="spinbutton"
              tabIndex={disabled ? -1 : 0}
              aria-label={t('controls.time.meridiem')}
              aria-valuetext={valid ? (isPm ? 'PM' : 'AM') : ''}
              onFocus={() => {
                digitBufRef.current = '';
                setActiveSeg('meridiem');
              }}
              onKeyDown={(e) => handleSegmentKeyDown('meridiem', e)}
              className="ctl-time-seg ctl-time-mer"
            >
              {valid ? (isPm ? 'PM' : 'AM') : '--'}
            </span>
          )}
        </div>

        <div className="ctl-time-stepper" aria-hidden="true">
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => stepActive(1)}
            className="ctl-time-step-btn"
          >
            <ChevronUp className="w-2.5 h-2.5 stroke-[2.5]" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => stepActive(-1)}
            className="ctl-time-step-btn"
          >
            <ChevronDown className="w-2.5 h-2.5 stroke-[2.5]" />
          </button>
        </div>
      </div>
    </>
  );
};
