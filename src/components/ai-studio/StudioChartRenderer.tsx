import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  PieChart,
  Table2,
  TrendingUp,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useI18n } from '../../i18n';
import { chartSpecToCsv, type StudioChartSpec, type StudioChartType } from './studioArtifacts';

interface StudioChartRendererProps {
  spec: StudioChartSpec;
}

const SERIES_PALETTE_LIGHT = [
  '#b3261e', // Laras crimson
  '#175cd3', // Info blue
  '#067647', // Success emerald
  '#b54708', // Warning amber
  '#6d28d9', // Accent violet
  '#4b5565', // Neutral slate
];

const SERIES_PALETTE_DARK = [
  '#f07168',
  '#84adff',
  '#3dd68c',
  '#f5a524',
  '#c4b5fd',
  '#98a4b3',
];

function formatNumber(n: number, unit?: string): string {
  const formatted = Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1);
  return unit ? `${formatted}${unit.startsWith('%') ? '' : ' '}${unit}` : formatted;
}

export const StudioChartRenderer: React.FC<StudioChartRendererProps> = ({ spec }) => {
  const { isDark } = useTheme();
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [chartType, setChartType] = useState<StudioChartType>(spec.type);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [copiedCsv, setCopiedCsv] = useState(false);

  const palette = isDark ? SERIES_PALETTE_DARK : SERIES_PALETTE_LIGHT;
  const seriesColors = useMemo(
    () => spec.series.map((s, idx) => s.color || palette[idx % palette.length]),
    [spec.series, palette]
  );

  const isPieLike = chartType === 'pie' || chartType === 'donut';
  const canPie = spec.series.length === 1;

  const { maxVal, minVal, ticks } = useMemo(() => {
    const allVals = spec.series.flatMap((s) => s.values);
    const rawMax = Math.max(0, ...allVals);
    const rawMin = Math.min(0, ...allVals);
    const paddedMax = rawMax === 0 ? 10 : rawMax * 1.12;
    const stepCount = 4;
    const step = (paddedMax - rawMin) / stepCount;
    const nextTicks = Array.from({ length: stepCount + 1 }, (_, i) => rawMin + step * i);
    return { maxVal: paddedMax, minVal: rawMin, ticks: nextTicks };
  }, [spec.series]);

  const handleCopyCsv = async () => {
    try {
      await navigator.clipboard.writeText(chartSpecToCsv(spec));
      setCopiedCsv(true);
      setTimeout(() => setCopiedCsv(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadPng = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgEl);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const w = svgEl.viewBox.baseVal.width || 620;
      const h = svgEl.viewBox.baseVal.height || 340;
      const canvas = document.createElement('canvas');
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = isDark ? '#171b22' : '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = pngUrl;
        link.download = `${spec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'chart'}.png`;
        link.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  // Coordinate dimensions for Cartesian charts
  const W = 600;
  const H = 310;
  const padL = 52;
  const padR = 20;
  const padT = 20;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const range = Math.max(1e-6, maxVal - minVal);
  const yFor = (v: number) => padT + plotH - ((v - minVal) / range) * plotH;

  const gridStroke = isDark ? 'rgba(238,242,247,0.09)' : 'rgba(20,24,31,0.08)';
  const axisText = isDark ? '#98a4b3' : '#626c7a';
  const inkText = isDark ? '#eef2f7' : '#14181f';

  return (
    <div className="space-y-3">
      {/* Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-surface-2)]">
          <button
            type="button"
            onClick={() => {
              setViewMode('chart');
              setChartType('bar');
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
              viewMode === 'chart' && chartType === 'bar'
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <BarChart3 className="w-3 h-3" />
            <span>Bar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('chart');
              setChartType(spec.type === 'area' ? 'area' : 'line');
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
              viewMode === 'chart' && (chartType === 'line' || chartType === 'area')
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <TrendingUp className="w-3 h-3" />
            <span>{isEn ? 'Line' : 'Garis'}</span>
          </button>
          {canPie && (
            <button
              type="button"
              onClick={() => {
                setViewMode('chart');
                setChartType('donut');
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                viewMode === 'chart' && isPieLike
                  ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
              }`}
            >
              <PieChart className="w-3 h-3" />
              <span>Donut</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
              viewMode === 'table'
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <Table2 className="w-3 h-3" />
            <span>{isEn ? 'Table' : 'Tabel'}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyCsv()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
          >
            {copiedCsv ? (
              <>
                <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                <span>{isEn ? 'CSV Copied' : 'CSV Disalin'}</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>CSV</span>
              </>
            )}
          </button>
          {viewMode === 'chart' && (
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
            >
              <Download className="w-3 h-3" />
              <span>PNG</span>
            </button>
          )}
        </div>
      </div>

      {/* Chart or Data Table Surface */}
      {viewMode === 'table' ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60">
                <th className="px-3 py-2 font-semibold text-[var(--text-ink)]">
                  {spec.xLabel || (isEn ? 'Category' : 'Kategori')}
                </th>
                {spec.series.map((s, idx) => (
                  <th key={idx} className="px-3 py-2 font-semibold text-[var(--text-ink)] text-right">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {spec.labels.map((label, rIdx) => (
                <tr key={rIdx} className="hover:bg-[var(--bg-surface-2)]/30">
                  <td className="px-3 py-2 font-medium text-[var(--text-ink)]">{label}</td>
                  {spec.series.map((s, sIdx) => (
                    <td
                      key={sIdx}
                      className="px-3 py-2 text-right font-mono-tabular text-[var(--text-ink-2)]"
                    >
                      {formatNumber(s.values[rIdx] ?? 0, spec.unit)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          {/* Interactive Hover Readout Bar */}
          <div className="min-h-[24px] flex flex-wrap items-center justify-between gap-2 text-xs">
            {hoverIdx !== null && spec.labels[hoverIdx] !== undefined ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-[var(--text-ink)]">
                  {spec.labels[hoverIdx]}
                </span>
                {spec.series.map((s, sIdx) => (
                  <span
                    key={sIdx}
                    className="inline-flex items-center gap-1.5 font-mono-tabular text-[var(--text-ink-2)]"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: isPieLike
                          ? palette[hoverIdx % palette.length]
                          : seriesColors[sIdx],
                      }}
                    />
                    <span>{s.name}:</span>
                    <strong className="text-[var(--text-ink)]">
                      {formatNumber(s.values[hoverIdx] ?? 0, spec.unit)}
                    </strong>
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-[11px] text-[var(--text-ink-3)]">
                {spec.yLabel
                  ? `${spec.yLabel}${spec.unit ? ` (${spec.unit})` : ''}`
                  : isEn
                    ? 'Hover over the chart to inspect values'
                    : 'Arahkan kursor ke grafik untuk melihat nilai'}
              </span>
            )}
          </div>

          {isPieLike && canPie ? (
            (() => {
              const vals = spec.series[0].values.map((v) => Math.max(0, v));
              const total = vals.reduce((a, b) => a + b, 0) || 1;
              const cx = 150;
              const cy = 140;
              const outerR = 104;
              const innerR = chartType === 'donut' ? 62 : 0;
              let accAngle = -Math.PI / 2;

              const slices = vals.map((val, idx) => {
                const frac = val / total;
                const angle = frac * Math.PI * 2;
                const start = accAngle;
                const end = accAngle + angle;
                accAngle = end;

                const x1 = cx + outerR * Math.cos(start);
                const y1 = cy + outerR * Math.sin(start);
                const x2 = cx + outerR * Math.cos(end);
                const y2 = cy + outerR * Math.sin(end);
                const ix1 = cx + innerR * Math.cos(end);
                const iy1 = cy + innerR * Math.sin(end);
                const ix2 = cx + innerR * Math.cos(start);
                const iy2 = cy + innerR * Math.sin(start);
                const largeArc = angle > Math.PI ? 1 : 0;

                const d =
                  innerR > 0
                    ? `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2} Z`
                    : `M ${cx} ${cy} L ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} Z`;

                return { d, idx, val, frac, color: palette[idx % palette.length] };
              });

              return (
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <svg
                    ref={svgRef}
                    viewBox="0 0 300 280"
                    className="w-full max-w-[260px] h-auto shrink-0"
                    role="img"
                    aria-label={spec.title}
                  >
                    {slices.map((sl) => (
                      <path
                        key={sl.idx}
                        d={sl.d}
                        fill={sl.color}
                        opacity={hoverIdx === null || hoverIdx === sl.idx ? 0.92 : 0.45}
                        className="transition-opacity cursor-pointer"
                        onMouseEnter={() => setHoverIdx(sl.idx)}
                        onMouseLeave={() => setHoverIdx(null)}
                      />
                    ))}
                    {chartType === 'donut' && (
                      <g textAnchor="middle">
                        <text
                          x={cx}
                          y={cy - 2}
                          fill={inkText}
                          fontSize="20"
                          fontWeight="700"
                          fontFamily="ui-monospace, monospace"
                        >
                          {formatNumber(total, spec.unit)}
                        </text>
                        <text x={cx} y={cy + 16} fill={axisText} fontSize="11">
                          {isEn ? 'Total' : 'Total'}
                        </text>
                      </g>
                    )}
                  </svg>

                  <div className="flex-1 w-full space-y-1.5">
                    {spec.labels.map((label, idx) => {
                      const val = vals[idx] ?? 0;
                      const pct = Math.round((val / total) * 100);
                      return (
                        <div
                          key={idx}
                          onMouseEnter={() => setHoverIdx(idx)}
                          onMouseLeave={() => setHoverIdx(null)}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                            hoverIdx === idx ? 'bg-[var(--bg-surface-2)]' : ''
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: palette[idx % palette.length] }}
                            />
                            <span className="truncate text-[var(--text-ink)]">{label}</span>
                          </span>
                          <span className="font-mono-tabular text-[var(--text-ink-2)] shrink-0">
                            {formatNumber(val, spec.unit)} ({pct}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()
          ) : (
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-auto"
              role="img"
              aria-label={spec.title}
            >
              {/* Horizontal gridlines + Y ticks */}
              {ticks.map((tick, idx) => {
                const y = yFor(tick);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      stroke={gridStroke}
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fill={axisText}
                      fontSize="10"
                      fontFamily="ui-monospace, monospace"
                    >
                      {Number.isInteger(tick) ? tick : tick.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Bar / Grouped Bar */}
              {chartType === 'bar' &&
                spec.labels.map((label, idx) => {
                  const groupW = plotW / Math.max(1, spec.labels.length);
                  const innerGap = 4;
                  const barGroupW = Math.min(groupW * 0.72, 64);
                  const singleBarW = Math.max(
                    6,
                    (barGroupW - innerGap * (spec.series.length - 1)) / spec.series.length
                  );
                  const groupStartX =
                    padL + idx * groupW + (groupW - barGroupW) / 2;
                  const zeroY = yFor(0);

                  return (
                    <g
                      key={idx}
                      onMouseEnter={() => setHoverIdx(idx)}
                      onMouseLeave={() => setHoverIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={padL + idx * groupW}
                        y={padT}
                        width={groupW}
                        height={plotH}
                        fill={hoverIdx === idx ? gridStroke : 'transparent'}
                      />
                      {spec.series.map((s, sIdx) => {
                        const val = s.values[idx] ?? 0;
                        const yVal = yFor(val);
                        const yTop = Math.min(yVal, zeroY);
                        const barH = Math.max(2, Math.abs(zeroY - yVal));
                        const x = groupStartX + sIdx * (singleBarW + innerGap);
                        return (
                          <rect
                            key={sIdx}
                            x={x}
                            y={yTop}
                            width={singleBarW}
                            height={barH}
                            rx={4}
                            fill={seriesColors[sIdx]}
                            opacity={hoverIdx === null || hoverIdx === idx ? 0.92 : 0.45}
                          />
                        );
                      })}
                      <text
                        x={padL + idx * groupW + groupW / 2}
                        y={H - 18}
                        textAnchor="middle"
                        fill={hoverIdx === idx ? inkText : axisText}
                        fontSize="10"
                        fontWeight={hoverIdx === idx ? '600' : '400'}
                      >
                        {label.length > 12 ? `${label.slice(0, 11)}…` : label}
                      </text>
                    </g>
                  );
                })}

              {/* Line / Area */}
              {(chartType === 'line' || chartType === 'area') && (
                <>
                  {spec.series.map((s, sIdx) => {
                    const stepX =
                      spec.labels.length > 1 ? plotW / (spec.labels.length - 1) : 0;
                    const pts = spec.labels.map((_, idx) => ({
                      x:
                        spec.labels.length > 1
                          ? padL + idx * stepX
                          : padL + plotW / 2,
                      y: yFor(s.values[idx] ?? 0),
                    }));
                    const lineD = pts
                      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
                      .join(' ');
                    const areaD = `${lineD} L ${pts[pts.length - 1].x} ${yFor(0)} L ${pts[0].x} ${yFor(0)} Z`;

                    return (
                      <g key={sIdx}>
                        {chartType === 'area' && (
                          <path d={areaD} fill={seriesColors[sIdx]} opacity={0.14} />
                        )}
                        <path
                          d={lineD}
                          fill="none"
                          stroke={seriesColors[sIdx]}
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {pts.map((pt, idx) => (
                          <circle
                            key={idx}
                            cx={pt.x}
                            cy={pt.y}
                            r={hoverIdx === idx ? 5 : 3.4}
                            fill={seriesColors[sIdx]}
                            stroke={isDark ? '#171b22' : '#ffffff'}
                            strokeWidth="1.5"
                          />
                        ))}
                      </g>
                    );
                  })}

                  {/* Hover columns + X labels */}
                  {spec.labels.map((label, idx) => {
                    const colW = plotW / Math.max(1, spec.labels.length);
                    const stepX =
                      spec.labels.length > 1 ? plotW / (spec.labels.length - 1) : 0;
                    const cx =
                      spec.labels.length > 1 ? padL + idx * stepX : padL + plotW / 2;
                    return (
                      <g
                        key={idx}
                        onMouseEnter={() => setHoverIdx(idx)}
                        onMouseLeave={() => setHoverIdx(null)}
                        className="cursor-pointer"
                      >
                        {hoverIdx === idx && (
                          <line
                            x1={cx}
                            y1={padT}
                            x2={cx}
                            y2={padT + plotH}
                            stroke={gridStroke}
                            strokeDasharray="3 3"
                          />
                        )}
                        <rect
                          x={cx - colW / 2}
                          y={padT}
                          width={colW}
                          height={plotH}
                          fill="transparent"
                        />
                        <text
                          x={cx}
                          y={H - 18}
                          textAnchor="middle"
                          fill={hoverIdx === idx ? inkText : axisText}
                          fontSize="10"
                          fontWeight={hoverIdx === idx ? '600' : '400'}
                        >
                          {label.length > 12 ? `${label.slice(0, 11)}…` : label}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}
            </svg>
          )}

          {/* Multi-series legend */}
          {!isPieLike && spec.series.length > 1 && (
            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-2)]">
              {spec.series.map((s, idx) => (
                <span key={idx} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: seriesColors[idx] }}
                  />
                  <span>{s.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
