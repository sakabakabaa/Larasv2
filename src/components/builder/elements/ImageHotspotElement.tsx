import React, { useEffect, useRef, useState } from 'react';
import { Check, Crosshair, MapPin, X } from 'lucide-react';
import type { ActivityElement } from '../../../types/lms';
import { isSafeBuilderUrl } from '../../../shared/publishIssues';
import { evaluateLiveAnswerKey } from '../../../shared/liveScoring';
import { useI18n } from '../../../i18n';

interface ImageHotspotElementProps {
  element: ActivityElement;
  value: unknown;
  onChange?: (val: { xPct: number; yPct: number }) => void;
  readOnly?: boolean;
  showCorrectness?: boolean;
  isPreview?: boolean;
}

export const ImageHotspotElement: React.FC<ImageHotspotElementProps> = ({
  element,
  value,
  onChange,
  readOnly = false,
  showCorrectness = false,
  isPreview = false,
}) => {
  const { t } = useI18n();
  const mode = element.hotspotMode === 'quiz' ? 'quiz' : 'explore';
  const zones = element.hotspots ?? [];
  const hasImage = Boolean(element.mediaUrl && isSafeBuilderUrl(element.mediaUrl));
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(zones[0]?.id ?? null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedZoneId(zones[0]?.id ?? null);
  }, [element.id]);

  const placedPin =
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).xPct === 'number' &&
    typeof (value as Record<string, unknown>).yPct === 'number'
      ? {
          xPct: (value as { xPct: number }).xPct,
          yPct: (value as { yPct: number }).yPct,
        }
      : null;

  const quizEval =
    mode === 'quiz' && showCorrectness && placedPin
      ? evaluateLiveAnswerKey(element, placedPin)
      : null;

  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'quiz' || readOnly || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    onChange?.({
      xPct: Math.round(xPct * 10) / 10,
      yPct: Math.round(yPct * 10) / 10,
    });
  };

  if (!hasImage) {
    return (
      <div className="h-44 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-[var(--text-ink-3)]">
        <MapPin className="w-5 h-5" aria-hidden="true" />
        <span>{t('activity.hotspot.noImage')}</span>
      </div>
    );
  }

  const activeExploreZone =
    mode === 'explore' ? zones.find((z) => z.id === selectedZoneId) ?? zones[0] ?? null : null;

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-ink-3)]">
        <span className="inline-flex items-center gap-1.5">
          {mode === 'quiz' ? (
            <>
              <Crosshair className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
              <span>{t('activity.hotspot.quizPromptHint')}</span>
            </>
          ) : (
            <>
              <MapPin className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
              <span>{t('activity.hotspot.explorePromptHint', { count: zones.length })}</span>
            </>
          )}
        </span>
        {mode === 'quiz' && placedPin && (
          <span className="font-mono-tabular text-[var(--text-ink-2)]">
            ({Math.round(placedPin.xPct)}%, {Math.round(placedPin.yPct)}%)
          </span>
        )}
      </div>

      {/* Responsive image canvas with percentage coordinates anchored tightly to the rendered image */}
      <div className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex justify-center select-none">
        <div
          ref={containerRef}
          onClick={handleImageClick}
          className={`relative inline-block max-w-full ${
            mode === 'quiz' && !readOnly ? 'cursor-crosshair' : ''
          }`}
        >
          <img
            src={element.mediaUrl}
            alt={element.altText || element.title}
            referrerPolicy="no-referrer"
            draggable={false}
            className="max-w-full w-auto h-auto max-h-[420px] block"
          />

          {/* Explore Mode numbered pins */}
          {mode === 'explore' &&
            zones.map((zone, idx) => {
              const isActive = activeExploreZone?.id === zone.id;
              return (
                <button
                  key={zone.id || idx}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedZoneId(zone.id);
                  }}
                  style={{ left: `${zone.xPct}%`, top: `${zone.yPct}%` }}
                  aria-label={zone.label || t('activity.hotspot.pinLabel', { index: idx + 1 })}
                  aria-pressed={isActive}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-9 h-9 before:content-[''] before:absolute before:-inset-1.5 rounded-full font-mono-tabular text-xs font-bold flex items-center justify-center border-2 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                    isActive
                      ? 'bg-[var(--brand-action)] text-white border-white scale-110 shadow-md z-20'
                      : 'bg-[var(--bg-surface)] text-[var(--brand-text)] border-[var(--brand-action)] hover:scale-105 z-10'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}

          {/* Quiz Mode: show target regions ONLY in builder preview or after correctness reveal */}
          {mode === 'quiz' &&
            (showCorrectness || isPreview) &&
            zones
              .filter((z) => z.isTarget !== false)
              .map((zone, idx) => {
                const r = Math.max(4, Math.min(35, zone.radiusPct ?? 8));
                return (
                  <div
                    key={zone.id || idx}
                    style={{
                      left: `${zone.xPct}%`,
                      top: `${zone.yPct}%`,
                      width: `${r * 2}%`,
                      aspectRatio: '1 / 1',
                    }}
                    title={zone.label}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-[var(--status-success-border)] bg-[var(--status-success-bg)]/35 z-10"
                  />
                );
              })}

          {/* Quiz Mode: student's placed pin */}
          {mode === 'quiz' && placedPin && (
            <div
              style={{ left: `${placedPin.xPct}%`, top: `${placedPin.yPct}%` }}
              className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 border-white flex items-center justify-center shadow-md z-20 ${
                quizEval
                  ? quizEval.correct
                    ? 'bg-[var(--status-success-fg)] text-white'
                    : 'bg-[var(--status-danger-fg)] text-white'
                  : 'bg-[var(--brand-action)] text-white'
              }`}
            >
              {quizEval ? (
                quizEval.correct ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                )
              ) : (
                <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Explore Mode active callout panel + quick pin pills for keyboard/screen-reader accessibility */}
      {mode === 'explore' && zones.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {zones.map((zone, idx) => {
              const isActive = activeExploreZone?.id === zone.id;
              return (
                <button
                  key={zone.id || idx}
                  type="button"
                  onClick={() => setSelectedZoneId(zone.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg border text-xs font-medium transition-colors ${
                    isActive
                      ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span className="font-mono-tabular font-semibold">{idx + 1}.</span>
                  <span className="break-words">{zone.label || t('activity.hotspot.pinLabel', { index: idx + 1 })}</span>
                </button>
              );
            })}
          </div>
          {activeExploreZone && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
              <p className="text-sm font-semibold text-[var(--text-ink)] break-words">
                {activeExploreZone.label}
              </p>
              {activeExploreZone.detail && (
                <p className="text-sm text-[var(--text-ink-2)] leading-relaxed whitespace-pre-line break-words">
                  {activeExploreZone.detail}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Quiz Mode correctness status */}
      {mode === 'quiz' && quizEval && (
        <div
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium ${
            quizEval.correct
              ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
              : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
          }`}
        >
          {quizEval.correct ? (
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <X className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {t(quizEval.correct ? 'activity.hotspot.targetHit' : 'activity.hotspot.targetMissed')}
          </span>
        </div>
      )}
    </div>
  );
};
