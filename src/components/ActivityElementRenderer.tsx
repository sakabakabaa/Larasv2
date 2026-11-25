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
import { ActivityElement } from '../types/lms';
import { downloadTextFile, isSafeHttpUrl } from '../utils/formatters';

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
      className={`bg-white border rounded-xl p-5 space-y-4 transition-colors ${
        onBuilderSelect ? 'cursor-pointer' : ''
      } ${
        builderSelected
          ? 'border-indigo-600 ring-2 ring-indigo-100'
          : 'border-gray-200 hover:border-gray-300'
      }`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <span className="font-mono-tabular font-medium text-gray-700">
              {String(index + 1).padStart(2, '0')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{element.type.replace('_', ' ')}</span>
            {element.points > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular font-medium text-indigo-700">
                  {element.points} pts
                </span>
              </>
            )}
          </div>
          <h3 className="text-base font-semibold text-gray-900">{element.title}</h3>
        </div>

        {element.plannedMinutes !== undefined && element.plannedMinutes > 0 && (
          <span
            title="Informational pacing guide — never locks"
            className="inline-flex items-center gap-1 text-xs text-gray-500 font-mono-tabular shrink-0"
          >
            <Clock className="w-3.5 h-3.5 text-gray-400" />
            ~{element.plannedMinutes} min
          </span>
        )}
      </div>

      {/* Bilingual Instruction (Student language + optional German line) */}
      <div className="space-y-1">
        <p className="text-sm text-gray-700 leading-relaxed">{element.instruction}</p>
        {element.showGerman && element.instructionDe && (
          <p className="text-xs text-gray-500 italic leading-relaxed">
            Deutsch: {element.instructionDe}
          </p>
        )}
      </div>

      {/* ============================
          ELEMENT TYPE BODY
         ============================ */}
      {element.type === 'text' && (
        <div className="p-4 bg-[#F8F9FA] border border-gray-200/80 rounded-lg text-sm text-gray-800 leading-relaxed">
          {element.bodyText}
        </div>
      )}

      {element.type === 'link_file' && (
        <div className="flex flex-wrap items-center gap-3">
          {element.linkUrl && isSafeHttpUrl(element.linkUrl) && (
            <a
              href={element.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg"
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
                  `Resource from "${element.title}"\n${element.instruction}\n`
                );
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-gray-700 bg-[#F8F9FA] hover:bg-gray-100 border border-gray-200 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{element.mediaName}</span>
              {element.mediaSizeKb && (
                <span className="font-mono-tabular text-gray-400">{element.mediaSizeKb} KB</span>
              )}
            </button>
          )}
        </div>
      )}

      {element.type === 'image' && (
        <figure className="space-y-2">
          {element.mediaUrl ? (
            <img
              src={element.mediaUrl}
              alt={element.altText || element.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-72 object-cover rounded-lg border border-gray-200"
            />
          ) : (
            <div className="h-40 rounded-lg border border-dashed border-gray-300 bg-[#F8F9FA] flex items-center justify-center text-xs text-gray-500">
              No image attached yet
            </div>
          )}
          {element.altText && (
            <figcaption className="text-xs text-gray-500">Alt text: {element.altText}</figcaption>
          )}
        </figure>
      )}

      {element.type === 'audio' && (
        <div className="p-4 bg-[#F8F9FA] border border-gray-200 rounded-lg flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPlayingMedia((p) => !p);
              }}
              className="w-9 h-9 rounded-full bg-indigo-700 hover:bg-indigo-800 text-white flex items-center justify-center shrink-0"
              aria-label={playingMedia ? 'Pause audio' : 'Play audio'}
            >
              {playingMedia ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <div>
              <p className="text-sm font-medium text-gray-900">
                {element.mediaName || 'Audio clip'}
              </p>
              <p className="text-xs text-gray-500 font-mono-tabular">
                {playingMedia ? 'Playing · 00:24 / 01:15' : 'Ready · 01:15'}
              </p>
            </div>
          </div>
          <Volume2 className="w-4 h-4 text-gray-400" />
        </div>
      )}

      {element.type === 'video' && (
        <div className="rounded-lg overflow-hidden border border-gray-200 bg-gray-900 text-white p-6 flex flex-col items-center justify-center gap-2.5 text-center">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPlayingMedia((p) => !p);
            }}
            className="w-11 h-11 rounded-full bg-white text-gray-900 hover:bg-indigo-50 flex items-center justify-center"
            aria-label={playingMedia ? 'Pause video' : 'Play video'}
          >
            {playingMedia ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <p className="text-sm font-medium">{element.mediaName || 'Course Video'}</p>
          <p className="font-mono-tabular text-xs text-gray-400">
            {playingMedia ? 'Playing · 00:48 / 02:40' : 'Paused · 02:40'}
          </p>
        </div>
      )}

      {element.type === 'explainer' && element.explainerSteps && element.explainerSteps.length > 0 && (
        <div className="border border-gray-200 rounded-lg overflow-hidden">
          <div className="flex border-b border-gray-200 bg-[#F8F9FA]">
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
                    ? 'bg-white text-indigo-800 border-b-2 border-indigo-700'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                Step {idx + 1}
              </button>
            ))}
          </div>
          <div className="p-4 bg-white space-y-1">
            <p className="text-sm font-semibold text-gray-900">
              {element.explainerSteps[explainerStep]?.heading}
            </p>
            <p className="text-sm text-gray-700 leading-relaxed">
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
            let boxStyle = 'bg-[#F8F9FA] border-gray-200 text-gray-800 hover:bg-gray-100';
            if (showResults && isCorrect) {
              boxStyle = 'bg-emerald-50 border-emerald-400 text-emerald-950';
            } else if (showResults && picked && !isCorrect) {
              boxStyle = 'bg-rose-50 border-rose-300 text-rose-950';
            } else if (picked) {
              boxStyle = 'bg-indigo-50 border-indigo-600 text-indigo-950';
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
          placeholder="Type your concise answer..."
          className="w-full px-3.5 py-2.5 text-sm text-gray-900 bg-white disabled:bg-[#F8F9FA] border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
        />
      )}

      {element.type === 'sort_list' && (
        <div className="space-y-2">
          {sortOrder.map((item, idx) => (
            <div
              key={`${item}-${idx}`}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#F8F9FA] border border-gray-200 rounded-lg text-sm"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono-tabular text-xs text-gray-400">{idx + 1}.</span>
                <span className="text-gray-900">{item}</span>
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
                    aria-label="Move item up"
                    className="p-1 text-gray-500 hover:text-gray-900 disabled:text-gray-300"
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
                    aria-label="Move item down"
                    className="p-1 text-gray-500 hover:text-gray-900 disabled:text-gray-300"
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
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#F8F9FA] border border-gray-200 rounded-lg p-3"
            >
              <span className="sm:col-span-4 text-sm font-semibold text-gray-900">{p.left}</span>
              <select
                disabled={disabled}
                value={pairAnswers[p.left] ?? ''}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) =>
                  onChange?.({ ...pairAnswers, [p.left]: e.target.value })
                }
                className="sm:col-span-8 px-3 py-1.5 text-sm bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                <option value="">Choose matching definition…</option>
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
        <div className="p-4 bg-[#F8F9FA] border border-gray-200 rounded-lg text-sm leading-loose text-gray-800 flex flex-wrap items-center gap-1.5">
          {(element.gapTemplate ?? 'Fill in ___ here.').split('___').map((segment, segIdx, arr) => (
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
                  placeholder={`blank ${segIdx + 1}`}
                  className="w-28 px-2.5 py-1 text-sm font-medium text-indigo-900 bg-white border border-indigo-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {element.type === 'passage' && (
        <div className="space-y-3">
          <blockquote className="p-4 bg-[#F8F9FA] border border-gray-200 rounded-lg text-sm text-gray-800 leading-relaxed">
            {element.passageText}
          </blockquote>
          <textarea
            rows={3}
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChange?.(e.target.value)}
            placeholder="Write your analysis of the passage..."
            className="w-full px-3.5 py-2.5 text-sm text-gray-900 bg-white disabled:bg-[#F8F9FA] border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600 resize-y"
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
            placeholder={
              element.type === 'reflection'
                ? 'Share a brief personal reflection...'
                : 'Write your structured response...'
            }
            className="w-full px-3.5 py-2.5 text-sm text-gray-900 bg-white disabled:bg-[#F8F9FA] border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600 resize-y"
          />
          {element.type === 'writing' && (
            <div className="flex justify-between text-xs text-gray-500 font-mono-tabular">
              <span>{wordCount} words</span>
              {element.minWords && <span>Suggested min: {element.minWords} words</span>}
            </div>
          )}
        </div>
      )}

      {element.type === 'read_confirm' && (
        <label
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-3 p-3.5 bg-[#F8F9FA] border border-gray-200 rounded-lg cursor-pointer"
        >
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(value)}
            onChange={(e) => onChange?.(e.target.checked)}
            className="w-4 h-4 rounded text-indigo-700 focus:ring-indigo-600"
          />
          <span className="text-sm font-medium text-gray-800">
            I confirm that I have read and understood this section.
          </span>
        </label>
      )}

      {/* Results & Answer Key Footer */}
      {showResults && (element.explanation || element.answerKeyText || element.gapAnswers) && (
        <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-lg text-xs text-emerald-950 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
            Answer Key & Explanation
          </p>
          {element.answerKeyText && <p>Key: {element.answerKeyText}</p>}
          {element.gapAnswers && <p>Expected blanks: {element.gapAnswers.join(', ')}</p>}
          {element.explanation && <p className="text-emerald-900">{element.explanation}</p>}
        </div>
      )}
    </div>
  );
};
