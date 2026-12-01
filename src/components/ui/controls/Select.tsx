import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import {
  firstEnabledIndex,
  jumpEnabledIndex,
  lastEnabledIndex,
  matchTypeAhead,
  nextEnabledIndex,
  parseOptionItems,
  previousEnabledIndex,
  type SelectOptionInput,
} from '../../../shared/controls/selectItems';
import { Popover } from './Popover';
import { useCoarsePointer } from './useCoarsePointer';

export interface SelectChangeEvent {
  target: { value: string; name?: string };
  currentTarget: { value: string; name?: string };
}

type DataAttributes = {
  [key: `data-${string}`]: string | number | boolean | undefined;
};

export interface SelectProps extends DataAttributes {
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: SelectChangeEvent) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  name?: string;
  title?: string;
  required?: boolean;
  autoFocus?: boolean;
  sizeVariant?: 'compact' | 'comfortable';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  onBlur?: React.FocusEventHandler<HTMLElement>;
  onFocus?: React.FocusEventHandler<HTMLElement>;
  children?: React.ReactNode;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function collectOptionInputs(
  children: React.ReactNode,
  group?: string,
  out: SelectOptionInput[] = []
): SelectOptionInput[] {
  React.Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (Array.isArray(child)) {
      collectOptionInputs(child, group, out);
      return;
    }
    if (!React.isValidElement(child)) return;

    if (child.type === React.Fragment) {
      const fragProps = child.props as { children?: React.ReactNode };
      collectOptionInputs(fragProps.children, group, out);
      return;
    }

    if (child.type === 'optgroup') {
      const props = child.props as {
        label?: string;
        disabled?: boolean;
        children?: React.ReactNode;
      };
      const groupInputs: SelectOptionInput[] = [];
      collectOptionInputs(props.children, props.label ?? '', groupInputs);
      for (const item of groupInputs) {
        out.push({
          ...item,
          disabled: Boolean(props.disabled || item.disabled),
        });
      }
      return;
    }

    if (child.type === 'option') {
      const props = child.props as {
        value?: string | number;
        disabled?: boolean;
        children?: React.ReactNode;
      };
      const label = extractText(props.children);
      const value = props.value !== undefined ? String(props.value) : label;
      out.push({
        value,
        label,
        disabled: Boolean(props.disabled),
        group,
      });
    }
  });
  return out;
}

