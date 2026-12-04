import React from 'react';
import { BookOpen, Globe, Lock, Users } from 'lucide-react';
import type { CourseFileVisibility, WorkspaceCourseSection } from '../../types/lms';
import { useT, type TranslateFn } from '../../i18n';

export function formatSectionVisibilityLabel(
  visibleSectionIds: string[] | undefined,
  sections: WorkspaceCourseSection[] | undefined,
  t: TranslateFn
): string {
  const ids = visibleSectionIds ?? [];
  if (ids.length === 0) return t('files.visibility.badgeSectionsEmpty');
  const sectionMap = new Map((sections ?? []).map((s) => [s.id, s.name.trim()]));
  const names = ids.map((id) => sectionMap.get(id)).filter((n): n is string => Boolean(n));
  if (names.length === 0) {
    return t('files.visibility.badgeSectionsCount', { count: ids.length });
  }
  const hasPrefix = names.every((n) => /^(kelas|class)\s+/i.test(n));
  if (hasPrefix) {
    const firstPrefix = names[0].match(/^(kelas|class)\s+/i)?.[0] ?? '';
    const stripped = names.map((n) => n.replace(/^(kelas|class)\s+/i, '').trim());
    return `${firstPrefix}${stripped.join(', ')}`;
  }
  if (names.length === 1) {
    return t('files.visibility.badgeSingleSection', { name: names[0] });
  }
  return t('files.visibility.badgeMultiSections', { names: names.join(', ') });
}

interface FileVisibilityBadgeProps {
  visibility?: CourseFileVisibility;
  visibleSectionIds?: string[];
  sections?: WorkspaceCourseSection[];
  selected?: boolean;
  compact?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}

export const FileVisibilityBadge: React.FC<FileVisibilityBadgeProps> = ({
  visibility = 'all',
  visibleSectionIds,
  sections,
  selected = false,
  compact = false,
  onClick,
}) => {
  const t = useT();

  const label =
    visibility === 'lecturer_only'
      ? t('files.visibility.badgeLecturerOnly')
      : visibility === 'activities_only'
      ? t('files.visibility.badgeActivitiesOnly')
      : visibility === 'sections'
      ? formatSectionVisibilityLabel(visibleSectionIds, sections, t)
      : t('files.visibility.badgeAll');

  const Icon =
    visibility === 'lecturer_only'
      ? Lock
      : visibility === 'activities_only'
      ? BookOpen
      : visibility === 'sections'
      ? Users
      : Globe;

  const toneClass = selected
    ? 'bg-white/15 border-white/25 text-white'
    : visibility === 'lecturer_only'
    ? 'bg-[var(--semantic-warning-tint)] border-[var(--semantic-warning)]/30 text-[var(--semantic-warning)]'
    : visibility === 'activities_only'
    ? 'bg-[var(--semantic-info-tint)] border-[var(--semantic-info)]/30 text-[var(--semantic-info)]'
    : visibility === 'sections'
    ? 'bg-[var(--brand-tint-soft)] border-[var(--brand-action)]/25 text-[var(--brand-text)]'
    : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-ink-2)]';

  const baseClass = `inline-flex items-center gap-1 rounded-md border font-medium leading-tight max-w-[min(180px,100%)] ${
    compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
  } ${toneClass} ${onClick ? 'cursor-pointer hover:opacity-85 transition-opacity' : ''}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick(e);
        }}
        title={label}
        className={baseClass}
      >
        <Icon className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} aria-hidden="true" />
        <span className="truncate">{label}</span>
      </button>
    );
  }

  return (
    <span title={label} className={baseClass}>
      <Icon className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} aria-hidden="true" />
      <span className="truncate">{label}</span>
    </span>
  );
};
