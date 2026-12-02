import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
  Maximize,
  RefreshCw,
  RotateCw,
  Volume2,
  WrapText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getApi } from '../../data/api';
import { rawBlobRequest } from '../../data/api/http';
import {
  classifyPreviewFile,
  isInternalPreviewableMediaUrl,
  parseInternalFileIdFromUrl,
  PreviewFileKind,
} from '../../shared/filePreview';
import { useT } from '../../i18n';
import { PdfCanvasViewer } from './PdfCanvasViewer';

export type FilePreviewTarget =
  | {
      kind: 'submission';
      submissionId: string;
      version?: number;
      fileName: string;
      subtitle?: string;
      fallbackText?: string | null;
      onDownload?: () => void;
    }
  | {
      kind: 'courseFile';
      fileId: string;
      fileName: string;
      mimeType?: string;
      subtitle?: string;
      extractedText?: string | null;
      onDownload?: () => void;
    }
  | {
      kind: 'localFile';
      file: File;
      fileName?: string;
      subtitle?: string;
      onDownload?: () => void;
    }
  | {
      kind: 'inlineText';
      fileName: string;
      content: string;
      subtitle?: string;
      onDownload?: () => void;
    }
  | {
      kind: 'mediaUrl';
      url: string;
      fileName: string;
      mimeType?: string;
      subtitle?: string;
      onDownload?: () => void;
    };

interface FilePreviewBodyProps {
  target: FilePreviewTarget;
  compact?: boolean;
  keyboardEnabled?: boolean;
  onDownload?: () => void;
}

type LoadedState =
  | { status: 'loading' }
  | { status: 'pdf'; bytes: Uint8Array; fileName: string }
  | { status: 'image'; objectUrl: string; revoke: boolean; fileName: string }
  | { status: 'audio'; objectUrl: string; revoke: boolean; fileName: string }
  | {
      status: 'text';
      text: string;
      fileName: string;
      fromExtractedFallback?: boolean;
    }
  | {
      status: 'unsupported';
      fileName: string;
      extractedText?: string | null;
    }
  | {
      status: 'error';
      message: string;
    };

