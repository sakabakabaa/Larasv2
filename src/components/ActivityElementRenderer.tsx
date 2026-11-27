import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Pause,
  Play,
  Volume2,
} from 'lucide-react';
import { ActivityElement, ActivityElementType } from '../types/lms';
import { isSafeBuilderUrl } from '../shared/publishIssues';
import { downloadTextFile } from '../utils/formatters';
import { useI18n, type TranslationKey } from '../i18n';

export const ELEMENT_TYPE_LABEL_KEYS: Record<ActivityElementType, TranslationKey> = {
  text: 'builder.element.text',
  passage: 'builder.element.passage',
  image: 'builder.element.image',
  video: 'builder.element.video',
  audio: 'builder.element.audio',
  link_file: 'builder.element.link_file',
  explainer: 'builder.element.explainer',
  mcq: 'builder.element.mcq',
  short_answer: 'builder.element.short_answer',
  gap_fill: 'builder.element.gap_fill',
  sort_list: 'builder.element.sort_list',
  pair_match: 'builder.element.pair_match',
  writing: 'builder.element.writing',
  reflection: 'builder.element.reflection',
  read_confirm: 'builder.element.read_confirm',
};

interface ActivityElementRendererProps {
  element: ActivityElement;
  index: number;
  value: unknown;
  onChange?: (val: unknown) => void;
  readOnly?: boolean;
  showResults?: boolean;
  builderSelected?: boolean;
  onBuilderSelect?: () => void;
}

