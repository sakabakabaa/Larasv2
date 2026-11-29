import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Trash2, Upload, X } from 'lucide-react';
import type { Course } from '../../types/lms';
import { generateRequestId, getApi } from '../../data/api';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';
import { CourseCoverImage } from './CourseCoverImage';

const MAX_THUMBNAIL_BYTES = 3 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface CourseThumbnailModalProps {
  course: Course;
  open: boolean;
  onClose: () => void;
}

export const CourseThumbnailModal: React.FC<CourseThumbnailModalProps> = ({
  course,
  open,
  onClose,
}) => {
  const { role, refreshWorkspace, pushToast } = useLMS();
  const t = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (role !== 'dosen') return null;

  const hasCover = Boolean(course.coverImage && course.coverImage.trim().length > 0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMsg(t('courseThumbnail.invalidType'));
      return;
    }
    if (file.size > MAX_THUMBNAIL_BYTES) {
      setErrorMsg(t('courseThumbnail.tooLarge'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      setErrorMsg(t('courseThumbnail.readError'));
    };
    reader.onload = async () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',').pop() || '' : result;
      if (!base64) {
        setErrorMsg(t('courseThumbnail.readError'));
        return;
      }

      setBusy('upload');
      try {
        const res = await getApi().courses.uploadThumbnail(
          course.id,
          { contentBase64: base64, mimeType: file.type },
          generateRequestId()
        );
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        await refreshWorkspace();
        pushToast(t('courseThumbnail.toastUploaded'), 'success');
      } finally {
        setBusy(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemove = async () => {
    if (!hasCover || busy) return;
    setBusy('remove');
    setErrorMsg(null);
    try {
      const res = await getApi().courses.removeThumbnail(course.id, generateRequestId());
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      await refreshWorkspace();
      pushToast(t('courseThumbnail.toastRemoved'), 'success');
    } finally {
      setBusy(null);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={() => {
        if (!busy) onClose();
      }}
      ariaLabel={t('courseThumbnail.modalTitle')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl max-w-lg w-full flex flex-col overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-center shrink-0">
            <ImageIcon className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight truncate">
              {t('courseThumbnail.modalTitle')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('courseThumbnail.modalSubtitle')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={Boolean(busy)}
          aria-label={t('common.close')}
          className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)] shrink-0 disabled:opacity-50"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-6 space-y-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text-ink-2)]">
            {t('courseThumbnail.previewLabel')}
          </p>
          <div className="relative h-44 w-full rounded-[16px] overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface-3)]">
            <CourseCoverImage
              src={course.coverImage}
              alt={course.title}
              code={course.code}
              accentColor={course.accentColor}
              className="w-full h-full object-cover"
            />
          </div>
          {!hasCover && (
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('courseThumbnail.noImageState')}
            </p>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger)]/10 text-xs font-medium text-[var(--semantic-danger)]"
          >
            {errorMsg}
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="sr-only"
          aria-label={hasCover ? t('courseThumbnail.replaceBtn') : t('courseThumbnail.uploadBtn')}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <span className="text-[11px] text-[var(--text-ink-3)]">
            {t('courseThumbnail.formatHint')}
          </span>

          <div className="flex items-center gap-2">
            {hasCover && (
              <button
                type="button"
                onClick={handleRemove}
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--semantic-danger)] transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {busy === 'remove'
                    ? t('courseThumbnail.removing')
                    : t('courseThumbnail.removeBtn')}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white transition-colors disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {busy === 'upload'
                  ? t('courseThumbnail.uploading')
                  : hasCover
                  ? t('courseThumbnail.replaceBtn')
                  : t('courseThumbnail.uploadBtn')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </AnimatedModal>
  );
};