export const FilePreviewBody: React.FC<FilePreviewBodyProps> = ({
  target,
  compact = false,
  keyboardEnabled = true,
  onDownload,
}) => {
  const t = useT();
  const [state, setState] = useState<LoadedState>({ status: 'loading' });
  const [reloadNonce, setReloadNonce] = useState(0);

  // Image controls
  const [imgZoom, setImgZoom] = useState(1);
  const [imgFit, setImgFit] = useState(true);
  const [imgRotation, setImgRotation] = useState(0);

  // Text controls
  const [wrapLines, setWrapLines] = useState(true);
  const [copied, setCopied] = useState(false);

  const displayFileName =
    target.kind === 'localFile' ? target.fileName || target.file.name : target.fileName;

  const fallbackTextForTarget =
    target.kind === 'courseFile'
      ? target.extractedText
      : target.kind === 'submission'
      ? target.fallbackText
      : null;

  useEffect(() => {
    const controller = new AbortController();
    let createdObjectUrl: string | null = null;
    let active = true;

    setState({ status: 'loading' });
    setImgZoom(1);
    setImgFit(true);
    setImgRotation(0);

    const resolveBlobToState = async (
      blob: Blob,
      contentType: string,
      fileName: string,
      previewSource: 'binary' | 'extracted-text' | null
    ) => {
      if (!active) return;
      const effectiveKind: PreviewFileKind =
        previewSource === 'extracted-text'
          ? 'text'
          : classifyPreviewFile(fileName, contentType || blob.type);

      if (effectiveKind === 'pdf') {
        const ab = await blob.arrayBuffer();
        if (!active) return;
        setState({ status: 'pdf', bytes: new Uint8Array(ab), fileName });
        return;
      }

      if (effectiveKind === 'image') {
        const url = URL.createObjectURL(blob);
        createdObjectUrl = url;
        setState({ status: 'image', objectUrl: url, revoke: true, fileName });
        return;
      }

      if (effectiveKind === 'audio') {
        const url = URL.createObjectURL(blob);
        createdObjectUrl = url;
        setState({ status: 'audio', objectUrl: url, revoke: true, fileName });
        return;
      }

      if (effectiveKind === 'text') {
        const text = await blob.text();
        if (!active) return;
        setState({
          status: 'text',
          text,
          fileName,
          fromExtractedFallback: previewSource === 'extracted-text',
        });
        return;
      }

      setState({
        status: 'unsupported',
        fileName,
        extractedText: fallbackTextForTarget,
      });
    };

    void (async () => {
      try {
        if (target.kind === 'inlineText') {
          setState({ status: 'text', text: target.content, fileName: target.fileName });
          return;
        }

        if (target.kind === 'localFile') {
          const kind = classifyPreviewFile(displayFileName, target.file.type);
          if (kind === 'unsupported') {
            setState({ status: 'unsupported', fileName: displayFileName });
            return;
          }
          await resolveBlobToState(
            target.file,
            target.file.type || '',
            displayFileName,
            'binary'
          );
          return;
        }

        if (target.kind === 'mediaUrl') {
          const internalFileId = parseInternalFileIdFromUrl(target.url);
          if (internalFileId) {
            const res = await getApi().files.getPreviewContent(internalFileId, controller.signal);
            if (!active) return;
            if (!res.ok) {
              if (res.error.status === 415 || res.error.code === 'PREVIEW_UNSUPPORTED') {
                setState({ status: 'unsupported', fileName: target.fileName });
              } else {
                setState({ status: 'error', message: res.error.message });
              }
              return;
            }
            await resolveBlobToState(
              res.data.blob,
              res.data.contentType,
              target.fileName,
              res.data.previewSource
            );
            return;
          }

          if (isInternalPreviewableMediaUrl(target.url)) {
            const res = await rawBlobRequest(target.url, {
              signal: controller.signal,
              skipTelemetry: true,
            });
            if (!active) return;
            await resolveBlobToState(
              res.blob,
              res.contentType,
              target.fileName,
              res.previewSource
            );
            return;
          }

          // External image URL (e.g. lesson image lightbox)
          const kind = classifyPreviewFile(target.fileName, target.mimeType);
          if (kind === 'image' || !target.mimeType) {
            setState({
              status: 'image',
              objectUrl: target.url,
              revoke: false,
              fileName: target.fileName,
            });
            return;
          }
          setState({ status: 'unsupported', fileName: target.fileName });
          return;
        }

        if (target.kind === 'courseFile') {
          const res = await getApi().files.getPreviewContent(target.fileId, controller.signal);
          if (!active) return;
          if (!res.ok) {
            if (res.error.status === 415 || res.error.code === 'PREVIEW_UNSUPPORTED') {
              setState({
                status: 'unsupported',
                fileName: target.fileName,
                extractedText: target.extractedText,
              });
            } else if (res.error.code !== 'ABORTED') {
              setState({ status: 'error', message: res.error.message });
            }
            return;
          }
          await resolveBlobToState(
            res.data.blob,
            res.data.contentType,
            target.fileName,
            res.data.previewSource
          );
          return;
        }

        // target.kind === 'submission'
        const res = await getApi().grading.getAttachmentContent(target.submissionId, {
          version: target.version,
          signal: controller.signal,
        });
        if (!active) return;
        if (!res.ok) {
          if (res.error.status === 415 || res.error.code === 'PREVIEW_UNSUPPORTED') {
            setState({
              status: 'unsupported',
              fileName: target.fileName,
              extractedText: target.fallbackText,
            });
          } else if (res.error.code !== 'ABORTED') {
            setState({ status: 'error', message: res.error.message });
          }
          return;
        }
        await resolveBlobToState(
          res.data.blob,
          res.data.contentType,
          target.fileName,
          res.data.previewSource
        );
      } catch (err) {
        if (!active) return;
        const apiErr = err as { status?: number; code?: string; message?: string } | null;
        if (apiErr?.code === 'ABORTED') return;
        if (apiErr?.status === 415 || apiErr?.code === 'PREVIEW_UNSUPPORTED') {
          setState({
            status: 'unsupported',
            fileName: displayFileName,
            extractedText: fallbackTextForTarget,
          });
          return;
        }
        setState({
          status: 'error',
          message: apiErr?.message || t('preview.error.generic'),
        });
      }
    })();

    return () => {
      active = false;
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [target, displayFileName, fallbackTextForTarget, reloadNonce, t]);

  const handleCopyText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }, []);

  if (state.status === 'loading') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2.5 p-10 text-xs text-[var(--text-ink-3)]">
        <Loader2 className="w-5 h-5 animate-spin text-[var(--brand-action)]" aria-hidden="true" />
        <span>{t('preview.loading')}</span>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
        <AlertCircle className="w-8 h-8 text-[var(--semantic-danger)]" aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--text-ink)]">{t('preview.error.title')}</p>
        <p className="text-xs text-[var(--text-ink-3)] max-w-md break-words">{state.message}</p>
        <div className="flex items-center gap-2 mt-1">
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('preview.action.retry')}
          </button>
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)]"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {t('preview.action.download')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (state.status === 'pdf') {
    return (
      <PdfCanvasViewer
        data={state.bytes}
        fileName={state.fileName}
        compact={compact}
        keyboardEnabled={keyboardEnabled}
        onFallbackDownload={onDownload}
      />
    );
  }

  if (state.status === 'image') {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        <div className="px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-end gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setImgFit(false);
              setImgZoom((z) => Math.max(0.25, Math.round((z - 0.25) * 100) / 100));
            }}
            aria-label={t('preview.action.zoomOut')}
            title={t('preview.action.zoomOut')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-[46px] text-center text-xs font-mono tabular-nums text-[var(--text-ink-2)]">
            {imgFit ? t('preview.action.fitShort') : `${Math.round(imgZoom * 100)}%`}
          </span>
          <button
            type="button"
            onClick={() => {
              setImgFit(false);
              setImgZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100));
            }}
            aria-label={t('preview.action.zoomIn')}
            title={t('preview.action.zoomIn')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setImgFit(true);
              setImgZoom(1);
            }}
            title={t('preview.action.fitScreen')}
            aria-label={t('preview.action.fitScreen')}
            className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
              imgFit
                ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
            }`}
          >
            <Maximize className="w-3.5 h-3.5" aria-hidden="true" />
            {!compact && <span className="hidden sm:inline">{t('preview.action.fitScreen')}</span>}
          </button>
          <button
            type="button"
            onClick={() => setImgRotation((r) => (r + 90) % 360)}
            aria-label={t('preview.action.rotate')}
            title={t('preview.action.rotate')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div
          className={`flex-1 overflow-auto bg-[var(--bg-canvas)] flex items-center justify-center ${
            compact ? 'p-3 min-h-[260px]' : 'p-6'
          }`}
        >
          <img
            src={state.objectUrl}
            alt={state.fileName}
            referrerPolicy="no-referrer"
            className={`rounded-lg shadow-md border border-[var(--border-subtle)] transition-transform duration-150 ${
              imgFit ? 'max-w-full max-h-full object-contain' : 'max-w-none'
            }`}
            style={{
              transform: `rotate(${imgRotation}deg)${imgFit ? '' : ` scale(${imgZoom})`}`,
            }}
          />
        </div>
      </div>
    );
  }

  if (state.status === 'audio') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 bg-[var(--bg-canvas)]">
        <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 space-y-5 shadow-sm">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Volume2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                {state.fileName}
              </p>
              {target.subtitle && (
                <p className="text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                  {target.subtitle}
                </p>
              )}
            </div>
          </div>
          <audio
            controls
            preload="metadata"
            src={state.objectUrl}
            className="w-full"
          />
        </div>
      </div>
    );
  }

  if (state.status === 'text') {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        <div className="px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] font-medium text-[var(--text-ink-3)] truncate">
            {state.fromExtractedFallback ? t('preview.text.extractedBadge') : t('preview.text.plainBadge')}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWrapLines((w) => !w)}
              title={t('preview.text.toggleWrap')}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                wrapLines
                  ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
              }`}
            >
              <WrapText className="w-3.5 h-3.5" aria-hidden="true" />
              {!compact && <span className="hidden sm:inline">{t('preview.text.wrap')}</span>}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyText(state.text)}
              className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] inline-flex items-center gap-1.5"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied ? t('preview.text.copied') : t('preview.text.copy')}</span>
            </button>
          </div>
        </div>
        <div
          className={`flex-1 overflow-auto bg-[var(--bg-canvas)] ${
            compact ? 'p-3 max-h-[380px]' : 'p-5 sm:p-6'
          }`}
        >
          <pre
            className={`text-xs sm:text-sm font-mono text-[var(--text-ink)] leading-relaxed bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 sm:p-5 ${
              wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-x-auto'
            }`}
          >
            {state.text || t('preview.text.empty')}
          </pre>
        </div>
      </div>
    );
  }

  // Unsupported format card
  return (
    <div className="flex-1 overflow-auto p-6 sm:p-8 bg-[var(--bg-canvas)] flex flex-col items-center justify-center gap-4">
      <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 text-center space-y-3 shadow-xs">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] flex items-center justify-center">
          <FileText className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-[var(--text-ink)] break-all">
            {state.fileName}
          </p>
          <p className="text-xs text-[var(--text-ink-3)]">{t('preview.unsupported.title')}</p>
        </div>
        {onDownload && (
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)]"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {t('preview.action.download')}
          </button>
        )}
      </div>

      {state.extractedText && (
        <div className="w-full max-w-2xl rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('preview.text.extractedBadge')}
          </p>
          <pre className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap break-words leading-relaxed max-h-60 overflow-y-auto">
            {state.extractedText}
          </pre>
        </div>
      )}
    </div>
  );
};