export const ActivityElementRenderer: React.FC<ActivityElementRendererProps> = ({
  element,
  index,
  value,
  onChange,
  readOnly = false,
  showResults = false,
  builderSelected = false,
  onBuilderSelect,
}) => {
  const { t, formatNumber } = useI18n();
  const [explainerStep, setExplainerStep] = useState(0);
  const [playingMedia, setPlayingMedia] = useState(false);

  const disabled = readOnly || showResults;

  // Helpers for complex element answers
  const sortOrder: string[] = Array.isArray(value)
    ? (value as string[])
    : element.sortItems
    ? [...element.sortItems].reverse()
    : [];

  const pairAnswers: Record<string, string> =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, string>)
      : {};

  const gapValues: string[] = Array.isArray(value)
    ? (value as string[])
    : (element.gapAnswers ?? []).map(() => '');

  const moveSortItem = (fromIdx: number, delta: number) => {
    if (disabled || !onChange) return;
    const toIdx = fromIdx + delta;
    if (toIdx < 0 || toIdx >= sortOrder.length) return;
    const copy = [...sortOrder];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    onChange(copy);
  };

  const wordCount =
    typeof value === 'string'
      ? value
          .trim()
          .split(/\s+/)
          .filter(Boolean).length
      : 0;

  return (
    <div
      onClick={onBuilderSelect}
      className={`bg-[var(--bg-surface)] border rounded-xl p-5 space-y-4 transition-colors ${
        onBuilderSelect ? 'cursor-pointer' : ''
      } ${
        builderSelected
          ? 'border-[var(--brand-action)] ring-2 ring-[var(--brand-action)]/20'
          : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
      }`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-ink-3)]">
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
          <h3 className="text-base font-semibold text-[var(--text-ink)]">{element.title}</h3>
        </div>

        {element.plannedMinutes !== undefined && element.plannedMinutes > 0 && (
          <span
            title={t('activity.pacingTitle')}
            className="inline-flex items-center gap-1 text-xs text-[var(--text-ink-3)] font-mono-tabular shrink-0"
          >
            <Clock className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
            {t('activity.minutesApprox', { count: element.plannedMinutes })}
          </span>
        )}
      </div>

      {/* Bilingual Instruction (Student language + optional German line) */}
      <div className="space-y-1">
        <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">{element.instruction}</p>
        {element.showGerman && element.instructionDe && (
          <p className="text-xs text-[var(--text-ink-3)] italic leading-relaxed">
            {t('activity.germanPrefix', { text: element.instructionDe })}
          </p>
        )}
      </div>

      {/* ============================
          ELEMENT TYPE BODY
         ============================ */}
      {element.type === 'text' && (
        <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg text-sm text-[var(--text-ink-2)] leading-relaxed">
          {element.bodyText}
        </div>
      )}

      {element.type === 'link_file' && (
        <div className="flex flex-wrap items-center gap-3">
          {element.linkUrl && isSafeBuilderUrl(element.linkUrl) && (
            <a
              href={element.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] hover:bg-[var(--brand-tint)] rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{element.linkLabel || element.linkUrl}</span>
            </a>
          )}
          {element.mediaName && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                downloadTextFile(
                  element.mediaName!,
                  `${t('activity.resourceFrom', { title: element.title })}\n${element.instruction}\n`
                );
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{element.mediaName}</span>
              {element.mediaSizeKb && (
                <span className="font-mono-tabular text-[var(--text-ink-3)]">
                  {formatNumber(element.mediaSizeKb)} KB
                </span>
              )}
            </button>
          )}
        </div>
      )}

      {element.type === 'image' && (
        <figure className="space-y-2">
          {element.mediaUrl && isSafeBuilderUrl(element.mediaUrl) ? (
            <img
              src={element.mediaUrl}
              alt={element.altText || element.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-72 object-cover rounded-lg border border-[var(--border-subtle)]"
            />
          ) : (
            <div className="h-40 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-[var(--text-ink-3)]">
              {t('activity.noImageAttached')}
            </div>
          )}
          {element.altText && (
            <figcaption className="text-xs text-[var(--text-ink-3)]">
              {t('activity.altTextLabel', { text: element.altText })}
            </figcaption>
          )}
        </figure>
      )}

      {element.type === 'audio' && (
        <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPlayingMedia((p) => !p);
              }}
              className="w-9 h-9 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white flex items-center justify-center shrink-0"
              aria-label={t(playingMedia ? 'activity.audio.pause' : 'activity.audio.play')}
            >
              {playingMedia ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <div>
              <p className="text-sm font-medium text-[var(--text-ink)]">
                {element.mediaName || t('activity.audio.defaultName')}
              </p>
              <p className="text-xs text-[var(--text-ink-3)] font-mono-tabular">
                {t(playingMedia ? 'activity.audio.playing' : 'activity.audio.ready')}
              </p>
            </div>
          </div>
          <Volume2 className="w-4 h-4 text-[var(--text-ink-3)]" />
        </div>
      )}

      {element.type === 'video' && (
        <div className="rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] p-6 flex flex-col items-center justify-center gap-2.5 text-center">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPlayingMedia((p) => !p);
            }}
            className="w-11 h-11 rounded-full bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--brand-tint)] flex items-center justify-center"
            aria-label={t(playingMedia ? 'activity.video.pause' : 'activity.video.play')}
          >
            {playingMedia ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <p className="text-sm font-medium">{element.mediaName || t('activity.video.defaultName')}</p>
          <p className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
            {t(playingMedia ? 'activity.video.playing' : 'activity.video.paused')}
          </p>
        </div>
      )}

      {element.type === 'explainer' && element.explainerSteps && element.explainerSteps.length > 0 && (
        <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden">
          <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {element.explainerSteps.map((st, idx) => (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExplainerStep(idx);
                }}
                className={`flex-1 px-3 py-2 text-xs font-medium transition-colors ${
                  explainerStep === idx
                    ? 'bg-[var(--bg-surface)] text-[var(--brand-text)] border-b-2 border-[var(--brand-action)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('activity.explainer.step', { index: idx + 1 })}
              </button>
            ))}
          </div>
          <div className="p-4 bg-[var(--bg-surface)] space-y-1">
            <p className="text-sm font-semibold text-[var(--text-ink)]">
              {element.explainerSteps[explainerStep]?.heading}
            </p>
            <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">
              {element.explainerSteps[explainerStep]?.detail}
            </p>
          </div>
        </div>
      )}

      {element.type === 'mcq' && (
        <div className="space-y-2">
          {(element.options ?? []).map((opt, optIdx) => {
            const picked = value === optIdx;
            const isCorrect = optIdx === element.correctOptionIndex;
            let boxStyle = 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]';
            if (showResults && isCorrect) {
              boxStyle = 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/50 text-[var(--text-ink)]';
            } else if (showResults && picked && !isCorrect) {
              boxStyle = 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/40 text-[var(--text-ink)]';
            } else if (picked) {
              boxStyle = 'bg-[var(--brand-tint)] border-[var(--brand-action)] text-[var(--text-ink)]';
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
                className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-sm flex items-center justify-between gap-2 transition-colors ${boxStyle}`}
              >
                <span>{opt}</span>
                {picked && <Check className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      {element.type === 'short_answer' && (
        <input
          type="text"
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onChange?.(e.target.value)}
          placeholder={t('activity.shortAnswer.placeholder')}
          className="w-full px-3.5 py-2.5 text-sm text-[var(--text-ink)] bg-[var(--bg-surface)] disabled:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
        />
      )}

      {element.type === 'sort_list' && (
        <div className="space-y-2">
          {sortOrder.map((item, idx) => (
            <div
              key={`${item}-${idx}`}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg text-sm"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">{idx + 1}.</span>
                <span className="text-[var(--text-ink)]">{item}</span>
              </div>
              {!disabled && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveSortItem(idx, -1);
                    }}
                    disabled={idx === 0}
                    aria-label={t('activity.sort.moveUp')}
                    className="p-1 text-[var(--text-ink-3)] hover:text-[var(--text-ink)] disabled:opacity-35"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveSortItem(idx, 1);
                    }}
                    disabled={idx === sortOrder.length - 1}
                    aria-label={t('activity.sort.moveDown')}
                    className="p-1 text-[var(--text-ink-3)] hover:text-[var(--text-ink)] disabled:opacity-35"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {element.type === 'pair_match' && (
        <div className="space-y-2.5">
          {(element.pairs ?? []).map((p) => (
            <div
              key={p.left}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg p-3"
            >
              <span className="sm:col-span-4 text-sm font-semibold text-[var(--text-ink)]">{p.left}</span>
              <select
                disabled={disabled}
                value={pairAnswers[p.left] ?? ''}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) =>
                  onChange?.({ ...pairAnswers, [p.left]: e.target.value })
                }
                className="sm:col-span-8 px-3 py-1.5 text-sm bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
              >
                <option value="">{t('activity.pairMatch.choose')}</option>
                {(element.pairs ?? []).map((opt) => (
                  <option key={opt.right} value={opt.right}>
                    {opt.right}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}

      {element.type === 'gap_fill' && (
        <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg text-sm leading-loose text-[var(--text-ink-2)] flex flex-wrap items-center gap-1.5">
          {(element.gapTemplate ?? t('activity.gapFill.defaultTemplate')).split('___').map((segment, segIdx, arr) => (
            <React.Fragment key={segIdx}>
              <span>{segment}</span>
              {segIdx < arr.length - 1 && (
                <input
                  type="text"
                  disabled={disabled}
                  value={gapValues[segIdx] ?? ''}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const next = [...gapValues];
                    next[segIdx] = e.target.value;
                    onChange?.(next);
                  }}
                  placeholder={t('activity.gapFill.blankPlaceholder', { index: segIdx + 1 })}
                  className="w-28 px-2.5 py-1 text-sm font-medium text-[var(--text-ink)] bg-[var(--bg-surface)] border border-[var(--brand-action)]/25 rounded-md focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                />
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {element.type === 'passage' && (
        <div className="space-y-3">
          <blockquote className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg text-sm text-[var(--text-ink-2)] leading-relaxed">
            {element.passageText}
          </blockquote>
          <textarea
            rows={3}
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChange?.(e.target.value)}
            placeholder={t('activity.passage.placeholder')}
            className="w-full px-3.5 py-2.5 text-sm text-[var(--text-ink)] bg-[var(--bg-surface)] disabled:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 resize-y"
          />
        </div>
      )}

      {(element.type === 'writing' || element.type === 'reflection') && (
        <div className="space-y-1.5">
          <textarea
            rows={element.type === 'writing' ? 5 : 3}
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChange?.(e.target.value)}
            placeholder={t(
              element.type === 'reflection'
                ? 'activity.reflection.placeholder'
                : 'activity.writing.placeholder'
            )}
            className="w-full px-3.5 py-2.5 text-sm text-[var(--text-ink)] bg-[var(--bg-surface)] disabled:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 resize-y"
          />
          {element.type === 'writing' && (
            <div className="flex justify-between text-xs text-[var(--text-ink-3)] font-mono-tabular">
              <span>{t('activity.writing.wordCount', { count: wordCount })}</span>
              {element.minWords && (
                <span>{t('activity.writing.suggestedMin', { count: element.minWords })}</span>
              )}
            </div>
          )}
        </div>
      )}

      {element.type === 'read_confirm' && (
        <label
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-3 p-3.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg cursor-pointer"
        >
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(value)}
            onChange={(e) => onChange?.(e.target.checked)}
            className="w-4 h-4 rounded text-[var(--brand-text)] focus:ring-[var(--brand-action)]/40"
          />
          <span className="text-sm font-medium text-[var(--text-ink-2)]">
            {t('activity.readConfirm.label')}
          </span>
        </label>
      )}

      {/* Results & Answer Key Footer */}
      {showResults && (element.explanation || element.answerKeyText || element.gapAnswers) && (
        <div className="p-3.5 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-lg text-xs text-[var(--text-ink)] space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
            {t('activity.results.title')}
          </p>
          {element.answerKeyText && (
            <p>{t('activity.results.key', { text: element.answerKeyText })}</p>
          )}
          {element.gapAnswers && (
            <p>{t('activity.results.expectedBlanks', { answers: element.gapAnswers.join(', ') })}</p>
          )}
          {element.explanation && <p className="text-[var(--semantic-success)]">{element.explanation}</p>}
        </div>
      )}
    </div>
  );
};
