import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ActivityElement,
  ElementMediaKind,
  StudentElementMediaRef,
} from '../../../types/lms';
import { generateRequestId, getApi } from '../../../data/api';
import {
  formatAudioDuration,
  formatMediaBytes,
  resolveActivityMediaUrl,
} from '../../../shared/activityMedia';
import { useI18n } from '../../../i18n';

interface FileUploadElementProps {
  element: ActivityElement;
  value: unknown;
  onChange?: (val: StudentElementMediaRef | null) => void;
  readOnly?: boolean;
  courseId?: string;
}

const ALL_KINDS: ElementMediaKind[] = ['document', 'image', 'audio'];

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function parseValue(value: unknown): StudentElementMediaRef | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.mediaId !== 'string' || !rec.mediaId.trim()) return null;
  if (typeof rec.fileName !== 'string' || !rec.fileName.trim()) return null;
  const kind =
    rec.kind === 'image' || rec.kind === 'audio' || rec.kind === 'document'
      ? rec.kind
      : 'document';
  return {
    mediaId: rec.mediaId,
    courseId: typeof rec.courseId === 'string' ? rec.courseId : undefined,
    fileName: rec.fileName,
    mimeType: typeof rec.mimeType === 'string' ? rec.mimeType : 'application/octet-stream',
    sizeBytes: typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) ? rec.sizeBytes : 0,
    kind,
    durationSec: typeof rec.durationSec === 'number' && Number.isFinite(rec.durationSec) ? rec.durationSec : undefined,
  };
}

