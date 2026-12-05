import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Pause,
  Play,
  Volume2,
  X,
} from 'lucide-react';
import { ActivityElement, ActivityElementType } from '../types/lms';
import { isSafeBuilderUrl } from '../shared/publishIssues';
import {
  isInternalPreviewableMediaUrl,
  parseInternalFileIdFromUrl,
} from '../shared/filePreview';
import {
  getElementBilingualCopy,
  splitBilingualOption,
} from '../shared/liveClassHelpers';
import {
  isGenericDefaultWritingMinWords,
  normalizePromptText,
} from '../shared/assignmentDetailPrompts';
import { getPairMatchLayoutMode } from '../shared/responsiveElementLayout';
import { isElementRequired } from '../utils/answerCompleteness';
import { downloadTextFile } from '../utils/formatters';
import { useFilePreview } from '../context/FilePreviewContext';
import { useI18n, type TranslationKey } from '../i18n';
import { FlashcardsElement } from './builder/elements/FlashcardsElement';
import { AccordionElement } from './builder/elements/AccordionElement';
import { MultiSelectElement } from './builder/elements/MultiSelectElement';
import { CategorizeElement } from './builder/elements/CategorizeElement';
import { ImageHotspotElement } from './builder/elements/ImageHotspotElement';
import { LikertPollElement } from './builder/elements/LikertPollElement';
import { CodeMathElement } from './builder/elements/CodeMathElement';
import { FileUploadElement } from './builder/elements/FileUploadElement';

export const ELEMENT_TYPE_LABEL_KEYS: Record<ActivityElementType, TranslationKey> = {
  text: 'builder.element.text',
  passage: 'builder.element.passage',
  image: 'builder.element.image',
  video: 'builder.element.video',
  audio: 'builder.element.audio',
  link_file: 'builder.element.link_file',
  explainer: 'builder.element.explainer',
  flashcards: 'builder.element.flashcards',
  accordion: 'builder.element.accordion',
  hotspot: 'builder.element.hotspot',
  code_math: 'builder.element.code_math',
  mcq: 'builder.element.mcq',
  multi_select: 'builder.element.multi_select',
  short_answer: 'builder.element.short_answer',
  gap_fill: 'builder.element.gap_fill',
  sort_list: 'builder.element.sort_list',
  pair_match: 'builder.element.pair_match',
  categorize: 'builder.element.categorize',
  writing: 'builder.element.writing',
  reflection: 'builder.element.reflection',
  likert_poll: 'builder.element.likert_poll',
  file_upload: 'builder.element.file_upload',
  read_confirm: 'builder.element.read_confirm',
};

