import React, { useEffect, useState } from 'react';
import {
  Download,
  FileAudio,
  FileImage,
  FileText,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { classifyPreviewFile } from '../../shared/filePreview';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';
import { FilePreviewBody, FilePreviewTarget } from './FilePreviewBody';

interface FilePreviewModalProps {
  target: FilePreviewTarget | null;
  onClose: () => void;
  onDownload?: () => void;
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  target,
  onClose,
  onDownload,
}) => {
  const t = useT();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!target) {
      setExpanded(false);
    }
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  const fileName = target
    ? target.kind === 'localFile'
      ? target.fileName || target.file.name
      : target.fileName
    : '';
  const mimeType =
    target?.kind === 'localFile'
      ? target.file.type
      : target?.kind === 'courseFile' || target?.kind === 'mediaUrl'
      ? target.mimeType
      : undefined;
  const previewKind = classifyPreviewFile(fileName, mimeType);

  const Icon =
    previewKind === 'image'
      ? FileImage
      : previewKind === 'audio'
      ? FileAudio
      : FileText;

  return (
    <AnimatedModal
      open={Boolean(target)}
      onBackdropClick={onClose}
      containerClassName="fixed inset-0 top-[var(--impersonation-bar-h)] z-[70] flex items-center justify-center p-2 sm:p-4"
      scrimClassName="bg-slate-950/55 backdrop-blur-[2px]"
      panelClassName={`bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl w-full flex flex-col overflow-hidden transition-[max-width,height] duration-200 ${
        expanded
          ? 'max-w-[96vw] h-[94vh]'
          : 'max-w-4xl h-[86vh]'
      }`}
      ariaLabel={fileName || t('preview.modal.title')}
    >
      {target && (
        <>
          <div className="px-4 sm:px-5 py-3 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                  {fileName}
                </p>
                {target.subtitle && (
                  <p className="text-[11px] font-mono text-[var(--text-ink-3)] truncate">
                    {target.subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-label={expanded ? t('preview.action.collapse') : t('preview.action.expand')}
                title={expanded ? t('preview.action.collapse') : t('preview.action.expand')}
                className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
              >
                {expanded ? (
                  <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>

              {onDownload && (
                <button
                  type="button"
                  onClick={onDownload}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('preview.action.download')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label={t('preview.action.close')}
                title={t('preview.action.close')}
                className="w-8 h-8 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <FilePreviewBody
            target={target}
            keyboardEnabled
            onDownload={onDownload}
          />
        </>
      )}
    </AnimatedModal>
  );
};
