import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import {
  BONUS_COLOR,
  formatWeightNumber,
  REMAINDER_COLOR,
  type KomponenMainItem,
} from '../../shared/penilaianComponents';
import { useT } from '../../i18n';

export interface WeightDonutCardProps {
  mainItems: readonly KomponenMainItem[];
  totalMainWeightPct: number;
  remainingWeightPct: number;
  isBalanced: boolean;
  totalBonusMax: number;
  hoveredKey: string | null;
  onHoverChange: (key: string | null) => void;
}

const SIZE = 212;
const CENTER = SIZE / 2;
const RADIUS = 78;
const STROKE_WIDTH = 22;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface DonutSlice {
  key: string;
  title: string;
  weight: number;
  color: string;
  dashLength: number;
  dashOffset: number;
  isRemainder?: boolean;
}

export const WeightDonutCard: React.FC<WeightDonutCardProps> = ({
  mainItems,
  totalMainWeightPct,
  remainingWeightPct,
  isBalanced,
  totalBonusMax,
  hoveredKey,
  onHoverChange,
}) => {
  const t = useT();

  const slices = useMemo<DonutSlice[]>(() => {
    const positiveItems = mainItems.filter((item) => item.weight > 0);
    const total = Math.max(100, totalMainWeightPct);
    const gapPx = positiveItems.length > 1 || remainingWeightPct > 0 ? 2.5 : 0;
    let cumulative = 0;
    const list: DonutSlice[] = [];

    for (const item of positiveItems) {
      const rawLength = (item.weight / total) * CIRCUMFERENCE;
      const dashLength = Math.max(0, rawLength - gapPx);
      list.push({
        key: item.key,
        title: item.title,
        weight: item.weight,
        color: item.color,
        dashLength,
        dashOffset: -cumulative,
      });
      cumulative += rawLength;
    }

    if (remainingWeightPct > 0.01) {
      const rawRem = (remainingWeightPct / total) * CIRCUMFERENCE;
      list.push({
        key: '__remainder__',
        title: t('penilaian.komponen.unallocated'),
        weight: remainingWeightPct,
        color: REMAINDER_COLOR,
        dashLength: Math.max(0, rawRem - gapPx),
        dashOffset: -cumulative,
        isRemainder: true,
      });
    }

    return list;
  }, [mainItems, totalMainWeightPct, remainingWeightPct, t]);

  const hoveredItem = useMemo(
    () => (hoveredKey ? mainItems.find((item) => item.key === hoveredKey) ?? null : null),
    [hoveredKey, mainItems]
  );

  return (
    <aside className="lg:sticky lg:top-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-5">
      {/* Interactive SVG Donut */}
      <div className="relative flex items-center justify-center">
        <svg
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="overflow-visible"
          role="img"
          aria-label={`${formatWeightNumber(totalMainWeightPct)}%`}
        >
          {/* Base subtle track */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            stroke="var(--bg-surface-2)"
            strokeWidth={STROKE_WIDTH}
          />

          {/* Slices rotated to start at 12 o'clock */}
          <g transform={`rotate(-90 ${CENTER} ${CENTER})`}>
            {slices.map((slice) => {
              const isHovered = !slice.isRemainder && hoveredKey === slice.key;
              const isDimmed =
                Boolean(hoveredKey) && !slice.isRemainder && hoveredKey !== slice.key;
              return (
                <circle
                  key={slice.key}
                  cx={CENTER}
                  cy={CENTER}
                  r={RADIUS}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={isHovered ? STROKE_WIDTH + 4 : STROKE_WIDTH}
                  strokeDasharray={
                    slice.isRemainder
                      ? `${slice.dashLength} ${CIRCUMFERENCE}`
                      : `${slice.dashLength} ${CIRCUMFERENCE}`
                  }
                  strokeDashoffset={slice.dashOffset}
                  strokeLinecap="butt"
                  opacity={slice.isRemainder ? 0.85 : isDimmed ? 0.35 : 1}
                  className={
                    slice.isRemainder
                      ? 'transition-all duration-200'
                      : 'cursor-pointer transition-all duration-200'
                  }
                  onMouseEnter={() => {
                    if (!slice.isRemainder) onHoverChange(slice.key);
                  }}
                  onMouseLeave={() => {
                    if (!slice.isRemainder) onHoverChange(null);
                  }}
                />
              );
            })}
          </g>
        </svg>

        {/* Donut Center Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          {hoveredItem ? (
            <>
              <span className="font-mono tabular-nums text-3xl font-bold tracking-tight text-[var(--text-ink)] leading-none">
                {formatWeightNumber(hoveredItem.weight)}%
              </span>
              <span className="mt-1.5 text-xs font-medium text-[var(--text-ink-2)] max-w-[118px] truncate">
                {hoveredItem.title}
              </span>
            </>
          ) : (
            <>
              <span className="font-mono tabular-nums text-3xl font-bold tracking-tight text-[var(--text-ink)] leading-none">
                {formatWeightNumber(totalMainWeightPct)}%
              </span>
              {isBalanced ? (
                <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#16a34a]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#16a34a]">
                  <Check className="w-3 h-3" aria-hidden="true" />
                  {t('penilaian.komponen.completeBadge')}
                </span>
              ) : (
                <span className="mt-2 inline-flex items-center rounded-full bg-[#d97706]/12 px-2.5 py-0.5 text-[11px] font-semibold font-mono tabular-nums text-[#d97706]">
                  {t('penilaian.komponen.remainingBadge', {
                    remaining: formatWeightNumber(remainingWeightPct),
                  })}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Compact Legend */}
      <div className="space-y-1">
        {mainItems.map((item) => {
          const active = hoveredKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onMouseEnter={() => onHoverChange(item.key)}
              onMouseLeave={() => onHoverChange(null)}
              onFocus={() => onHoverChange(item.key)}
              onBlur={() => onHoverChange(null)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                active
                  ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                  : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]/70'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium text-[var(--text-ink)] truncate">
                  {item.title}
                </span>
              </span>
              <span className="font-mono tabular-nums text-xs font-semibold text-[var(--text-ink)] shrink-0">
                {formatWeightNumber(item.weight)}%
              </span>
            </button>
          );
        })}

        {remainingWeightPct > 0.01 && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-[var(--text-ink-3)]">
            <span className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 border border-dashed border-[var(--border-strong)]"
                style={{ backgroundColor: REMAINDER_COLOR }}
                aria-hidden="true"
              />
              <span className="truncate">{t('penilaian.komponen.unallocated')}</span>
            </span>
            <span className="font-mono tabular-nums font-medium shrink-0">
              {formatWeightNumber(remainingWeightPct)}%
            </span>
          </div>
        )}
      </div>

      {/* Bonus Summary Footer (outside 100%) */}
      {totalBonusMax > 0 && (
        <div className="pt-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-ink-2)]">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: BONUS_COLOR }}
              aria-hidden="true"
            />
            <span className="font-mono tabular-nums">
              {t('penilaian.komponen.bonusSummary', { max: formatWeightNumber(totalBonusMax) })}
            </span>
          </span>
        </div>
      )}
    </aside>
  );
};