export interface ActivityElementRendererProps {
  element: ActivityElement;
  index: number;
  value: unknown;
  onChange?: (val: unknown) => void;
  readOnly?: boolean;
  showResults?: boolean;
  builderSelected?: boolean;
  onBuilderSelect?: () => void;
  /** Optional courseId for authenticated media uploads in file_upload blocks. */
  courseId?: string;
  /** Activity-level lecturer override for Indonesian subtitles (default true). */
  activityShowIndonesianSubtitle?: boolean;
  /** Whether to show informational planned minutes badge (default true). */
  showPlannedTime?: boolean;
  /** When true, omits outer card chrome & materials (rendered inside Live Class focus card). */
  focusMode?: boolean;
  /** When true, omits inline explanation so caller can render its own explanation callout. */
  hideExplanation?: boolean;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function parseDurationSeconds(title: string, fallback = 75): number {
  const match = /\((\d{1,2}):(\d{2})\)/.exec(title);
  if (!match) return fallback;
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatMmSs(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Deterministic non-trivial right-column order so matching pairs aren't aligned 1:1. */
function getDisplayRightItems(pairs: { left: string; right: string }[]): string[] {
  const rights = pairs.map((p) => p.right);
  if (rights.length <= 1) return rights;
  return [...rights.slice(1), rights[0]];
}

const PAIR_PALETTE = [
  {
    stroke: '#2563eb',
    card: 'bg-blue-500/10 border-blue-500/55 text-[var(--text-ink)]',
    badge: 'bg-blue-600 text-white border-blue-600',
  },
  {
    stroke: '#059669',
    card: 'bg-emerald-500/10 border-emerald-500/55 text-[var(--text-ink)]',
    badge: 'bg-emerald-600 text-white border-emerald-600',
  },
  {
    stroke: '#7c3aed',
    card: 'bg-violet-500/10 border-violet-500/55 text-[var(--text-ink)]',
    badge: 'bg-violet-600 text-white border-violet-600',
  },
  {
    stroke: '#d97706',
    card: 'bg-amber-500/10 border-amber-500/55 text-[var(--text-ink)]',
    badge: 'bg-amber-600 text-white border-amber-600',
  },
  {
    stroke: '#e11d48',
    card: 'bg-rose-500/10 border-rose-500/55 text-[var(--text-ink)]',
    badge: 'bg-rose-600 text-white border-rose-600',
  },
  {
    stroke: '#0891b2',
    card: 'bg-cyan-500/10 border-cyan-500/55 text-[var(--text-ink)]',
    badge: 'bg-cyan-600 text-white border-cyan-600',
  },
];

interface DesktopPairMatchProps {
  pairs: { left: string; right: string }[];
  rightItems: string[];
  answers: Record<string, string>;
  disabled: boolean;
  showResults: boolean;
  onChange?: (next: Record<string, string>) => void;
}

const PairMatchInteractive: React.FC<DesktopPairMatchProps> = ({
  pairs,
  rightItems,
  answers,
  disabled,
  showResults,
  onChange,
}) => {
  const { t } = useI18n();
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [selectedRight, setSelectedRight] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leftRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const rightRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const [coords, setCoords] = useState<{
    height: number;
    leftY: Record<string, number>;
    rightY: Record<string, number>;
  }>({ height: Math.max(180, pairs.length * 64), leftY: {}, rightY: {} });

  const layoutMode = getPairMatchLayoutMode(containerWidth);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const measure = () => {
      const width = wrapper.getBoundingClientRect().width;
      if (width > 0) {
        setContainerWidth((prev) => (prev === null || Math.abs(prev - width) >= 1 ? width : prev));
      }
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measure())
        : null;
    observer?.observe(wrapper);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const recomputeCoords = () => {
    const container = containerRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    if (containerRect.height <= 0) return;

    const leftY: Record<string, number> = {};
    const rightY: Record<string, number> = {};
    for (const p of pairs) {
      const node = leftRefs.current[p.left];
      if (node) {
        const r = node.getBoundingClientRect();
        leftY[p.left] = r.top - containerRect.top + r.height / 2;
      }
    }
    for (const rightText of rightItems) {
      const btn = rightRefs.current[rightText];
      if (btn) {
        const r = btn.getBoundingClientRect();
        rightY[rightText] = r.top - containerRect.top + r.height / 2;
      }
    }
    setCoords({ height: Math.max(120, containerRect.height), leftY, rightY });
  };

  useEffect(() => {
    if (layoutMode !== 'columns') return;
    const rafId = window.requestAnimationFrame(() => recomputeCoords());
    const onResize = () => recomputeCoords();
    window.addEventListener('resize', onResize);
    const container = containerRef.current;
    const observer =
      container && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => recomputeCoords())
        : null;
    if (container && observer) observer.observe(container);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [layoutMode, containerWidth, pairs, rightItems, answers, selectedLeft, selectedRight]);

  const assignPair = (leftText: string, rightText: string) => {
    if (disabled || !onChange) return;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(answers)) {
      if (v !== rightText && k !== leftText) next[k] = v;
    }
    next[leftText] = rightText;
    onChange(next);
    setSelectedLeft(null);
    setSelectedRight(null);
  };

  const handleSelectLeft = (leftText: string) => {
    if (disabled) return;
    if (selectedRight) {
      assignPair(leftText, selectedRight);
      return;
    }
    setSelectedRight(null);
    setSelectedLeft((prev) => (prev === leftText ? null : leftText));
  };

  const handleSelectRight = (rightText: string) => {
    if (disabled) return;
    if (selectedLeft) {
      assignPair(selectedLeft, rightText);
      return;
    }
    setSelectedLeft(null);
    setSelectedRight((prev) => (prev === rightText ? null : rightText));
  };

  const handleUnpair = (leftText: string) => {
    if (disabled || !onChange) return;
    const next = { ...answers };
    delete next[leftText];
    onChange(next);
    if (selectedLeft === leftText) setSelectedLeft(null);
  };

  const rightToLeft = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [l, r] of Object.entries(answers)) {
      if (r) map[r] = l;
    }
    return map;
  }, [answers]);

  const leftIndexByText = useMemo(() => {
    const map: Record<string, number> = {};
    pairs.forEach((p, i) => {
      map[p.left] = i;
    });
    return map;
  }, [pairs]);

  const pairedCount = pairs.filter((p) => Boolean(answers[p.left])).length;

  return (
    <div
      ref={wrapperRef}
      data-pair-layout={layoutMode}
      className="space-y-3 min-w-0 max-w-full"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && (selectedLeft || selectedRight)) {
          e.stopPropagation();
          setSelectedLeft(null);
          setSelectedRight(null);
        }
      }}
    >
      {!disabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-ink-3)]">
          <p className="min-w-0 break-words">{t('liveClass.elements.pairSelectHint')}</p>
          <span className="font-mono-tabular shrink-0" aria-live="polite">
            {pairedCount}/{pairs.length}
          </span>
        </div>
      )}

      {/* Wide container (>= 520px): Two columns with color-coded SVG connector lines */}
      {layoutMode === 'columns' ? (
      <div
        ref={containerRef}
        className="grid grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)] @[640px]:grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)] items-stretch relative min-w-0"
      >
        {/* Left column */}
        <div className="space-y-2.5">
          {pairs.map((pair, idx) => {
            const isSelected = selectedLeft === pair.left;
            const matchedRight = answers[pair.left];
            const matchedLetterIdx = matchedRight ? rightItems.indexOf(matchedRight) : -1;
            const palette = PAIR_PALETTE[idx % PAIR_PALETTE.length];
            const isCorrect = showResults && matchedRight === pair.right;
            const isWrong = showResults && Boolean(matchedRight) && matchedRight !== pair.right;

            let cardTone =
              'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-ink)] hover:border-[var(--border-strong)]';
            if (isCorrect) {
              cardTone =
                'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/55 text-[var(--text-ink)]';
            } else if (isWrong) {
              cardTone =
                'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/50 text-[var(--text-ink)]';
            } else if (isSelected) {
              cardTone =
                'bg-[var(--bg-surface)] border-[var(--text-ink)] ring-2 ring-[var(--text-ink)]/80 text-[var(--text-ink)]';
            } else if (matchedRight) {
              cardTone = palette.card;
            } else if (selectedRight && !disabled) {
              cardTone =
                'bg-[var(--bg-surface)] border-[var(--text-ink)]/40 text-[var(--text-ink)] hover:border-[var(--text-ink)] cursor-pointer';
            }

            return (
              <div
                key={pair.left}
                ref={(node) => {
                  leftRefs.current[pair.left] = node;
                }}
                className={`relative flex items-center rounded-xl border transition-colors ${cardTone}`}
              >
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={isSelected}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelectLeft(pair.left);
                  }}
                  className="flex-1 min-w-0 text-left px-3.5 py-3 text-sm font-medium flex items-center justify-between gap-2 disabled:cursor-default"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md text-xs font-mono-tabular font-semibold inline-flex items-center justify-center shrink-0 border ${
                        matchedRight && !showResults
                          ? palette.badge
                          : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border-transparent'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="break-words">{pair.left}</span>
                  </span>
                  {matchedRight && matchedLetterIdx >= 0 && (
                    <span
                      className={`w-5 h-5 rounded-md text-[11px] font-mono-tabular font-semibold inline-flex items-center justify-center shrink-0 border ${
                        showResults
                          ? isCorrect
                            ? 'bg-[var(--semantic-success)] text-white border-[var(--semantic-success)]'
                            : 'bg-[var(--semantic-danger)] text-white border-[var(--semantic-danger)]'
                          : palette.badge
                      }`}
                    >
                      {LETTERS[matchedLetterIdx] ?? matchedLetterIdx + 1}
                    </span>
                  )}
                </button>
                {matchedRight && !disabled && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleUnpair(pair.left);
                    }}
                    aria-label={t('liveClass.elements.pairUnpair')}
                    title={t('liveClass.elements.pairUnpair')}
                    className="mr-2 p-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface)] shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Middle SVG connector canvas */}
        <div className="relative pointer-events-none" aria-hidden="true">
          <svg
            width="100%"
            height={coords.height}
            viewBox={`0 0 96 ${coords.height}`}
            preserveAspectRatio="none"
            className="w-full h-full overflow-visible"
          >
            {/* Existing connections */}
            {pairs.map((pair, idx) => {
              const matchedRight = answers[pair.left];
              if (!matchedRight) return null;
              const fallbackLeftY = idx * 58 + 24;
              const rIdx = rightItems.indexOf(matchedRight);
              const fallbackRightY = (rIdx >= 0 ? rIdx : idx) * 58 + 24;
              const y1 = coords.leftY[pair.left] ?? fallbackLeftY;
              const y2 = coords.rightY[matchedRight] ?? fallbackRightY;
              const palette = PAIR_PALETTE[idx % PAIR_PALETTE.length];

              const stroke = showResults
                ? matchedRight === pair.right
                  ? 'var(--semantic-success)'
                  : 'var(--semantic-danger)'
                : palette.stroke;

              return (
                <g key={`line-${pair.left}`}>
                  <path
                    d={`M 4 ${y1} C 42 ${y1}, 54 ${y2}, 92 ${y2}`}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={2.25}
                    strokeLinecap="round"
                  />
                  <circle cx={4} cy={y1} r={3.5} fill={stroke} />
                  <circle cx={92} cy={y2} r={3.5} fill={stroke} />
                </g>
              );
            })}

            {/* Dashed stub for currently selected left item */}
            {selectedLeft && !disabled && (() => {
              const idx = pairs.findIndex((p) => p.left === selectedLeft);
              const y1 = coords.leftY[selectedLeft] ?? (idx >= 0 ? idx * 58 + 24 : 24);
              return (
                <g>
                  <line
                    x1={4}
                    y1={y1}
                    x2={60}
                    y2={y1}
                    stroke="var(--text-ink)"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                  />
                  <circle cx={4} cy={y1} r={4} fill="var(--text-ink)" />
                </g>
              );
            })()}

            {/* Dashed stub for currently selected right item */}
            {selectedRight && !disabled && (() => {
              const rIdx = rightItems.indexOf(selectedRight);
              const y2 = coords.rightY[selectedRight] ?? (rIdx >= 0 ? rIdx * 58 + 24 : 24);
              return (
                <g>
                  <line
                    x1={92}
                    y1={y2}
                    x2={36}
                    y2={y2}
                    stroke="var(--text-ink)"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                  />
                  <circle cx={92} cy={y2} r={4} fill="var(--text-ink)" />
                </g>
              );
            })()}
          </svg>
        </div>

        {/* Right column */}
        <div className="space-y-2.5">
          {rightItems.map((rightText, rIdx) => {
            const linkedLeft = rightToLeft[rightText];
            const linkedIdx = linkedLeft !== undefined ? leftIndexByText[linkedLeft] : undefined;
            const palette =
              linkedIdx !== undefined ? PAIR_PALETTE[linkedIdx % PAIR_PALETTE.length] : null;
            const isSelected = selectedRight === rightText;
            const letter = LETTERS[rIdx] ?? String(rIdx + 1);
            const expectedPair = pairs.find((p) => p.left === linkedLeft);
            const isCorrect = showResults && Boolean(linkedLeft) && expectedPair?.right === rightText;
            const isWrong = showResults && Boolean(linkedLeft) && expectedPair?.right !== rightText;

            let cardTone =
              'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:border-[var(--border-strong)]';
            if (isCorrect) {
              cardTone =
                'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/55 text-[var(--text-ink)]';
            } else if (isWrong) {
              cardTone =
                'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/50 text-[var(--text-ink)]';
            } else if (isSelected) {
              cardTone =
                'bg-[var(--bg-surface)] border-[var(--text-ink)] ring-2 ring-[var(--text-ink)]/80 text-[var(--text-ink)]';
            } else if (selectedLeft && !disabled) {
              cardTone =
                'bg-[var(--bg-surface)] border-[var(--text-ink)]/40 text-[var(--text-ink)] hover:border-[var(--text-ink)] cursor-pointer';
            } else if (linkedLeft && palette) {
              cardTone = palette.card;
            }

            return (
              <button
                key={rightText}
                ref={(node) => {
                  rightRefs.current[rightText] = node;
                }}
                type="button"
                disabled={disabled}
                aria-pressed={isSelected}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectRight(rightText);
                }}
                className={`w-full text-left px-3.5 py-3 rounded-xl border text-sm transition-colors flex items-center gap-2.5 disabled:cursor-default ${cardTone}`}
              >
                <span
                  className={`w-5 h-5 rounded-md text-xs font-mono-tabular font-semibold inline-flex items-center justify-center shrink-0 border ${
                    linkedLeft && palette && !showResults
                      ? palette.badge
                      : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border-transparent'
                  }`}
                >
                  {letter}
                </span>
                <span className="min-w-0 break-words">{rightText}</span>
              </button>
            );
          })}
        </div>
      </div>
      ) : (
      /* Narrow container (< 520px — phones, Builder mobile preview, half-width columns):
         Stacked prompt rows with touch-friendly lettered A, B, C choice buttons */
      <div className="space-y-3 min-w-0">
        <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
            {t('liveClass.elements.pairChoicesTitle')}
          </p>
          <ul className="space-y-2">
            {rightItems.map((rightText, rIdx) => {
              const linkedLeft = rightToLeft[rightText];
              const linkedIdx = linkedLeft !== undefined ? leftIndexByText[linkedLeft] : undefined;
              const palette =
                linkedIdx !== undefined ? PAIR_PALETTE[linkedIdx % PAIR_PALETTE.length] : null;
              return (
                <li
                  key={rightText}
                  className="flex items-start justify-between gap-2 text-xs text-[var(--text-ink-2)]"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-md font-mono-tabular font-semibold inline-flex items-center justify-center shrink-0 border ${
                        palette && !showResults
                          ? palette.badge
                          : 'bg-[var(--bg-surface-2)] text-[var(--text-ink)] border-transparent'
                      }`}
                    >
                      {LETTERS[rIdx] ?? rIdx + 1}
                    </span>
                    <span className="pt-0.5 leading-snug break-words min-w-0">{rightText}</span>
                  </div>
                  {linkedIdx !== undefined && (
                    <span className="font-mono-tabular text-[11px] text-[var(--text-ink-3)] shrink-0 pt-0.5">
                      #{linkedIdx + 1}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2.5">
          {pairs.map((pair, idx) => {
            const matchedRight = answers[pair.left] ?? '';
            const matchedLetterIdx = rightItems.indexOf(matchedRight);
            const palette = PAIR_PALETTE[idx % PAIR_PALETTE.length];
            const isCorrect = showResults && matchedRight === pair.right;
            const isWrong = showResults && Boolean(matchedRight) && matchedRight !== pair.right;

            return (
              <div
                key={pair.left}
                className={`p-3 rounded-xl border space-y-2.5 min-w-0 ${
                  isCorrect
                    ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/50'
                    : isWrong
                    ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/45'
                    : matchedRight
                    ? palette.card
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-ink)] leading-snug break-words min-w-0">
                    <span className="font-mono-tabular text-xs text-[var(--text-ink-3)] mr-1.5">
                      {idx + 1}.
                    </span>
                    {pair.left}
                  </p>
                  {matchedRight && matchedLetterIdx >= 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-xs font-mono-tabular font-semibold shrink-0 border ${
                        showResults
                          ? isCorrect
                            ? 'bg-[var(--semantic-success)] text-white border-[var(--semantic-success)]'
                            : 'bg-[var(--semantic-danger)] text-white border-[var(--semantic-danger)]'
                          : palette.badge
                      }`}
                    >
                      {LETTERS[matchedLetterIdx]}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {rightItems.map((rightText, rIdx) => {
                    const letter = LETTERS[rIdx] ?? String(rIdx + 1);
                    const active = matchedRight === rightText;
                    const takenByOther =
                      Boolean(rightToLeft[rightText]) && rightToLeft[rightText] !== pair.left;
                    return (
                      <button
                        key={rightText}
                        type="button"
                        disabled={disabled}
                        aria-pressed={active}
                        aria-label={`${idx + 1}. ${pair.left} → ${letter}: ${rightText}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (disabled || !onChange) return;
                          if (active) {
                            handleUnpair(pair.left);
                          } else {
                            assignPair(pair.left, rightText);
                          }
                        }}
                        className={`min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl border text-xs font-mono-tabular font-semibold inline-flex items-center justify-center transition-colors ${
                          active
                            ? showResults
                              ? isCorrect
                                ? 'bg-[var(--semantic-success)] text-white border-[var(--semantic-success)]'
                                : 'bg-[var(--semantic-danger)] text-white border-[var(--semantic-danger)]'
                              : palette.badge
                            : takenByOther
                            ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border-dashed border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}
    </div>
  );
};

export const ActivityElementRenderer: React.FC<ActivityElementRendererProps> = ({
  element,
  index,
  value,
  onChange,
  readOnly = false,
  showResults = false,
  builderSelected = false,
  onBuilderSelect,
  courseId,
  activityShowIndonesianSubtitle = true,
  showPlannedTime = true,
  focusMode = false,
  hideExplanation = false,
}) => {
  const { t, formatNumber } = useI18n();
  const { openPreview } = useFilePreview();
  const [explainerStep, setExplainerStep] = useState(0);
  const [playingMedia, setPlayingMedia] = useState(false);
  const [audioElapsed, setAudioElapsed] = useState(0);

  const audioDurationSec = useMemo(
    () => parseDurationSeconds(element.title, 75),
    [element.title]
  );

  useEffect(() => {
    if (!playingMedia || element.type !== 'audio') return;
    const timer = window.setInterval(() => {
      setAudioElapsed((prev) => {
        if (prev + 1 >= audioDurationSec) {
          setPlayingMedia(false);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [audioDurationSec, element.type, playingMedia]);

  const disabled = readOnly || showResults;

  const bilingual = getElementBilingualCopy(element, activityShowIndonesianSubtitle);

  // Sorting rows (JA / NEIN) compatible with string[] completeness
  const sortItems = element.sortItems ?? [];
  const sortAnswers: string[] = useMemo(() => {
    if (Array.isArray(value) && value.length === sortItems.length) {
      return value.map((item) => (typeof item === 'string' ? item : ''));
    }
    return sortItems.map(() => '');
  }, [sortItems, value]);
  const sortAnsweredCount = sortAnswers.filter((entry) => Boolean(entry)).length;

  const pairAnswers: Record<string, string> =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, string>)
      : {};
  const displayRightItems = useMemo(
    () => getDisplayRightItems(element.pairs ?? []),
    [element.pairs]
  );

  const gapBlankCount =
    element.gapAnswers?.length ??
    Math.max(0, (element.gapTemplate ?? '').split('___').length - 1);
  const gapValues: string[] = Array.isArray(value)
    ? (value as string[])
    : Array.from({ length: gapBlankCount }, () => '');

  const textVal = typeof value === 'string' ? value : '';
  const charCount = textVal.length;
  const wordCount = textVal.trim().split(/\s+/).filter(Boolean).length;

  const handleSortChoice = (rowIdx: number, choice: 'JA' | 'NEIN') => {
    if (disabled || !onChange) return;
    const next = [...sortAnswers];
    next[rowIdx] = choice;
    onChange(next);
  };

  const renderMaterialContent = () => (
    <>
      {element.type === 'text' && element.bodyText?.trim() && (
        <div className="p-3.5 @[480px]:p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg text-sm text-[var(--text-ink-2)] leading-relaxed break-words whitespace-pre-line">
          {element.bodyText}
        </div>
      )}

      {element.type === 'link_file' && (() => {
        const hasSafeLink = Boolean(element.linkUrl && isSafeBuilderUrl(element.linkUrl));
        const internalFileId = hasSafeLink ? parseInternalFileIdFromUrl(element.linkUrl) : null;
        const isInternalMedia = hasSafeLink && isInternalPreviewableMediaUrl(element.linkUrl);
        const displayLabel = element.linkLabel || element.mediaName || element.linkUrl || element.title;

        return (
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            {hasSafeLink && (internalFileId || isInternalMedia) && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (internalFileId) {
                      openPreview({
                        kind: 'courseFile',
                        fileId: internalFileId,
                        fileName: displayLabel,
                      });
                    } else {
                      openPreview({
                        kind: 'mediaUrl',
                        url: element.linkUrl!,
                        fileName: displayLabel,
                      });
                    }
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 @[480px]:py-2 min-h-[44px] @[480px]:min-h-[36px] max-w-full text-left text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] hover:bg-[var(--brand-tint)]/80 rounded-lg"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="break-words min-w-0">{displayLabel}</span>
                </button>
                <a
                  href={element.linkUrl!}
                  download={displayLabel}
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={t('preview.action.download')}
                  title={t('preview.action.download')}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </>
            )}

            {hasSafeLink && !internalFileId && !isInternalMedia && (
              <a
                href={element.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 @[480px]:py-2 min-h-[44px] @[480px]:min-h-[36px] max-w-full text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] rounded-lg"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span className="break-all min-w-0">{element.linkLabel || element.linkUrl}</span>
              </a>
            )}

            {element.mediaName && !hasSafeLink && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const fallbackContent = `${t('activity.resourceFrom', { title: element.title })}\n${bilingual.german}\n`;
                  openPreview({
                    kind: 'inlineText',
                    fileName: element.mediaName!,
                    content: fallbackContent,
                    subtitle: element.mediaSizeKb ? `${formatNumber(element.mediaSizeKb)} KB` : undefined,
                    onDownload: () => downloadTextFile(element.mediaName!, fallbackContent),
                  });
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 @[480px]:py-2 min-h-[44px] @[480px]:min-h-[36px] max-w-full text-left text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] rounded-lg"
              >
                <Eye className="w-3.5 h-3.5 shrink-0 text-[var(--brand-text)]" aria-hidden="true" />
                <span className="break-words min-w-0">{element.mediaName}</span>
                {element.mediaSizeKb && (
                  <span className="font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                    {formatNumber(element.mediaSizeKb)} KB
                  </span>
                )}
              </button>
            )}
          </div>
        );
      })()}

      {element.type === 'image' && (
        <figure className="space-y-2 min-w-0">
          {element.mediaUrl && isSafeBuilderUrl(element.mediaUrl) ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openPreview({
                  kind: 'mediaUrl',
                  url: element.mediaUrl!,
                  fileName: element.altText || element.title || 'image',
                  mimeType: 'image/png',
                });
              }}
              title={t('preview.image.zoomHint')}
              className="block w-full text-left cursor-zoom-in rounded-lg overflow-hidden border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <img
                src={element.mediaUrl}
                alt={element.altText || element.title}
                referrerPolicy="no-referrer"
                className="w-full h-auto max-h-72 object-cover"
              />
            </button>
          ) : (
            <div className="h-40 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-center px-3 text-center text-xs text-[var(--text-ink-3)]">
              {t('activity.noImageAttached')}
            </div>
          )}
          {element.altText && (
            <figcaption className="text-xs text-[var(--text-ink-3)] break-words">
              {t('activity.altTextLabel', { text: element.altText })}
            </figcaption>
          )}
        </figure>
      )}

      {element.type === 'audio' && (
        <div className="p-3.5 @[480px]:p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPlayingMedia((p) => !p);
                }}
                className="w-11 h-11 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white flex items-center justify-center shrink-0 transition-colors"
                aria-label={t(playingMedia ? 'activity.audio.pause' : 'activity.audio.play')}
              >
                {playingMedia ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                  {element.mediaName || t('activity.audio.defaultName')}
                </p>
                <p className="text-xs text-[var(--text-ink-3)]">
                  {t(playingMedia ? 'liveClass.elements.audioPlaying' : 'liveClass.elements.audioIdle')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                {formatMmSs(audioElapsed)} / {formatMmSs(audioDurationSec)}
              </span>
              <Volume2 className={`w-4 h-4 ${playingMedia ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'}`} />
            </div>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--brand-action)] transition-all duration-300"
              style={{ width: `${Math.min(100, (audioElapsed / Math.max(1, audioDurationSec)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {element.type === 'video' && element.mediaUrl && isSafeBuilderUrl(element.mediaUrl) && (
        <video
          controls
          preload="metadata"
          playsInline
          src={element.mediaUrl}
          aria-label={element.mediaName || element.title}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-h-80 rounded-xl border border-[var(--border-subtle)] bg-black min-w-0"
        />
      )}
      {element.type === 'video' && !(element.mediaUrl && isSafeBuilderUrl(element.mediaUrl)) && (
        <div className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--control-dark)] dark:border-[var(--border-strong)] text-[var(--on-control-dark)] p-4 @[480px]:p-6 flex flex-col items-center justify-center gap-2.5 text-center min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPlayingMedia((p) => !p);
            }}
            className="w-11 h-11 rounded-full bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--brand-tint)] flex items-center justify-center shrink-0"
            aria-label={t(playingMedia ? 'activity.video.pause' : 'activity.video.play')}
          >
            {playingMedia ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <p className="text-sm font-medium max-w-full break-words">{element.mediaName || t('activity.video.defaultName')}</p>
          <p className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
            {t(playingMedia ? 'activity.video.playing' : 'activity.video.paused')}
          </p>
        </div>
      )}

      {element.type === 'explainer' && element.explainerSteps && element.explainerSteps.length > 0 && (
        <div className="border border-[var(--border-subtle)] rounded-xl overflow-hidden min-w-0">
          <div className="flex overflow-x-auto no-scrollbar border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {element.explainerSteps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExplainerStep(idx);
                }}
                className={`flex-1 min-w-fit shrink-0 whitespace-nowrap min-h-[40px] px-3 py-2 text-xs font-medium transition-colors ${
                  explainerStep === idx
                    ? 'bg-[var(--bg-surface)] text-[var(--brand-text)] border-b-2 border-[var(--brand-action)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('activity.explainer.step', { index: idx + 1 })}
              </button>
            ))}
          </div>
          <div className="p-3.5 @[480px]:p-4 bg-[var(--bg-surface)] space-y-1 min-w-0">
            <p className="text-sm font-semibold text-[var(--text-ink)] break-words">
              {element.explainerSteps[explainerStep]?.heading}
            </p>
            <p className="text-sm text-[var(--text-ink-2)] leading-relaxed break-words">
              {element.explainerSteps[explainerStep]?.detail}
            </p>
          </div>
        </div>
      )}

      {element.type === 'flashcards' && (
        <div onClick={(e) => e.stopPropagation()}>
          <FlashcardsElement element={element} />
        </div>
      )}

      {element.type === 'accordion' && (
        <div onClick={(e) => e.stopPropagation()}>
          <AccordionElement element={element} />
        </div>
      )}

      {element.type === 'hotspot' && element.hotspotMode !== 'quiz' && (
        <div onClick={(e) => e.stopPropagation()}>
          <ImageHotspotElement
            element={element}
            value={value}
            readOnly={disabled}
            showCorrectness={showResults}
            isPreview={Boolean(onBuilderSelect)}
          />
        </div>
      )}

      {element.type === 'code_math' && !isElementRequired(element) && (
        <div onClick={(e) => e.stopPropagation()}>
          <CodeMathElement
            element={element}
            value={value}
            readOnly={disabled}
          />
        </div>
      )}
    </>
  );

  const renderInteractiveBody = () => (
    <>
      {!focusMode && renderMaterialContent()}

      {element.type === 'mcq' && (
        <div className="space-y-2 min-w-0">
          {(element.options ?? []).map((opt, optIdx) => {
            const picked = value === optIdx;
            const isCorrect = optIdx === element.correctOptionIndex;
            const parsedOption = splitBilingualOption(opt);
            const showOptionSub =
              activityShowIndonesianSubtitle &&
              element.showIndonesianSubtitle !== false &&
              Boolean(parsedOption.indonesian);

            let boxStyle =
              'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]';
            if (showResults && isCorrect) {
              boxStyle =
                'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/50 text-[var(--text-ink)]';
            } else if (showResults && picked && !isCorrect) {
              boxStyle =
                'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/45 text-[var(--text-ink)]';
            } else if (picked) {
              boxStyle =
                'bg-[var(--brand-tint)] border-[var(--brand-action)] text-[var(--text-ink)]';
            }

            return (
              <button
                key={optIdx}
                type="button"
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange?.(optIdx);
                }}
                className={`w-full min-h-[44px] text-left px-3.5 py-3 rounded-xl border text-sm flex items-start justify-between gap-2.5 transition-colors ${boxStyle}`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-[var(--text-ink)] leading-snug break-words">{parsedOption.german}</p>
                  {showOptionSub && (
                    <p className="text-xs text-[var(--text-ink-3)] mt-0.5 leading-snug break-words">
                      {parsedOption.indonesian}
                    </p>
                  )}
                </div>
                {picked && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
              </button>
            );
          })}
        </div>
      )}

      {element.type === 'short_answer' && (
        <div className="space-y-1.5 min-w-0">
          <input
            type="text"
            disabled={disabled}
            value={textVal}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChange?.(e.target.value)}
            placeholder={t('activity.shortAnswer.placeholder')}
            className="w-full min-w-0 min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm text-[var(--text-ink)] bg-[var(--bg-surface)] disabled:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
          />
          <div className="flex justify-end text-xs text-[var(--text-ink-3)] font-mono-tabular">
            <span>{t('liveClass.elements.charCount', { count: formatNumber(charCount) })}</span>
          </div>
        </div>
      )}

      {element.type === 'sort_list' && (
        <div className="space-y-2.5 min-w-0">
          <div className="flex items-center justify-between text-xs text-[var(--text-ink-3)]">
            <span className="font-mono-tabular font-medium text-[var(--text-ink-2)]">
              {t('liveClass.elements.sortProgress', {
                answered: sortAnsweredCount,
                total: sortItems.length,
              })}
            </span>
          </div>
          <div className="space-y-2">
            {sortItems.map((item, idx) => {
              const choice = sortAnswers[idx];
              const isJa = choice === 'JA';
              const isNein = choice === 'NEIN';
              const isLegacyAnswered = Boolean(choice) && !isJa && !isNein;

              return (
                <div
                  key={`${item}-${idx}`}
                  className="flex flex-col @[420px]:flex-row @[420px]:items-center @[420px]:justify-between gap-2.5 px-3.5 py-3 @[420px]:py-2.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl text-sm min-w-0"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="font-mono-tabular text-xs text-[var(--text-ink-3)] pt-0.5 shrink-0">
                      {idx + 1}.
                    </span>
                    <span className="text-[var(--text-ink)] leading-snug break-words min-w-0">{item}</span>
                  </div>
                  <div className="grid grid-cols-2 @[420px]:flex @[420px]:items-center gap-2 @[420px]:gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSortChoice(idx, 'JA');
                      }}
                      className={`min-h-[44px] @[420px]:min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap text-center ${
                        isJa || isLegacyAnswered
                          ? 'bg-[var(--text-ink)] text-[var(--bg-surface)] border-[var(--text-ink)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {t('liveClass.elements.sortYes')}
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSortChoice(idx, 'NEIN');
                      }}
                      className={`min-h-[44px] @[420px]:min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap text-center ${
                        isNein
                          ? 'bg-[var(--text-ink)] text-[var(--bg-surface)] border-[var(--text-ink)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {t('liveClass.elements.sortNo')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {element.type === 'pair_match' && (
        <PairMatchInteractive
          pairs={element.pairs ?? []}
          rightItems={displayRightItems}
          answers={pairAnswers}
          disabled={disabled}
          showResults={showResults}
          onChange={(next) => onChange?.(next)}
        />
      )}

      {element.type === 'gap_fill' && (
        <div className="p-3.5 @[480px]:p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl text-sm leading-loose text-[var(--text-ink)] flex flex-wrap items-center gap-x-1.5 gap-y-2 min-w-0">
          {(element.gapTemplate ?? t('activity.gapFill.defaultTemplate'))
            .split('___')
            .map((segment, segIdx, arr) => {
              const expected = element.gapAnswers?.[segIdx] ?? '';
              const current = gapValues[segIdx] ?? '';
              const blankCorrect =
                showResults && current.trim().toLowerCase() === expected.trim().toLowerCase();
              const blankWrong = showResults && !blankCorrect;

              return (
                <React.Fragment key={segIdx}>
                  <span className="break-words min-w-0">{segment}</span>
                  {segIdx < arr.length - 1 && (
                    <input
                      type="text"
                      disabled={disabled}
                      value={current}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const next = [...gapValues];
                        next[segIdx] = e.target.value;
                        onChange?.(next);
                      }}
                      placeholder={t('activity.gapFill.blankPlaceholder', { index: segIdx + 1 })}
                      className={`w-28 @[480px]:w-32 max-w-full min-h-[40px] @[480px]:min-h-[38px] shrink-0 px-2.5 py-1 text-base sm:text-sm font-medium text-[var(--text-ink)] bg-[var(--bg-surface)] rounded-lg border focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 ${
                        blankCorrect
                          ? 'border-[var(--semantic-success)] bg-[var(--semantic-success-tint)]'
                          : blankWrong
                          ? 'border-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)]'
                          : 'border-[var(--border-strong)]'
                      }`}
                    />
                  )}
                </React.Fragment>
              );
            })}
        </div>
      )}

      {element.type === 'passage' && (
        <div className="space-y-3 min-w-0">
          {!focusMode && element.passageText && (
            <blockquote className="p-3.5 @[480px]:p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl text-sm text-[var(--text-ink-2)] leading-relaxed break-words whitespace-pre-line">
              {element.passageText}
            </blockquote>
          )}
          {isElementRequired(element) && (
            <div className="space-y-1.5">
              <textarea
                rows={3}
                disabled={disabled}
                value={textVal}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onChange?.(e.target.value)}
                placeholder={t('activity.passage.placeholder')}
                className="w-full min-w-0 px-3.5 py-2.5 text-base sm:text-sm text-[var(--text-ink)] bg-[var(--bg-surface)] disabled:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 resize-y"
              />
              <div className="flex justify-end text-xs text-[var(--text-ink-3)] font-mono-tabular">
                <span>{t('liveClass.elements.charCount', { count: formatNumber(charCount) })}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {(element.type === 'writing' || element.type === 'reflection') && (
        <div className="space-y-1.5 min-w-0">
          <textarea
            rows={element.type === 'writing' ? 5 : 3}
            disabled={disabled}
            value={textVal}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChange?.(e.target.value)}
            placeholder={t(
              element.type === 'reflection'
                ? 'activity.reflection.placeholder'
                : 'activity.writing.placeholder'
            )}
            className="w-full min-w-0 px-3.5 py-2.5 text-base sm:text-sm text-[var(--text-ink)] bg-[var(--bg-surface)] disabled:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 resize-y"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-ink-3)] font-mono-tabular">
            <div className="flex flex-wrap items-center gap-3">
              <span>{t('liveClass.elements.charCount', { count: formatNumber(charCount) })}</span>
              {element.type === 'writing' && (
                <span>{t('activity.writing.wordCount', { count: wordCount })}</span>
              )}
            </div>
            {element.type === 'writing' &&
              element.minWords &&
              !isGenericDefaultWritingMinWords(element) && (
                <span>{t('activity.writing.suggestedMin', { count: element.minWords })}</span>
              )}
          </div>
        </div>
      )}

      {element.type === 'multi_select' && (
        <div onClick={(e) => e.stopPropagation()}>
          <MultiSelectElement
            element={element}
            value={value}
            onChange={(next) => onChange?.(next)}
            readOnly={disabled}
            showCorrectness={showResults}
            isPreview={Boolean(onBuilderSelect)}
          />
        </div>
      )}

      {element.type === 'categorize' && (
        <div onClick={(e) => e.stopPropagation()}>
          <CategorizeElement
            element={element}
            value={value}
            onChange={(next) => onChange?.(next)}
            readOnly={disabled}
            showCorrectness={showResults}
            isPreview={Boolean(onBuilderSelect)}
          />
        </div>
      )}

      {element.type === 'hotspot' && element.hotspotMode === 'quiz' && (
        <div onClick={(e) => e.stopPropagation()}>
          <ImageHotspotElement
            element={element}
            value={value}
            onChange={(next) => onChange?.(next)}
            readOnly={disabled}
            showCorrectness={showResults}
            isPreview={Boolean(onBuilderSelect)}
          />
        </div>
      )}

      {element.type === 'likert_poll' && (
        <div onClick={(e) => e.stopPropagation()}>
          <LikertPollElement
            element={element}
            value={value}
            onChange={(next) => onChange?.(next)}
            readOnly={disabled}
          />
        </div>
      )}

      {element.type === 'code_math' && isElementRequired(element) && (
        <div onClick={(e) => e.stopPropagation()}>
          <CodeMathElement
            element={element}
            value={value}
            onChange={(next) => onChange?.(next)}
            readOnly={disabled}
          />
        </div>
      )}

      {element.type === 'file_upload' && (
        <div onClick={(e) => e.stopPropagation()}>
          <FileUploadElement
            element={element}
            value={value}
            onChange={(next) => onChange?.(next)}
            readOnly={disabled}
            courseId={courseId}
          />
        </div>
      )}

      {element.type === 'read_confirm' && (
        <label
          onClick={(e) => e.stopPropagation()}
          className="flex items-start gap-3 min-h-[44px] p-3.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl cursor-pointer min-w-0"
        >
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(value)}
            onChange={(e) => onChange?.(e.target.checked)}
            className="w-5 h-5 mt-0.5 rounded text-[var(--brand-text)] focus:ring-[var(--brand-action)]/40 shrink-0"
          />
          <span className="text-sm font-medium text-[var(--text-ink)] leading-snug break-words min-w-0">
            {t('activity.readConfirm.label')}
          </span>
        </label>
      )}
    </>
  );

  // Focus mode: bare interactive answer block without outer card header/instruction
  if (focusMode) {
    return (
      <div className="@container min-w-0 max-w-full space-y-4">
        {renderInteractiveBody()}
        {showResults &&
          ((!hideExplanation && Boolean(element.explanation?.trim())) ||
            element.answerKeyText ||
            element.gapAnswers) && (
          <div className="p-3.5 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-xl text-xs text-[var(--text-ink)] space-y-1 break-words">
            <p className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
              {t('activity.results.title')}
            </p>
            {element.answerKeyText && (
              <p>{t('activity.results.key', { text: element.answerKeyText })}</p>
            )}
            {element.gapAnswers && (
              <p>{t('activity.results.expectedBlanks', { answers: element.gapAnswers.join(', ') })}</p>
            )}
            {!hideExplanation && element.explanation && (
              <p className="text-[var(--semantic-success)]">{element.explanation}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      onClick={onBuilderSelect}
      className={`@container min-w-0 max-w-full bg-[var(--bg-surface)] border rounded-xl p-3.5 @[480px]:p-5 space-y-3.5 @[480px]:space-y-4 transition-colors ${
        onBuilderSelect ? 'cursor-pointer' : ''
      } ${
        builderSelected
          ? 'border-[var(--brand-action)] ring-2 ring-[var(--brand-action)]/20'
          : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
      }`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-2.5 @[480px]:gap-3">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-ink-3)]">
            <span className="font-mono-tabular font-medium text-[var(--text-ink-2)]">
              {String(index + 1).padStart(2, '0')}
            </span>
            <span aria-hidden="true">·</span>
            <span>{t(ELEMENT_TYPE_LABEL_KEYS[element.type])}</span>
            {element.points > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular font-medium text-[var(--brand-text)]">
                  {t('activity.pointsShort', { count: element.points })}
                </span>
              </>
            )}
          </div>
          <h3 className="text-base font-semibold text-[var(--text-ink)] break-words">{element.title}</h3>
        </div>

        {showPlannedTime && element.plannedMinutes !== undefined && element.plannedMinutes > 0 && (
          <span
            title={t('activity.pacingTitle')}
            className="inline-flex items-center gap-1 text-xs text-[var(--text-ink-3)] font-mono-tabular shrink-0"
          >
            <Clock className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
            {t('liveClass.focus.plannedMinutes', { count: element.plannedMinutes })}
          </span>
        )}
      </div>

      {/* Bilingual Instruction: German first (normal size), Indonesian subtitle underneath (smaller, grey) */}
      {(() => {
        const germanMatchesTitle =
          Boolean(bilingual.german) &&
          normalizePromptText(bilingual.german) === normalizePromptText(element.title);
        const germanMatchesTextBody =
          element.type === 'text' &&
          Boolean(bilingual.german) &&
          normalizePromptText(bilingual.german) === normalizePromptText(element.bodyText);
        const showGermanInstruction =
          Boolean(bilingual.german) && !germanMatchesTitle && !germanMatchesTextBody;
        if (!showGermanInstruction && !bilingual.showSubtitle) return null;
        return (
          <div className="space-y-0.5 min-w-0">
            {showGermanInstruction && (
              <p className="text-sm text-[var(--text-ink)] leading-relaxed break-words">
                {bilingual.german}
              </p>
            )}
            {bilingual.showSubtitle && (
              <p className="text-xs text-[var(--text-ink-3)] leading-relaxed break-words">
                {bilingual.indonesian}
              </p>
            )}
          </div>
        );
      })()}

      {renderInteractiveBody()}

      {/* Results & Answer Key Footer (only shown when showResults === true) */}
      {showResults &&
        ((!hideExplanation && Boolean(element.explanation?.trim())) ||
          element.answerKeyText ||
          element.gapAnswers) && (
        <div className="p-3.5 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-xl text-xs text-[var(--text-ink)] space-y-1 break-words">
          <p className="font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
            {t('activity.results.title')}
          </p>
          {element.answerKeyText && (
            <p>{t('activity.results.key', { text: element.answerKeyText })}</p>
          )}
          {element.gapAnswers && (
            <p>{t('activity.results.expectedBlanks', { answers: element.gapAnswers.join(', ') })}</p>
          )}
          {!hideExplanation && element.explanation && (
            <p className="text-[var(--semantic-success)]">{element.explanation}</p>
          )}
        </div>
      )}
    </div>
  );
};