export const FileUploadElement: React.FC<FileUploadElementProps> = ({
  element,
  value,
  onChange,
  readOnly = false,
  courseId,
}) => {
  const { t } = useI18n();
  const acceptedKinds: ElementMediaKind[] =
    element.acceptedMediaKinds && element.acceptedMediaKinds.length > 0
      ? element.acceptedMediaKinds
      : ALL_KINDS;
  const maxMb =
    typeof element.maxUploadMb === 'number' && Number.isFinite(element.maxUploadMb)
      ? Math.max(1, Math.min(15, Math.round(element.maxUploadMb)))
      : 10;
  const maxBytes = maxMb * 1024 * 1024;

  const currentMedia = parseValue(value);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const resolvedCourseId =
    courseId?.trim() ||
    currentMedia?.courseId?.trim() ||
    (() => {
      if (typeof window === 'undefined') return '';
      const m = /\/courses\/([^/?#]+)/.exec(window.location.pathname);
      return m ? decodeURIComponent(m[1]) : '';
    })();

  const uploadBlob = async (blob: Blob, fileName: string, kind: ElementMediaKind, durationSec?: number) => {
    setErrorMsg(null);
    if (blob.size > maxBytes) {
      setErrorMsg(t('activity.fileUpload.tooLarge', { maxMb }));
      return;
    }
    if (!resolvedCourseId) {
      setErrorMsg(t('activity.fileUpload.previewUploadDisabled'));
      return;
    }
    setUploading(true);
    try {
      const contentBase64 = await readFileAsBase64(blob);
      const res = await getApi().builder.uploadActivityMedia(
        resolvedCourseId,
        {
          fileName,
          mimeType: blob.type || (kind === 'audio' ? 'audio/webm' : 'application/octet-stream'),
          contentBase64,
          kind,
          durationSec,
        },
        generateRequestId()
      );
      if (!res.ok) {
        setErrorMsg(res.error.message || t('activity.fileUpload.uploadFailed'));
        return;
      }
      onChange?.(res.data.media);
    } catch {
      setErrorMsg(t('activity.fileUpload.uploadFailed'));
    } finally {
      setUploading(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>, forcedKind?: ElementMediaKind) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;

    let inferredKind: ElementMediaKind = forcedKind ?? 'document';
    if (!forcedKind) {
      if (file.type.startsWith('image/')) inferredKind = 'image';
      else if (file.type.startsWith('audio/')) inferredKind = 'audio';
      else inferredKind = 'document';
    }

    if (!acceptedKinds.includes(inferredKind)) {
      setErrorMsg(t('activity.fileUpload.kindNotAllowed'));
      return;
    }

    await uploadBlob(file, file.name, inferredKind);
  };

  const startRecording = async () => {
    if (readOnly || uploading) return;
    setErrorMsg(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg(t('activity.fileUpload.micUnsupported'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
        setRecording(false);
        const duration = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const finalType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        chunksRef.current = [];
        if (blob.size > 0) {
          const ext = finalType.includes('ogg') ? 'ogg' : finalType.includes('mp4') ? 'm4a' : 'webm';
          await uploadBlob(blob, `voice-note-${Date.now()}.${ext}`, 'audio', duration);
        }
      };

      recorder.start();
      timerRef.current = window.setInterval(() => {
        setRecordSec(Math.floor((Date.now() - recordStartRef.current) / 1000));
      }, 500);
    } catch {
      setErrorMsg(t('activity.fileUpload.micDenied'));
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const acceptString = [
    acceptedKinds.includes('document') ? '.pdf,.doc,.docx,.pptx,.xlsx,.txt,.md,.csv' : '',
    acceptedKinds.includes('image') ? 'image/png,image/jpeg,image/webp' : '',
    acceptedKinds.includes('audio') ? 'audio/*' : '',
  ]
    .filter(Boolean)
    .join(',');

  const contentUrl = currentMedia ? resolveActivityMediaUrl(currentMedia, resolvedCourseId) : null;
  const downloadUrl = currentMedia
    ? resolveActivityMediaUrl(currentMedia, resolvedCourseId, { download: true })
    : null;

  return (
    <div className="space-y-3 min-w-0">
      {/* Accepted format summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-ink-3)]">
        <span>
          {t('activity.fileUpload.acceptedSummary', {
            kinds: acceptedKinds.map((k) => t(`activity.fileUpload.kind.${k}` as const)).join(', '),
            maxMb,
          })}
        </span>
      </div>

      {/* Uploaded media preview card */}
      {currentMedia && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                {currentMedia.kind === 'image' ? (
                  <ImageIcon className="w-4 h-4" aria-hidden="true" />
                ) : currentMedia.kind === 'audio' ? (
                  <Mic className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <FileText className="w-4 h-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text-ink)] break-words">
                  {currentMedia.fileName}
                </p>
                <p className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                  {formatMediaBytes(currentMedia.sizeBytes)}
                  {currentMedia.durationSec ? ` · ${formatAudioDuration(currentMedia.durationSec)}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {downloadUrl && (
                <a
                  href={downloadUrl}
                  download={currentMedia.fileName}
                  rel="noopener noreferrer"
                  aria-label={t('preview.action.download')}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                </a>
              )}
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onChange?.(null)}
                  aria-label={t('activity.fileUpload.remove')}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] text-[var(--text-ink-2)]"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {currentMedia.kind === 'image' && contentUrl && (
            <img
              src={contentUrl}
              alt={currentMedia.fileName}
              className="w-full max-h-64 object-contain rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            />
          )}

          {currentMedia.kind === 'audio' && contentUrl && (
            <audio controls preload="metadata" src={contentUrl} className="w-full" />
          )}
        </div>
      )}

      {/* Upload & capture controls */}
      {!readOnly && (
        <div className="p-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept={acceptString}
            onChange={(e) => void handleFileSelected(e)}
            className="hidden"
          />
          {acceptedKinds.includes('image') && (
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              capture="environment"
              onChange={(e) => void handleFileSelected(e, 'image')}
              className="hidden"
            />
          )}

          {uploading ? (
            <div className="flex items-center justify-center gap-2 py-2 text-xs font-medium text-[var(--text-ink-2)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-text)]" aria-hidden="true" />
              <span>{t('activity.fileUpload.uploading')}</span>
            </div>
          ) : recording ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--status-danger-fg)]">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--status-danger-fg)] animate-pulse" />
                <span>{t('activity.fileUpload.recording')}</span>
                <span className="font-mono-tabular">{formatAudioDuration(recordSec)}</span>
              </div>
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[var(--status-danger-fg)] text-white text-xs font-medium"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('activity.fileUpload.stopRecording')}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-xs font-medium transition-colors"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {t(currentMedia ? 'activity.fileUpload.replaceFile' : 'activity.fileUpload.chooseFile')}
                </span>
              </button>

              {acceptedKinds.includes('image') && (
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-3)] text-xs font-medium text-[var(--text-ink-2)] transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('activity.fileUpload.takePhoto')}</span>
                </button>
              )}

              {acceptedKinds.includes('audio') && (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-3)] text-xs font-medium text-[var(--text-ink-2)] transition-colors"
                >
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('activity.fileUpload.recordAudio')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 px-3 py-2 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-xs text-[var(--status-danger-fg)]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
};
