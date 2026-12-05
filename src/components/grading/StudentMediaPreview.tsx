import React from 'react';
import { Download, FileText, Image as ImageIcon, Mic } from 'lucide-react';
import type { StudentElementMediaRef } from '../../types/lms';
import {
  formatAudioDuration,
  formatMediaBytes,
  resolveActivityMediaUrl,
} from '../../shared/activityMedia';
import { useI18n } from '../../i18n';

interface StudentMediaPreviewProps {
  courseId?: string;
  media: StudentElementMediaRef;
}

export const StudentMediaPreview: React.FC<StudentMediaPreviewProps> = ({
  courseId,
  media,
}) => {
  const { t } = useI18n();
  const effectiveCourseId = courseId ?? '';
  const viewUrl = resolveActivityMediaUrl(media, effectiveCourseId);
  const downloadUrl = resolveActivityMediaUrl(media, effectiveCourseId, {
    download: true,
  });

  return (
    <div className="space-y-2.5 p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
      {media.kind === 'image' && viewUrl && (
        <div className="rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <img
            src={viewUrl}
            alt={media.fileName}
            className="w-full max-h-80 object-contain block"
          />
        </div>
      )}

      {media.kind === 'audio' && viewUrl && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[var(--text-ink-2)]">
            <Mic className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" />
            <span className="font-medium truncate">{media.fileName}</span>
            {media.durationSec != null && (
              <span className="ml-auto text-[11px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                {formatAudioDuration(media.durationSec)}
              </span>
            )}
          </div>
          <audio controls src={viewUrl} className="w-full h-9" />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {media.kind === 'image' ? (
            <ImageIcon className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
          ) : media.kind === 'audio' ? (
            <Mic className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
          ) : (
            <FileText className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
          )}
          <span className="font-medium text-[var(--text-ink)] truncate">
            {media.fileName}
          </span>
          <span className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
            ({formatMediaBytes(media.sizeBytes)})
          </span>
        </div>

        {downloadUrl && (
          <a
            href={downloadUrl}
            download={media.fileName}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-semibold text-[var(--text-ink)] hover:border-[var(--brand-action)]/40 hover:text-[var(--brand-text)] shrink-0 transition-colors"
          >
            <Download className="w-3 h-3" />
            {t('activity.fileUpload.download')}
          </a>
        )}
      </div>
    </div>
  );
};
