import React from 'react';
import { CourseFileKind, FileTagColor } from '../types/lms';

export const FINDER_TAGS: { color: FileTagColor; label: string; dotClass: string; hex: string }[] = [
  { color: 'red', label: 'Exam', dotClass: 'bg-rose-500', hex: '#F43F5E' },
  { color: 'orange', label: 'Draft', dotClass: 'bg-orange-500', hex: '#F97316' },
  { color: 'yellow', label: 'Review', dotClass: 'bg-amber-400', hex: '#FBBF24' },
  { color: 'green', label: 'Published', dotClass: 'bg-emerald-500', hex: '#10B981' },
  { color: 'blue', label: 'Lecture', dotClass: 'bg-sky-500', hex: '#0EA5E9' },
  { color: 'purple', label: 'Dataset', dotClass: 'bg-violet-500', hex: '#8B5CF6' },
];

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
        fill="#4EA5F5"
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
          <stop stopColor="#75C2FF" />
          <stop offset="1" stopColor="#2E8AF0" />
        </linearGradient>
      </defs>
    </svg>
  );
};

const KIND_STYLE: Record<CourseFileKind, { ext: string; band: string; text: string }> = {
  pdf: { ext: 'PDF', band: '#DC2626', text: '#FFFFFF' },
  doc: { ext: 'DOC', band: '#2563EB', text: '#FFFFFF' },
  slides: { ext: 'PPT', band: '#D97706', text: '#FFFFFF' },
  dataset: { ext: 'CSV', band: '#7C3AED', text: '#FFFFFF' },
  image: { ext: 'IMG', band: '#0D9488', text: '#FFFFFF' },
  audio: { ext: 'MP3', band: '#4F46E5', text: '#FFFFFF' },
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
        fill="#FFFFFF"
        stroke="#D1D5DB"
        strokeWidth="1.5"
      />
      {/* Corner fold */}
      <path
        d="M31 1V9C31 10.657 32.343 12 34 12H42L31 1Z"
        fill="#F3F4F6"
        stroke="#D1D5DB"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Subtle text lines */}
      <rect x="12" y="18" width="20" height="2" rx="1" fill="#E5E7EB" />
      <rect x="12" y="23" width="24" height="2" rx="1" fill="#E5E7EB" />
      <rect x="12" y="28" width="16" height="2" rx="1" fill="#E5E7EB" />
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
