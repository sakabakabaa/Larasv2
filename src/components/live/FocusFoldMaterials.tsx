import React, { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, Eye, Pause, Play, Volume2 } from 'lucide-react';
import type { ActivityElement } from '../../types/lms';
import { getElementBilingualCopy } from '../../shared/liveClassHelpers';
import { isSafeBuilderUrl } from '../../shared/publishIssues';
import {
  isInternalPreviewableMediaUrl,
  parseInternalFileIdFromUrl,
} from '../../shared/filePreview';
import { downloadTextFile } from '../../utils/formatters';
import { useFilePreview } from '../../context/FilePreviewContext';
import { useI18n } from '../../i18n';
import { FlashcardsElement } from '../builder/elements/FlashcardsElement';
import { AccordionElement } from '../builder/elements/AccordionElement';
import { ImageHotspotElement } from '../builder/elements/ImageHotspotElement';
import { CodeMathElement } from '../builder/elements/CodeMathElement';

const normalizeCopy = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * True when the fold would show something the card header does not already say.
 * Used to drop empty "Petunjuk & materi" folds (e.g. a question whose instruction only repeats its title).
 */
export function hasFoldMaterials(element: ActivityElement, showSubtitles: boolean, titleShownAbove: boolean): boolean {
  const bilingual = getElementBilingualCopy(element, showSubtitles);
  const echoesTitle =
    titleShownAbove && Boolean(bilingual.german) && normalizeCopy(bilingual.german) === normalizeCopy(element.title);
  if ((bilingual.german && !echoesTitle) || bilingual.showSubtitle) return true;
  if (element.bodyText || element.passageText || element.linkUrl) return true;
  if (element.explainerSteps && element.explainerSteps.length > 0) return true;
  if (element.type === 'link_file' && element.mediaName) return true;
  if (element.type === 'hotspot' && element.hotspotMode !== 'quiz') return true;
  if (element.type === 'code_math' && !element.allowStudentResponse && element.points <= 0) return true;
  return ['flashcards', 'accordion', 'image', 'audio', 'video'].includes(element.type);
}

