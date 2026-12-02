import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize,
  RotateCw,
  ZoomIn,
  ZoomOut,
  AlertCircle,
} from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import { useT } from '../../i18n';

interface PdfCanvasViewerProps {
  data: Uint8Array;
  fileName: string;
  compact?: boolean;
  keyboardEnabled?: boolean;
  onFallbackDownload?: () => void;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 3.0;
const SCALE_STEP = 0.2;

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

async function loadPdfJs(): Promise<typeof import('pdfjs-dist')> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
      return mod;
    });
  }
  return pdfjsPromise;
}

export const PdfCanvasViewer: React.FC<PdfCanvasViewerProps> = ({
  data,
  fileName,
  compact = false,
  keyboardEnabled = true,
  onFallbackDownload,
}) => {
  const t = useT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1);
  const [fitWidth, setFitWidth] = useState(true);
  const [rotation, setRotation] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [renderingPage, setRenderingPage] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Measure available width for Fit Width mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(0, Math.floor(el.clientWidth - (compact ? 24 : 48)));
      setContainerWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [compact]);

  // Load PDF document
  useEffect(() => {
    let cancelled = false;
    let activeLoadingTask: { destroy: () => Promise<void> } | null = null;
    setLoadingDoc(true);
    setErrorMsg(null);
    setPdfDoc(null);
    setNumPages(0);
    setPageNumber(1);
    setPageInput('1');
    setRotation(0);
    setFitWidth(true);

    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        // Copy bytes so pdf.js worker transfer cannot detach caller's buffer on re-renders
        const bytesCopy = data.slice();
        const loadingTask = pdfjs.getDocument({ data: bytesCopy });
        activeLoadingTask = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy().catch(() => {});
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoadingDoc(false);
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error && err.message ? err.message : t('preview.pdf.loadError')
        );
        setLoadingDoc(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
      if (activeLoadingTask) {
        void activeLoadingTask.destroy().catch(() => {});
      }
    };
  }, [data, t]);

  // Render active page onto canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    setRenderingPage(true);

    void (async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
          renderTaskRef.current = null;
        }

        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1, rotation });
        let effectiveScale = scale;
        if (fitWidth && containerWidth > 120 && baseViewport.width > 0) {
          effectiveScale = Math.max(
            MIN_SCALE,
            Math.min(MAX_SCALE, containerWidth / baseViewport.width)
          );
          if (Math.abs(effectiveScale - scale) > 0.02) {
            setScale(effectiveScale);
          }
        }

        const viewport = page.getViewport({ scale: effectiveScale, rotation });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const outputScale = Math.min(window.devicePixelRatio || 1, 2.5);
        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) {
          setRenderingPage(false);
        }
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string } | null)?.name;
        if (name === 'RenderingCancelledException') return;
        setRenderingPage(false);
        setErrorMsg(
          err instanceof Error && err.message ? err.message : t('preview.pdf.renderError')
        );
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, scale, fitWidth, rotation, containerWidth, t]);

  const goToPage = useCallback(
    (next: number) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, Math.round(next)));
      setPageNumber(clamped);
      setPageInput(String(clamped));
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
      }
    },
    [numPages]
  );

  const zoomOut = useCallback(() => {
    setFitWidth(false);
    setScale((prev) => Math.max(MIN_SCALE, Math.round((prev - SCALE_STEP) * 100) / 100));
  }, []);

  const zoomIn = useCallback(() => {
    setFitWidth(false);
    setScale((prev) => Math.min(MAX_SCALE, Math.round((prev + SCALE_STEP) * 100) / 100));
  }, []);

  const rotateClockwise = useCallback(() => {
    setRotation((prev) => (prev + 90) % 360);
  }, []);

  // Keyboard shortcuts for pagination & zoom when active in modal
  useEffect(() => {
    if (!keyboardEnabled || numPages <= 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPage(pageNumber - 1);
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToPage(pageNumber + 1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomOut();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboardEnabled, numPages, pageNumber, goToPage, zoomIn, zoomOut]);

  if (errorMsg) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
        <AlertCircle className="w-8 h-8 text-[var(--semantic-danger)]" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--text-ink)]">{t('preview.pdf.loadError')}</p>
        <p className="text-xs text-[var(--text-ink-3)] max-w-md break-words">{errorMsg}</p>
        {onFallbackDownload && (
          <button
            type="button"
            onClick={onFallbackDownload}
            className="mt-1 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
          >
            {t('preview.action.download')}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* PDF Controls Toolbar */}
      <div className="px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Pagination */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => goToPage(pageNumber - 1)}
            disabled={loadingDoc || pageNumber <= 1}
            aria-label={t('preview.pdf.prevPage')}
            title={t('preview.pdf.prevPage')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] disabled:opacity-40 flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number.parseInt(pageInput, 10);
              if (Number.isFinite(parsed)) {
                goToPage(parsed);
              } else {
                setPageInput(String(pageNumber));
              }
            }}
            className="flex items-center gap-1.5 text-xs text-[var(--text-ink-2)]"
          >
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
              onBlur={() => {
                const parsed = Number.parseInt(pageInput, 10);
                if (Number.isFinite(parsed)) {
                  goToPage(parsed);
                } else {
                  setPageInput(String(pageNumber));
                }
              }}
              aria-label={t('preview.pdf.pageNumber')}
              className="w-11 h-8 px-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center font-mono tabular-nums text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
            <span className="font-mono tabular-nums text-[var(--text-ink-3)]">
              / {numPages || '–'}
            </span>
          </form>
          <button
            type="button"
            onClick={() => goToPage(pageNumber + 1)}
            disabled={loadingDoc || pageNumber >= numPages}
            aria-label={t('preview.pdf.nextPage')}
            title={t('preview.pdf.nextPage')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] disabled:opacity-40 flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Zoom & Rotate */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={zoomOut}
            disabled={loadingDoc || scale <= MIN_SCALE}
            aria-label={t('preview.action.zoomOut')}
            title={t('preview.action.zoomOut')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] disabled:opacity-40 flex items-center justify-center"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-[46px] text-center text-xs font-mono tabular-nums text-[var(--text-ink-2)]">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            disabled={loadingDoc || scale >= MAX_SCALE}
            aria-label={t('preview.action.zoomIn')}
            title={t('preview.action.zoomIn')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] disabled:opacity-40 flex items-center justify-center"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setFitWidth(true)}
            disabled={loadingDoc}
            title={t('preview.action.fitWidth')}
            aria-label={t('preview.action.fitWidth')}
            className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 transition-colors ${
              fitWidth
                ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
            }`}
          >
            <Maximize className="w-3.5 h-3.5" aria-hidden="true" />
            {!compact && <span className="hidden sm:inline">{t('preview.action.fitWidth')}</span>}
          </button>
          <button
            type="button"
            onClick={rotateClockwise}
            disabled={loadingDoc}
            aria-label={t('preview.action.rotate')}
            title={t('preview.action.rotate')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] disabled:opacity-40 flex items-center justify-center"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable Canvas Stage */}
      <div
        ref={containerRef}
        className={`flex-1 overflow-auto bg-[var(--bg-canvas)] flex justify-center ${
          compact ? 'p-3 min-h-[300px]' : 'p-6'
        }`}
      >
        {loadingDoc ? (
          <div className="flex flex-col items-center justify-center gap-2 text-xs text-[var(--text-ink-3)] py-12">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--brand-action)]" aria-hidden="true" />
            <span>{t('preview.loading')}</span>
          </div>
        ) : (
          <div className="relative self-start my-auto">
            <canvas
              ref={canvasRef}
              aria-label={`${fileName} — ${pageNumber}/${numPages}`}
              className="block rounded-md shadow-md bg-white border border-[var(--border-subtle)]"
            />
            {renderingPage && (
              <div className="absolute inset-0 bg-[var(--bg-surface)]/40 flex items-center justify-center rounded-md">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--brand-action)]" aria-hidden="true" />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