export const Select: React.FC<SelectProps> = ({
  value,
  defaultValue,
  onChange,
  disabled = false,
  className = '',
  id,
  name,
  title,
  required,
  autoFocus,
  sizeVariant = 'compact',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  onBlur,
  onFocus,
  children,
  ...rest
}) => {
  const isCoarse = useCoarsePointer();
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const typeAheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: '',
    timer: null,
  });

  const dataAttrs = useMemo(() => {
    const out: Record<string, string | number | boolean | undefined> = {};
    for (const [k, v] of Object.entries(rest)) {
      if (k.startsWith('data-')) out[k] = v;
    }
    return out;
  }, [rest]);

  const { options, entries } = useMemo(() => {
    const raw = collectOptionInputs(children);
    return parseOptionItems(raw);
  }, [children]);

  // Native selects accept numbers for value; normalise to strings so option values compare equal.
  const valueStr = value === undefined ? undefined : String(value);
  const defaultStr = defaultValue === undefined ? undefined : String(defaultValue);
  const isControlled = valueStr !== undefined;
  const [internalValue, setInternalValue] = useState<string>(
    defaultStr ?? options[0]?.value ?? ''
  );
  const currentValue = isControlled ? valueStr : internalValue;

  const selectedIndex = useMemo(
    () => options.findIndex((item) => item.value === currentValue),
    [options, currentValue]
  );

  const [open, setOpen] = useState(false);
  const [restoreFocus, setRestoreFocus] = useState(true);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    selectedIndex >= 0 ? selectedIndex : firstEnabledIndex(options)
  );

  useEffect(() => {
    return () => {
      if (typeAheadRef.current.timer !== null) {
        window.clearTimeout(typeAheadRef.current.timer);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const targetIdx =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : firstEnabledIndex(options);
    setActiveIndex(targetIdx);
    const raf = window.requestAnimationFrame(() => {
      if (targetIdx >= 0) {
        optionRefs.current.get(targetIdx)?.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, selectedIndex, options]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current.get(activeIndex)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  if (isCoarse) {
    return (
      <select
        id={id}
        name={name}
        title={title}
        required={required}
        autoFocus={autoFocus}
        disabled={disabled}
        value={isControlled ? valueStr : undefined}
        defaultValue={!isControlled ? defaultStr : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        className={className}
        onBlur={onBlur as React.FocusEventHandler<HTMLSelectElement> | undefined}
        onFocus={onFocus as React.FocusEventHandler<HTMLSelectElement> | undefined}
        onChange={(event) => {
          const next = event.target.value;
          if (!isControlled) setInternalValue(next);
          onChange?.({
            target: { value: next, name },
            currentTarget: { value: next, name },
          });
        }}
        {...dataAttrs}
      >
        {children}
      </select>
    );
  }

  const commitIndex = (idx: number, shouldRestoreFocus = true) => {
    const item = options[idx];
    if (!item || item.disabled) return;
    if (!isControlled) setInternalValue(item.value);
    if (item.value !== currentValue) {
      onChange?.({
        target: { value: item.value, name },
        currentTarget: { value: item.value, name },
      });
    }
    setRestoreFocus(shouldRestoreFocus);
    setOpen(false);
  };

  const handleTypeAhead = (key: string) => {
    if (typeAheadRef.current.timer !== null) {
      window.clearTimeout(typeAheadRef.current.timer);
    }
    const nextBuffer = typeAheadRef.current.buffer + key;
    typeAheadRef.current.buffer = nextBuffer;
    typeAheadRef.current.timer = window.setTimeout(() => {
      typeAheadRef.current.buffer = '';
      typeAheadRef.current.timer = null;
    }, 500);

    const matched = matchTypeAhead(options, nextBuffer, activeIndex);
    if (matched >= 0) {
      setActiveIndex(matched);
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!open) {
      if (
        event.key === 'Enter' ||
        event.key === ' ' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        (event.altKey && event.key === 'ArrowDown')
      ) {
        event.preventDefault();
        setRestoreFocus(true);
        setOpen(true);
      }
      return;
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex((prev) => nextEnabledIndex(options, prev));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex((prev) => previousEnabledIndex(options, prev));
        return;
      case 'Home':
        event.preventDefault();
        setActiveIndex(firstEnabledIndex(options));
        return;
      case 'End':
        event.preventDefault();
        setActiveIndex(lastEnabledIndex(options));
        return;
      case 'PageDown':
        event.preventDefault();
        setActiveIndex((prev) => jumpEnabledIndex(options, prev, 10));
        return;
      case 'PageUp':
        event.preventDefault();
        setActiveIndex((prev) => jumpEnabledIndex(options, prev, -10));
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (activeIndex >= 0) commitIndex(activeIndex, true);
        return;
      case 'Escape':
        event.preventDefault();
        setRestoreFocus(true);
        setOpen(false);
        return;
      case 'Tab':
        if (activeIndex >= 0) {
          commitIndex(activeIndex, false);
        } else {
          setRestoreFocus(false);
          setOpen(false);
        }
        return;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault();
          handleTypeAhead(event.key);
        }
    }
  };

  const selectedLabel =
    selectedIndex >= 0 ? options[selectedIndex].label : options[0]?.label ?? '';
  const activeOptionId =
    open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined;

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
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        title={title}
        autoFocus={autoFocus}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-required={required || undefined}
        onClick={() => {
          if (disabled) return;
          setRestoreFocus(true);
          setOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        onFocus={onFocus as React.FocusEventHandler<HTMLButtonElement> | undefined}
        onBlur={onBlur as React.FocusEventHandler<HTMLButtonElement> | undefined}
        className={`ctl-select ${
          sizeVariant === 'comfortable' ? 'ctl-select-comfortable' : ''
        } ${className}`.trim()}
        {...dataAttrs}
      >
        <span className="ctl-select-label">{selectedLabel}</span>
        <span className="ctl-select-chevron" aria-hidden="true">
          <ChevronsUpDown className="w-3 h-3 stroke-[2.25]" />
        </span>
      </button>

      <Popover
        open={open}
        onOpenChange={(next) => {
          setRestoreFocus(true);
          setOpen(next);
        }}
        triggerRef={triggerRef}
        restoreFocusOnClose={restoreFocus}
      >
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className="outline-none"
        >
          {entries.map((entry, idx) => {
            if (entry.kind === 'group') {
              return (
                <div
                  key={`grp-${entry.label}-${idx}`}
                  role="presentation"
                  className={`ctl-menu-group ${idx > 0 ? 'ctl-menu-group-sep' : ''}`.trim()}
                >
                  {entry.label}
                </div>
              );
            }
            const isSelected = entry.index === selectedIndex;
            const isHighlighted = entry.index === activeIndex;
            return (
              <div
                key={`opt-${entry.index}-${entry.value}`}
                ref={(el) => {
                  if (el) optionRefs.current.set(entry.index, el);
                  else optionRefs.current.delete(entry.index);
                }}
                id={`${listboxId}-opt-${entry.index}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={entry.disabled || undefined}
                data-highlighted={isHighlighted ? 'true' : undefined}
                data-disabled={entry.disabled ? 'true' : undefined}
                onMouseEnter={() => {
                  if (!entry.disabled) setActiveIndex(entry.index);
                }}
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  if (!entry.disabled) commitIndex(entry.index, true);
                }}
                className="ctl-menu-option"
              >
                <span className="ctl-menu-check" aria-hidden="true">
                  {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                </span>
                <span className="truncate">{entry.label}</span>
              </div>
            );
          })}
        </div>
      </Popover>
    </>
  );
};