/** Inline material block rendered inside the collapsible "Petunjuk & materi" fold. */
export const FocusFoldMaterials: React.FC<{
  element: ActivityElement;
  showSubtitles: boolean;
  /** True when the element title is already rendered right above this fold, so an identical German line is not repeated. */
  titleShownAbove?: boolean;
  /** Render without the divider on top (used when there is no fold header above it). */
  bare?: boolean;
}> = ({ element, showSubtitles, titleShownAbove = false, bare = false }) => {
  const { t, formatNumber } = useI18n();
  const { openPreview } = useFilePreview();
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
  const germanEchoesTitle =
    titleShownAbove && Boolean(bilingual.german) && normalizeCopy(bilingual.german) === normalizeCopy(element.title);
  const formatMmSs = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className={`@container space-y-3.5 min-w-0 max-w-full ${bare ? '' : 'pt-3 border-t border-[var(--border-subtle)]'}`}>
      {/* German main instruction + smaller grey Indonesian subtitle underneath */}
      <div className="space-y-0.5 min-w-0">
        {bilingual.german && !germanEchoesTitle && (
          <p className="text-sm @[480px]:text-[15px] text-[var(--text-ink)] leading-relaxed break-words">
            {bilingual.german}
          </p>
        )}
        {bilingual.showSubtitle && (
          <p className="text-xs text-[var(--text-ink-3)] leading-relaxed break-words">
            {bilingual.indonesian}
          </p>
        )}
      </div>

      {/* Teacher body text */}
      {element.bodyText && (
        <p className="text-sm text-[var(--text-ink-2)] leading-relaxed break-words whitespace-pre-line">
          {element.bodyText}
        </p>
      )}

      {/* Reading passage */}
      {element.passageText && (
        <blockquote className="border-l-2 border-[var(--border-strong)] pl-3.5 text-sm text-[var(--text-ink)] leading-relaxed break-words">
          {element.passageText}
        </blockquote>
      )}

      {/* Lesson explainer steps */}
      {element.explainerSteps && element.explainerSteps.length > 0 && (
        <div className="border border-[var(--border-subtle)] rounded-xl overflow-hidden min-w-0">
          <div className="flex overflow-x-auto no-scrollbar border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {element.explainerSteps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setExplainerStep(idx)}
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

      {/* Flashcards study deck */}
      {element.type === 'flashcards' && <FlashcardsElement element={element} />}

      {/* Collapsible accordion */}
      {element.type === 'accordion' && <AccordionElement element={element} />}

      {/* Explore-mode image hotspot */}
      {element.type === 'hotspot' && element.hotspotMode !== 'quiz' && (
        <ImageHotspotElement element={element} value={null} readOnly={false} />
      )}

      {/* Display-mode STEM code or math block */}
      {element.type === 'code_math' && !element.allowStudentResponse && element.points <= 0 && (
        <CodeMathElement element={element} value={null} readOnly />
      )}

      {/* Image */}
      {element.type === 'image' && (
        <figure className="space-y-1.5 min-w-0">
          {element.mediaUrl && isSafeBuilderUrl(element.mediaUrl) ? (
            <img
              src={element.mediaUrl}
              alt={element.altText || element.title}
              referrerPolicy="no-referrer"
              className="w-full h-auto max-h-72 object-cover rounded-xl border border-[var(--border-subtle)]"
            />
          ) : (
            <div className="h-36 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-center px-3 text-center text-xs text-[var(--text-ink-3)]">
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

      {/* Audio player (idle / playing) */}
      {element.type === 'audio' && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="w-11 h-11 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white flex items-center justify-center shrink-0"
                aria-label={t(playing ? 'activity.audio.pause' : 'activity.audio.play')}
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <div className="min-w-0 flex-1">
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
        <div className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--control-dark)] text-[var(--on-control-dark)] p-4 @[480px]:p-5 flex flex-col items-center justify-center gap-2 text-center min-w-0">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="w-11 h-11 rounded-full bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--brand-tint)] flex items-center justify-center shrink-0"
            aria-label={t(playing ? 'activity.video.pause' : 'activity.video.play')}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <p className="text-sm font-medium max-w-full break-words">{element.mediaName || t('activity.video.defaultName')}</p>
          <p className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
            {t(playing ? 'activity.video.playing' : 'activity.video.paused')}
          </p>
        </div>
      )}

      {/* Links & previewable files */}
      {(element.linkUrl || (element.type === 'link_file' && element.mediaName)) && (() => {
        const hasSafeLink = Boolean(element.linkUrl && isSafeBuilderUrl(element.linkUrl));
        const internalFileId = hasSafeLink ? parseInternalFileIdFromUrl(element.linkUrl) : null;
        const isInternalMedia = hasSafeLink && isInternalPreviewableMediaUrl(element.linkUrl);
        const displayLabel = element.linkLabel || element.mediaName || element.linkUrl || element.title;

        return (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {hasSafeLink && (internalFileId || isInternalMedia) && (
              <div className="flex items-center gap-2 min-w-0 max-w-full">
                <button
                  type="button"
                  onClick={() => {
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] @[480px]:min-h-[36px] max-w-full text-left text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] hover:bg-[var(--brand-tint)]/80 rounded-lg"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="break-words min-w-0">{displayLabel}</span>
                </button>
                <a
                  href={element.linkUrl!}
                  download={displayLabel}
                  rel="noopener noreferrer"
                  aria-label={t('preview.action.download')}
                  title={t('preview.action.download')}
                  className="inline-flex items-center justify-center shrink-0 w-11 h-11 @[480px]:w-9 @[480px]:h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            )}

            {hasSafeLink && !internalFileId && !isInternalMedia && (
              <a
                href={element.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] @[480px]:min-h-[36px] max-w-full text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] rounded-lg"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span className="break-all min-w-0">{element.linkLabel || element.linkUrl}</span>
              </a>
            )}

            {element.type === 'link_file' && element.mediaName && !hasSafeLink && (
              <button
                type="button"
                onClick={() => {
                  const fallbackContent = `${t('activity.resourceFrom', { title: element.title })}\n${bilingual.german}\n`;
                  openPreview({
                    kind: 'inlineText',
                    fileName: element.mediaName!,
                    content: fallbackContent,
                    subtitle: element.mediaSizeKb ? `${formatNumber(element.mediaSizeKb)} KB` : undefined,
                    onDownload: () => downloadTextFile(element.mediaName!, fallbackContent),
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] @[480px]:min-h-[36px] max-w-full text-left text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] rounded-lg"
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
    </div>
  );
};
