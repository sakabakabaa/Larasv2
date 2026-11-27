import React from 'react';
import { CourseFileKind, FileTagColor } from '../types/lms';
import type { TKey } from '../i18n';

export const FINDER_TAGS: { color: FileTagColor; labelKey: TKey; dotClass: string }[] = [
  { color: 'red', labelKey: 'files.tag.exam', dotClass: 'bg-[var(--semantic-danger-solid)]' },
  { color: 'orange', labelKey: 'files.tag.draft', dotClass: 'bg-[var(--brand-500)]' },
  { color: 'yellow', labelKey: 'files.tag.review', dotClass: 'bg-[var(--semantic-warning)]' },
  { color: 'green', labelKey: 'files.tag.published', dotClass: 'bg-[var(--semantic-success)]' },
  { color: 'blue', labelKey: 'files.tag.lecture', dotClass: 'bg-[var(--semantic-info)]' },
  { color: 'purple', labelKey: 'files.tag.dataset', dotClass: 'bg-[var(--semantic-accent)]' },
];

/** Short kind label (filters, pickers, table column). */
export const FILE_KIND_LABEL_KEYS: Record<CourseFileKind, TKey> = {
  pdf: 'files.kind.pdf',
  doc: 'files.kind.doc',
  slides: 'files.kind.slides',
  dataset: 'files.kind.dataset',
  image: 'files.kind.image',
  audio: 'files.kind.audio',
};

/** Longer kind label used in the mobile info sheet. */
export const FILE_KIND_DETAIL_LABEL_KEYS: Record<CourseFileKind, TKey> = {
  pdf: 'files.kindDetail.pdf',
  doc: 'files.kindDetail.doc',
  slides: 'files.kindDetail.slides',
  dataset: 'files.kindDetail.dataset',
  image: 'files.kindDetail.image',
  audio: 'files.kindDetail.audio',
};

export function getTagMeta(color: FileTagColor) {
  return FINDER_TAGS.find((t) => t.color === color) ?? FINDER_TAGS[4];
}

export const MacFolderIcon: React.FC<{ size?: 'sm' | 'md' | 'lg'; open?: boolean }> = ({
  size = 'md',
  open = false,
}) => {
  const dims = size === 'sm' ? 'w-5 h-5' : size === 'lg' ? 'w-16 h-16' : 'w-12 h-12';
  return (
    <svg viewBox="0 0 64 56" fill="none" className={`${dims} shrink-0 select-none`} aria-hidden="true">
      {/* Back tab */}
      <path
        d="M4 11C4 7.686 6.686 5 10 5H22.2C24.1 5 25.88 5.9 27.02 7.42L29.2 10.3C29.76 11.05 30.64 11.5 31.58 11.5H54C57.314 11.5 60 14.186 60 17.5V45C60 48.314 57.314 51 54 51H10C6.686 51 4 48.314 4 45V11Z"
        fill="var(--semantic-info)"
      />
      {/* Front folder body */}
      <path
        d={
          open
            ? 'M2.5 22C2.5 18.686 5.186 16 8.5 16H55.5C58.814 16 61.5 18.686 61.5 22L58.5 46C58.15 48.86 55.72 51 52.84 51H11.16C8.28 51 5.85 48.86 5.5 46L2.5 22Z'
            : 'M4 18.5C4 15.739 6.239 13.5 9 13.5H55C57.761 13.5 60 15.739 60 18.5V45.5C60 48.538 57.538 51 54.5 51H9.5C6.462 51 4 48.538 4 45.5V18.5Z'
        }
        fill="url(#macFolderGrad)"
      />
      {/* Subtle top highlight ridge */}
      <path
        d="M5 17.5H59"
        stroke="white"
        strokeOpacity="0.38"
        strokeWidth="1.2"
      />
      <defs>
        <linearGradient id="macFolderGrad" x1="32" y1="13" x2="32" y2="51" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--semantic-info)" stopOpacity="0.72" />
          <stop offset="1" stopColor="var(--semantic-info)" />
        </linearGradient>
      </defs>
    </svg>
  );
};

const KIND_STYLE: Record<CourseFileKind, { ext: string; band: string; text: string }> = {
  pdf: { ext: 'PDF', band: 'var(--semantic-danger-solid)', text: 'var(--on-danger-solid)' },
  doc: { ext: 'DOC', band: 'var(--semantic-info)', text: 'var(--on-brand)' },
  slides: { ext: 'PPT', band: 'var(--semantic-warning-solid)', text: 'var(--on-warning-solid)' },
  dataset: { ext: 'CSV', band: 'var(--semantic-accent)', text: 'var(--on-brand)' },
  image: { ext: 'IMG', band: 'var(--semantic-success-solid)', text: 'var(--on-success-solid)' },
  audio: { ext: 'MP3', band: 'var(--brand-action)', text: 'var(--on-brand)' },
};

export const MacFileIcon: React.FC<{ kind: CourseFileKind; size?: 'sm' | 'md' | 'lg' }> = ({
  kind,
  size = 'md',
}) => {
  const dims = size === 'sm' ? 'w-5 h-6' : size === 'lg' ? 'w-14 h-16' : 'w-11 h-12';
  const meta = KIND_STYLE[kind] ?? KIND_STYLE.doc;

  return (
    <svg viewBox="0 0 48 56" fill="none" className={`${dims} shrink-0 select-none`} aria-hidden="true">
      {/* Paper body */}
      <path
        d="M6 5C6 2.791 7.791 1 10 1H31L42 12V51C42 53.209 40.209 55 38 55H10C7.791 55 6 53.209 6 51V5Z"
        fill="var(--bg-surface)"
        stroke="var(--border-strong)"
        strokeWidth="1.5"
      />
      {/* Corner fold */}
      <path
        d="M31 1V9C31 10.657 32.343 12 34 12H42L31 1Z"
        fill="var(--bg-surface-2)"
        stroke="var(--border-strong)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Subtle text lines */}
      <rect x="12" y="18" width="20" height="2" rx="1" fill="var(--border-subtle)" />
      <rect x="12" y="23" width="24" height="2" rx="1" fill="var(--border-subtle)" />
      <rect x="12" y="28" width="16" height="2" rx="1" fill="var(--border-subtle)" />
      {/* Extension ribbon */}
      <rect x="10" y="36" width="28" height="13" rx="3" fill={meta.band} />
      <text
        x="24"
        y="45.2"
        textAnchor="middle"
        fill={meta.text}
        fontSize="8.5"
        fontWeight="700"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        {meta.ext}
      </text>
    </svg>
  );
};
