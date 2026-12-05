import React, { useId, useState } from 'react';

export interface ChartSegment {
  id: string;
  label: string;
  value: number;
  color: string;
  hint?: string;
}

/**
 * Interactive SVG donut chart with center readout and hoverable legend.
 * Uses semantic CSS variables so light and dark themes remain crisp.
 */
export const AdminDonutChart: React.FC<{
  segments: ChartSegment[];
  centerValue: string;
  centerLabel: string;
  size?: number;
  strokeWidth?: number;
  ariaLabel: string;
  onSelectSegment?: (id: string) => void;
  formatValue?: (n: number) => string;
}> = ({
  segments,
  centerValue,
  centerLabel,
  size = 128,
  strokeWidth = 14,
  ariaLabel,
  onSelectSegment,
  formatValue = (n) => String(n),
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  const hovered = hoveredId ? segments.find((s) => s.id === hoveredId) ?? null : null;

  let cumulative = 0;
  const arcs = segments
    .filter((s) => s.value > 0)
    .map((seg) => {
      const frac = total > 0 ? seg.value / total : 0;
      const segLen = Math.max(frac * circumference - (segments.length > 1 ? 2 : 0), 0);
      const offset = circumference - cumulative * circumference;
      cumulative += frac;
      return { seg, frac, segLen, offset };
    });

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={ariaLabel}
          className="block -rotate-90"
        >
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="var(--bg-surface-2)"
            strokeWidth={strokeWidth}
          />
          {arcs.map(({ seg, segLen, offset }) => {
            const isHovered = hoveredId === seg.id;
            const dimmed = hoveredId !== null && !isHovered;
            return (
              <circle
                key={seg.id}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHovered ? strokeWidth + 2 : strokeWidth}
                strokeDasharray={`${segLen} ${circumference}`}
                strokeDashoffset={offset}
                strokeLinecap="butt"
                opacity={dimmed ? 0.35 : 1}
                onMouseEnter={() => setHoveredId(seg.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onSelectSegment?.(seg.id)}
                className={onSelectSegment ? 'cursor-pointer transition-all duration-150' : 'transition-all duration-150'}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
          <span className="text-lg font-mono font-bold text-[var(--text-ink)] tabular-nums leading-none">
            {hovered ? formatValue(hovered.value) : centerValue}
          </span>
          <span className="text-[10px] font-medium text-[var(--text-ink-3)] mt-1 truncate max-w-full">
            {hovered ? hovered.label : centerLabel}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-1.5 min-w-0">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          const isHovered = hoveredId === seg.id;
          return (
            <button
              key={seg.id}
              type="button"
              onMouseEnter={() => setHoveredId(seg.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => onSelectSegment?.(seg.id)}
              disabled={!onSelectSegment}
              className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-xs transition-colors ${
                onSelectSegment ? 'cursor-pointer hover:bg-[var(--bg-surface-2)]' : 'cursor-default'
              } ${isHovered ? 'bg-[var(--bg-surface-2)]/80' : ''}`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span className="text-[var(--text-ink-2)] truncate">{seg.label}</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] font-semibold text-[var(--text-ink)] shrink-0">
                {formatValue(seg.value)}
                <span className="text-[var(--text-ink-3)] font-normal ml-1">({pct}%)</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Proportional multi-segment horizontal bar with interactive click-to-filter legend.
 */
export const AdminSegmentedBar: React.FC<{
  segments: ChartSegment[];
  activeId?: string | null;
  onSelect?: (id: string) => void;
  height?: number;
  formatValue?: (n: number) => string;
  showZeroSegments?: boolean;
}> = ({
  segments,
  activeId = null,
  onSelect,
  height = 10,
  formatValue = (n) => String(n),
  showZeroSegments = true,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const legendItems = showZeroSegments ? segments : segments.filter((s) => s.value > 0);

  return (
    <div className="space-y-2.5">
      <div
        className="w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden flex gap-[2px]"
        style={{ height }}
        role="img"
        aria-label={segments.map((s) => `${s.label}: ${s.value}`).join(', ')}
      >
        {total === 0 ? (
          <div className="w-full h-full bg-[var(--bg-surface-3)]/70" />
        ) : (
          segments
            .filter((s) => s.value > 0)
            .map((seg) => {
              const pct = (seg.value / total) * 100;
              const isFocus = hoveredId === seg.id || activeId === seg.id;
              const dimmed =
                (hoveredId !== null && hoveredId !== seg.id) ||
                (activeId !== null && activeId !== '' && activeId !== seg.id);
              return (
                <button
                  key={seg.id}
                  type="button"
                  title={`${seg.label}: ${formatValue(seg.value)} (${Math.round(pct)}%)`}
                  onMouseEnter={() => setHoveredId(seg.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onSelect?.(seg.id)}
                  disabled={!onSelect}
                  style={{
                    width: `${Math.max(pct, 2)}%`,
                    backgroundColor: seg.color,
                    opacity: dimmed ? 0.35 : 1,
                  }}
                  className={`h-full transition-opacity duration-150 first:rounded-l-full last:rounded-r-full ${
                    onSelect ? 'cursor-pointer' : 'cursor-default'
                  } ${isFocus ? 'brightness-110' : ''}`}
                />
              );
            })
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {legendItems.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          const isActive = activeId === seg.id;
          return (
            <button
              key={seg.id}
              type="button"
              onMouseEnter={() => setHoveredId(seg.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => onSelect?.(seg.id)}
              disabled={!onSelect}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[11px] transition-colors ${
                onSelect ? 'cursor-pointer hover:bg-[var(--bg-surface-2)]' : 'cursor-default'
              } ${
                isActive
                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                  : 'text-[var(--text-ink-2)]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: seg.color }}
                aria-hidden="true"
              />
              <span>{seg.label}</span>
              <span className="font-mono tabular-nums font-semibold text-[var(--text-ink)]">
                {formatValue(seg.value)}
              </span>
              {total > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-[var(--text-ink-3)]">
                  {pct}%
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export interface HorizontalBarItem {
  id: string;
  label: string;
  sublabel?: string;
  value: number;
  color?: string;
  monoLabel?: boolean;
}

/**
 * Ranked horizontal bar chart with optional click-to-filter behavior.
 */
export const AdminHorizontalBarChart: React.FC<{
  items: HorizontalBarItem[];
  activeId?: string | null;
  onSelect?: (id: string) => void;
  formatValue?: (n: number) => string;
  emptyLabel?: string;
  maxItems?: number;
}> = ({
  items,
  activeId = null,
  onSelect,
  formatValue = (n) => String(n),
  emptyLabel = '—',
  maxItems = 6,
}) => {
  const sliced = items.slice(0, maxItems);
  const maxVal = sliced.reduce((m, item) => Math.max(m, item.value), 0);
  const total = sliced.reduce((sum, item) => sum + item.value, 0);

  if (sliced.length === 0 || maxVal === 0) {
    return (
      <div className="py-6 text-center text-xs text-[var(--text-ink-3)]">{emptyLabel}</div>
    );
  }

  return (
    <div className="space-y-2">
      {sliced.map((item) => {
        const widthPct = Math.max(4, Math.round((item.value / maxVal) * 100));
        const sharePct = total > 0 ? Math.round((item.value / total) * 100) : 0;
        const isActive = activeId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            disabled={!onSelect}
            onClick={() => onSelect?.(item.id)}
            className={`w-full text-left rounded-xl px-2.5 py-2 transition-colors border ${
              isActive
                ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)]'
                : 'border-transparent hover:bg-[var(--bg-surface-2)]/70'
            } ${onSelect ? 'cursor-pointer' : 'cursor-default'}`}
          >
            <div className="flex items-baseline justify-between gap-2 text-xs mb-1.5">
              <div className="min-w-0 flex items-baseline gap-1.5">
                <span
                  className={`truncate font-medium ${
                    item.monoLabel ? 'font-mono text-[11px]' : ''
                  } ${isActive ? 'text-[var(--brand-text)] font-semibold' : 'text-[var(--text-ink)]'}`}
                  title={item.label}
                >
                  {item.label}
                </span>
                {item.sublabel && (
                  <span className="text-[10px] text-[var(--text-ink-3)] truncate">
                    {item.sublabel}
                  </span>
                )}
              </div>
              <span className="font-mono tabular-nums text-[11px] font-semibold text-[var(--text-ink)] shrink-0">
                {formatValue(item.value)}
                <span className="text-[10px] font-normal text-[var(--text-ink-3)] ml-1">
                  ({sharePct}%)
                </span>
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: item.color ?? 'var(--brand-action)',
                }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
};

export interface TimelineBucket {
  id: string;
  label: string;
  value: number;
  secondaryValue?: number;
}

/**
 * Compact interactive SVG bar/area timeline chart for error volume & audit activity.
 */
export const AdminTimelineChart: React.FC<{
  buckets: TimelineBucket[];
  color?: string;
  secondaryColor?: string;
  height?: number;
  ariaLabel: string;
  valueSuffix?: string;
  formatValue?: (n: number) => string;
  emptyLabel?: string;
}> = ({
  buckets,
  color = 'var(--brand-action)',
  secondaryColor = 'var(--semantic-info)',
  height = 128,
  ariaLabel,
  valueSuffix = '',
  formatValue = (n) => String(n),
  emptyLabel = '—',
}) => {
  const gradId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = buckets.reduce(
    (m, b) => Math.max(m, b.value + (b.secondaryValue ?? 0)),
    0
  );

  if (buckets.length === 0 || maxVal === 0) {
    return (
      <div
        className="flex items-center justify-center text-xs text-[var(--text-ink-3)]"
        style={{ height }}
      >
        {emptyLabel}
      </div>
    );
  }

  const width = 520;
  const padLeft = 32;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / Math.max(1, buckets.length);
  const barW = Math.max(6, Math.min(26, slotW * 0.6));
  const activeIdx = hoveredIdx !== null ? hoveredIdx : buckets.length - 1;
  const activeBucket = buckets[activeIdx];
  const tickStride = buckets.length <= 8 ? 1 : buckets.length <= 16 ? 2 : 4;

  return (
    <div className="space-y-1.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full block select-none"
        style={{ height }}
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.95" />
            <stop offset="100%" stopColor={color} stopOpacity="0.55" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((frac) => {
          const y = padTop + plotH - frac * plotH;
          const tickVal = Math.round(maxVal * frac);
          return (
            <g key={frac}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
                strokeDasharray={frac === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                fill="var(--text-ink-3)"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatValue(tickVal)}
              </text>
            </g>
          );
        })}

        {buckets.map((b, idx) => {
          const total = b.value + (b.secondaryValue ?? 0);
          const cx = padLeft + slotW * idx + slotW / 2;
          const totalH = total > 0 ? Math.max(3, (total / maxVal) * plotH) : 0;
          const primaryH = total > 0 ? (b.value / total) * totalH : 0;
          const secH = Math.max(0, totalH - primaryH);
          const yTop = padTop + plotH - totalH;
          const isActive = hoveredIdx === idx;
          const showTick = idx === 0 || idx === buckets.length - 1 || idx % tickStride === 0;

          return (
            <g
              key={b.id}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={padLeft + slotW * idx}
                y={padTop}
                width={slotW}
                height={plotH}
                fill={isActive ? 'var(--bg-surface-2)' : 'transparent'}
                opacity={isActive ? 0.55 : 0}
                rx={4}
              />
              {secH > 0 && (
                <rect
                  x={cx - barW / 2}
                  y={yTop}
                  width={barW}
                  height={secH}
                  rx={Math.min(3, barW / 2)}
                  fill={secondaryColor}
                  opacity={hoveredIdx === null || isActive ? 0.9 : 0.45}
                />
              )}
              {primaryH > 0 && (
                <rect
                  x={cx - barW / 2}
                  y={yTop + secH}
                  width={barW}
                  height={primaryH}
                  rx={Math.min(3, barW / 2)}
                  fill={`url(#${gradId})`}
                  opacity={hoveredIdx === null || isActive ? 1 : 0.5}
                />
              )}
              {showTick && (
                <text
                  x={cx}
                  y={height - 6}
                  textAnchor="middle"
                  fill={isActive ? 'var(--text-ink)' : 'var(--text-ink-3)'}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {b.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {activeBucket && (
        <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-[var(--border-subtle)]">
          <span className="font-mono text-[var(--text-ink-2)]">{activeBucket.label}</span>
          <span className="font-mono tabular-nums font-semibold text-[var(--text-ink)]">
            {formatValue(activeBucket.value + (activeBucket.secondaryValue ?? 0))}
            {valueSuffix ? ` ${valueSuffix}` : ''}
          </span>
        </div>
      )}
    </div>
  );
};

/**
 * Compact circular radial gauge for health/readiness percentages.
 */
export const AdminMiniRing: React.FC<{
  pct: number;
  color: string;
  size?: number;
  strokeWidth?: number;
  label?: string;
}> = ({ pct, color, size = 40, strokeWidth = 4.5, label }) => {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const dash = (clamped / 100) * c;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 block">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--bg-surface-2)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${dash} ${c}`}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-bold text-[var(--text-ink)] tabular-nums">
        {label ?? `${Math.round(clamped)}%`}
      </span>
    </div>
  );
};
