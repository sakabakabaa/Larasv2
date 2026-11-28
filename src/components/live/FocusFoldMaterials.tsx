import React, { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, Pause, Play, Volume2 } from 'lucide-react';
import type { ActivityElement } from '../../types/lms';
import { getElementBilingualCopy } from '../../shared/liveClassHelpers';
import { isSafeBuilderUrl } from '../../shared/publishIssues';
import { downloadTextFile } from '../../utils/formatters';
import { useI18n } from '../../i18n';

/** Inline material block rendered inside the collapsible "Petunjuk & materi" fold. */
export const FocusFoldMaterials: React.FC<{
  element: ActivityElement;
  showSubtitles: boolean;
}> = ({ element, showSubtitles }) => {
  const { t, formatNumber } = useI18n();
  const [explainerStep, setExplainerStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const durationSec = useMemo(() => {
    const m = /\((\d{1,2}):(\d{2})\)/.exec(element.title);
    return m ? Number(m[1]) * 60 + Number(m[2]) : 75;
  }, [element.title]);

  useEffect(() => {
    setExplainerStep(0);
    setPlaying(false);
    setElapsed(0);
  }, [element.id]);

  useEffect(() => {
    if (!playing || element.type !== 'audio') return;
    const id = window.setInterval(() => {
      setElapsed((prev) => {
        if (prev + 1 >= durationSec) {
          setPlaying(false);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [durationSec, element.type, playing]);

  const bilingual = getElementBilingualCopy(element, showSubtitles);
  const formatMmSs = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-3.5 pt-3 border-t border-[var(--border-subtle)]">
      {/* German main instruction + smaller grey Indonesian subtitle underneath */}
      <div className="space-y-0.5">
        {bilingual.german && (
          <p className="text-sm sm:text-[15px] text-[var(--text-ink)] leading-relaxed">
            {bilingual.german}
          </p>
        )}
        {bilingual.showSubtitle && (
          <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
            {bilingual.indonesian}
          </p>
        )}
      </div>

      {/* Teacher body text */}
      {element.bodyText && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink-2)] leading-relaxed">
          {element.bodyText}
        </div>
      )}

      {/* Reading passage */}
      {element.passageText && (
        <blockquote className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink)] leading-relaxed">
          {element.passageText}
        </blockquote>
      )}

      {/* Lesson explainer steps */}
      {element.explainerSteps && element.explainerSteps.length > 0 && (
        <div className="border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {element.explainerSteps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setExplainerStep(idx)}
                className={`flex-1 px-2.5 py-2 text-xs font-medium transition-colors ${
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

      {/* Image */}
      {element.type === 'image' && (
        <figure className="space-y-1.5">
          {element.mediaUrl && isSafeBuilderUrl(element.mediaUrl) ? (
            <img
              src={element.mediaUrl}
              alt={element.altText || element.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-72 object-cover rounded-xl border border-[var(--border-subtle)]"
            />
          ) : (
            <div className="h-36 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-[var(--text-ink-3)]">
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

      {/* Audio player (idle / playing) */}
      {element.type === 'audio' && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="w-9 h-9 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white flex items-center justify-center shrink-0"
                aria-label={t(playing ? 'activity.audio.pause' : 'activity.audio.play')}
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                  {element.mediaName || t('activity.audio.defaultName')}
                </p>
                <p className="text-xs text-[var(--text-ink-3)]">
                  {t(playing ? 'liveClass.elements.audioPlaying' : 'liveClass.elements.audioIdle')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                {formatMmSs(elapsed)} / {formatMmSs(durationSec)}
              </span>
              <Volume2 className={`w-4 h-4 ${playing ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'}`} />
            </div>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--brand-action)] transition-all duration-300"
              style={{ width: `${Math.min(100, (elapsed / Math.max(1, durationSec)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Video player */}
      {element.type === 'video' && (
        <div className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--control-dark)] text-[var(--on-control-dark)] p-5 flex flex-col items-center justify-center gap-2 text-center">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="w-10 h-10 rounded-full bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--brand-tint)] flex items-center justify-center"
            aria-label={t(playing ? 'activity.video.pause' : 'activity.video.play')}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <p className="text-sm font-medium">{element.mediaName || t('activity.video.defaultName')}</p>
          <p className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
            {t(playing ? 'activity.video.playing' : 'activity.video.paused')}
          </p>
        </div>
      )}

      {/* Links & downloadable files */}
      {(element.linkUrl || (element.type === 'link_file' && element.mediaName)) && (
        <div className="flex flex-wrap items-center gap-2">
          {element.linkUrl && isSafeBuilderUrl(element.linkUrl) && (
            <a
              href={element.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="break-all">{element.linkLabel || element.linkUrl}</span>
            </a>
          )}
          {element.type === 'link_file' && element.mediaName && (
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  element.mediaName!,
                  `${t('activity.resourceFrom', { title: element.title })}\n${bilingual.german}\n`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] rounded-lg"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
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
    </div>
  );
};
