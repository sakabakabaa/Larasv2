import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  LayoutGrid,
  MoreVertical,
  Radio,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { LiveClassSession } from '../types/lms';
import {
  computeLiveSessionGradingStats,
  formatJakartaDateShort,
  formatJakartaTime24,
} from '../shared/liveClassHelpers';
import { ConfirmDialog, EmptyState } from './states';
import { useT, type TKey } from '../i18n';
import { AnimatedAccordion, AnimatedPortalPopover, AnimatedProgressBar } from './motion';
import { FilterButton, FilterOptionList, FilterSection, Select } from './ui/controls';

export interface LiveClassListItem {
  id: string;
  session: LiveClassSession;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  accentColor?: string;
  sectionName?: string | null;
  submittedCount: number;
  enrolled: number;
  needsReviewCount: number;
  awaitingReleaseCount: number;
  isReleased: boolean;
}

type LiveStatusFilter = 'all' | 'attention' | 'upcoming' | 'released' | 'draft';
type LiveSortKey = 'grouped' | 'newest' | 'title' | 'course';
type LiveGroupKey = 'attention' | 'upcoming' | 'draft' | 'released';

interface LiveClassListProps {
  items: LiveClassListItem[];
  courses: { id: string; code: string }[];
  courseFilter: string;
  onCourseFilterChange: (courseId: string) => void;
  onOpenGrading: (item: LiveClassListItem) => void;
  onOpenSession: (item: LiveClassListItem) => void;
  onOpenBuilder: (item: LiveClassListItem) => void;
  onDeleteSession?: (item: LiveClassListItem) => Promise<boolean | void> | void;
}

const INITIAL_VISIBLE = 15;
const LOAD_MORE_STEP = 25;

const GROUP_ORDER: readonly LiveGroupKey[] = ['attention', 'upcoming', 'draft', 'released'];

const GROUP_LABEL_KEY: Record<LiveGroupKey, TKey> = {
  attention: 'tugas.liveClass.groupAttention',
  upcoming: 'tugas.liveClass.groupUpcoming',
  draft: 'tugas.liveClass.groupDraft',
  released: 'tugas.liveClass.groupReleased',
};

const STATUS_OPTIONS: { value: LiveStatusFilter; labelKey: TKey }[] = [
  { value: 'all', labelKey: 'tugas.status.all' },
  { value: 'attention', labelKey: 'tugas.status.attention' },
  { value: 'upcoming', labelKey: 'tugas.status.upcoming' },
  { value: 'released', labelKey: 'tugas.liveClass.statusReleased' },
  { value: 'draft', labelKey: 'tugas.status.draft' },
];

const SORT_OPTIONS: { value: LiveSortKey; labelKey: TKey }[] = [
  { value: 'grouped', labelKey: 'tugas.liveClass.sortGrouped' },
  { value: 'newest', labelKey: 'tugas.liveClass.sortNewest' },
  { value: 'title', labelKey: 'tugas.sort.title' },
  { value: 'course', labelKey: 'tugas.sort.course' },
];

const selectClass =
  'shrink-0 h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]';

const ROW_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 items-center md:grid-cols-[minmax(0,1fr)_132px_150px_168px] md:gap-4';

function classifyLiveGroup(item: LiveClassListItem): LiveGroupKey {
  const s = item.session.status;
  if (s === 'draft') return 'draft';
  if (s !== 'cancelled' && (item.needsReviewCount > 0 || item.awaitingReleaseCount > 0)) {
    return 'attention';
  }
  if (s === 'live' || s === 'scheduled') return 'upcoming';
  return 'released';
}

function compareByScheduleDesc(a: LiveClassListItem, b: LiveClassListItem): number {
  const dateCmp = (b.session.scheduledDate ?? '').localeCompare(a.session.scheduledDate ?? '');
  if (dateCmp !== 0) return dateCmp;
  return (b.session.startTime ?? '').localeCompare(a.session.startTime ?? '');
}

export function buildLiveClassListItems(params: {
  sessions: readonly LiveClassSession[];
  getCourseById: (id: string) => { code: string; title: string; accentColor?: string; enrolledCount?: number } | undefined;
  sectionsByCourse?: Record<string, { id: string; name: string }[]>;
}): LiveClassListItem[] {
  const { sessions, getCourseById, sectionsByCourse } = params;
  return sessions.map((session) => {
    const course = getCourseById(session.courseId);
    const stats = computeLiveSessionGradingStats(session);
    const sectionName = session.sectionId
      ? sectionsByCourse?.[session.courseId]?.find((s) => s.id === session.sectionId)?.name ?? null
      : null;
    return {
      id: session.id,
      session,
      courseId: session.courseId,
      courseCode: course?.code ?? session.courseId,
      courseTitle: course?.title ?? '',
      accentColor: course?.accentColor,
      sectionName,
      submittedCount: stats.submittedCount,
      enrolled: Math.max(course?.enrolledCount ?? 0, stats.totalStudents, stats.submittedCount),
      needsReviewCount: stats.needsReviewCount,
      awaitingReleaseCount: stats.awaitingReleaseCount,
      isReleased: Boolean(session.resultsReleasedAt),
    };
  });
}

export const LiveClassList: React.FC<LiveClassListProps> = ({
  items,
  courses,
  courseFilter,
  onCourseFilterChange,
  onOpenGrading,
  onOpenSession,
  onOpenBuilder,
  onDeleteSession,
}) => {
  const t = useT();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<LiveStatusFilter>('all');
  const [sort, setSort] = useState<LiveSortKey>('grouped');
  const [collapsed, setCollapsed] = useState<Partial<Record<LiveGroupKey, boolean>>>({
    released: true,
  });
  const [visible, setVisible] = useState<Partial<Record<LiveGroupKey | 'flat', number>>>({});
  const [openMenu, setOpenMenu] = useState<{ id: string; top: number; right: number } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LiveClassListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    const onScroll = () => setOpenMenu(null);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [openMenu]);

  const filtering = Boolean(query.trim() || courseFilter !== 'all' || status !== 'all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (courseFilter !== 'all' && item.courseId !== courseFilter) return false;
      if (q) {
        const hay = `${item.session.title} ${item.courseCode} ${item.courseTitle} ${item.sectionName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (status !== 'all') {
        const group = classifyLiveGroup(item);
        if (status === 'attention' && group !== 'attention') return false;
        if (status === 'upcoming' && group !== 'upcoming') return false;
        if (status === 'draft' && group !== 'draft') return false;
        if (status === 'released' && group !== 'released') return false;
      }
      return true;
    });
  }, [items, query, courseFilter, status]);

  const summaryCounts = useMemo(() => {
    let awaitingRelease = 0;
    let needsReview = 0;
    for (const item of filtered) {
      if (item.session.status === 'cancelled' || item.session.status === 'draft') continue;
      awaitingRelease += item.awaitingReleaseCount;
      needsReview += item.needsReviewCount;
    }
    return { awaitingRelease, needsReview };
  }, [filtered]);

  const grouped = useMemo(() => {
    const buckets: Record<LiveGroupKey, LiveClassListItem[]> = {
      attention: [],
      upcoming: [],
      draft: [],
      released: [],
    };
    for (const item of filtered) {
      buckets[classifyLiveGroup(item)].push(item);
    }
    for (const key of GROUP_ORDER) {
      buckets[key].sort(compareByScheduleDesc);
    }
    return GROUP_ORDER.map((key) => ({ key, rows: buckets[key] })).filter((g) => g.rows.length > 0);
  }, [filtered]);

  const flat = useMemo(() => {
    if (sort === 'grouped') return [];
    const copy = filtered.slice();
    if (sort === 'newest') return copy.sort(compareByScheduleDesc);
    if (sort === 'title') {
      return copy.sort((a, b) => a.session.title.localeCompare(b.session.title));
    }
    return copy.sort((a, b) => {
      const codeCmp = a.courseCode.localeCompare(b.courseCode);
      if (codeCmp !== 0) return codeCmp;
      return compareByScheduleDesc(a, b);
    });
  }, [filtered, sort]);

  const resetFilters = () => {
    setQuery('');
    setStatus('all');
    onCourseFilterChange('all');
  };

  const actionColWidth = 'w-[92px] sm:w-[144px]';

  const getSessionStateBadge = (item: LiveClassListItem) => {
    if (item.isReleased) return t('liveGrading.sessionStatus.released');
    if (item.session.status === 'completed') return t('liveGrading.sessionStatus.completed');
    if (item.session.status === 'live') return t('liveGrading.sessionStatus.live');
    if (item.session.status === 'draft') return t('courseAsg.draftBadge');
    if (item.session.status === 'cancelled') return t('courseLive.status.cancelled');
    return t('liveGrading.sessionStatus.scheduled');
  };

  const renderRow = (item: LiveClassListItem) => {
    const isDraft = item.session.status === 'draft';
    const isCancelled = item.session.status === 'cancelled';
    const isLive = item.session.status === 'live';
    const pct =
      item.enrolled > 0
        ? Math.min(100, Math.round((item.submittedCount / item.enrolled) * 100))
        : 0;
    const formattedDate = formatJakartaDateShort(item.session.scheduledDate, 'id');
    const formattedTime = item.session.startTime ? formatJakartaTime24(item.session.startTime) : '';

    return (
      <li
        key={item.id}
        className="flex items-stretch hover:bg-[var(--bg-surface-2)] transition-colors"
      >
        <button
          type="button"
          onClick={() => (isDraft ? onOpenBuilder(item) : onOpenGrading(item))}
          className={`flex-1 min-w-0 text-left px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)] ${ROW_GRID}`}
        >
          {/* Col 1: Course dot + code + session state + title */}
          <span className="min-w-0 block col-start-1 row-start-1 md:col-start-auto md:row-start-auto">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-ink-3)]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.accentColor ?? 'var(--text-ink-3)' }}
                aria-hidden="true"
              />
              <span>{item.courseCode}</span>
              <span aria-hidden="true">·</span>
              <span>{getSessionStateBadge(item)}</span>
              {item.sectionName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{item.sectionName}</span>
                </>
              )}
            </span>
            <span className="block text-sm font-bold text-[var(--text-ink)] line-clamp-2 md:line-clamp-1 mt-0.5">
              {item.session.title}
            </span>
          </span>

          {/* Col 2: Schedule date & time */}
          <span className="text-xs font-semibold text-[var(--text-ink-2)] whitespace-nowrap col-start-1 row-start-2 md:col-start-auto md:row-start-auto">
            <span className="block">{formattedDate}</span>
            {formattedTime && (
              <span className="hidden md:block text-[11px] font-mono-tabular font-normal text-[var(--text-ink-3)]">
                {formattedTime} WIB
              </span>
            )}
          </span>

          {/* Col 3: Submitted progress bar */}
          {isDraft || isCancelled ? (
            <span className="font-mono-tabular text-[11px] font-medium text-[var(--text-ink-3)] col-start-2 row-start-2 md:col-start-auto md:row-start-auto">
              —
            </span>
          ) : (
            <span
              className="flex items-center gap-2 w-28 col-start-2 row-start-2 md:w-auto md:col-start-auto md:row-start-auto"
              title={t('tugas.submittedOf', {
                submitted: item.submittedCount,
                enrolled: item.enrolled,
              })}
            >
              <AnimatedProgressBar
                percent={pct}
                className="h-1.5 flex-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                barClassName="bg-[var(--brand-action)]"
              />
              <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-2)] whitespace-nowrap">
                {item.submittedCount}/{item.enrolled}
              </span>
            </span>
          )}

          {/* Col 4: Status pills */}
          <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto flex flex-col items-end gap-1">
            {isDraft ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]" aria-hidden="true" />
                {t('courseAsg.draftBadge')}
              </span>
            ) : isCancelled ? (
              <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)] whitespace-nowrap">
                {t('courseLive.status.cancelled')}
              </span>
            ) : item.needsReviewCount > 0 || item.awaitingReleaseCount > 0 ? (
              <>
                {item.needsReviewCount > 0 && (
                  <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap font-mono-tabular">
                    {t('tugas.liveClassNeedsReviewChip', { count: item.needsReviewCount })}
                  </span>
                )}
                {item.awaitingReleaseCount > 0 && (
                  <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] whitespace-nowrap font-mono-tabular">
                    {t('tugas.liveClassWaitingReleaseChip', { count: item.awaitingReleaseCount })}
                  </span>
                )}
              </>
            ) : item.isReleased ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] whitespace-nowrap">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                {t('tugas.liveClass.statusReleased')}
              </span>
            ) : isLive ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-action)] animate-pulse" aria-hidden="true" />
                {t('liveGrading.sessionStatus.live')}
              </span>
            ) : (
              <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)] whitespace-nowrap">
                {getSessionStateBadge(item)}
              </span>
            )}
          </span>
        </button>

        {/* Trailing Action Column (matching TugasList) */}
        <div className={`${actionColWidth} flex items-center justify-end gap-1.5 pr-3 pl-1 shrink-0`}>
          {isDraft ? (
            <button
              type="button"
              onClick={() => onOpenBuilder(item)}
              title={t('tugas.liveClass.actionBuilder')}
              className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11.5px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-action)] hover:border-[var(--brand-action)]/40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t('courseAsg.builder')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenGrading(item)}
              title={t('tugas.liveClass.actionGrade')}
              className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11.5px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-action)] hover:border-[var(--brand-action)]/40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t('tugas.liveClass.actionGrade')}</span>
            </button>
          )}

          <button
            type="button"
            aria-label={t('tugas.liveClass.moreActions', { title: item.session.title })}
            aria-expanded={openMenu?.id === item.id}
            onClick={(e) => {
              e.stopPropagation();
              if (openMenu?.id === item.id) {
                setOpenMenu(null);
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const menuHeight = onDeleteSession ? 176 : 128;
              const openUp = rect.bottom + menuHeight > window.innerHeight - 16;
              setOpenMenu({
                id: item.id,
                top: openUp ? Math.max(12, rect.top - menuHeight - 6) : rect.bottom + 6,
                right: Math.max(12, window.innerWidth - rect.right),
              });
            }}
            className="min-w-[32px] min-h-[32px] rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] inline-flex items-center justify-center transition-colors"
          >
            <MoreVertical className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </li>
    );
  };

  const renderRows = (rows: LiveClassListItem[], key: LiveGroupKey | 'flat') => {
    const limit = visible[key] ?? INITIAL_VISIBLE;
    const shown = rows.slice(0, limit);
    const rest = rows.length - shown.length;
    return (
      <>
        <ul className="divide-y divide-[var(--border-subtle)]">{shown.map(renderRow)}</ul>
        {rest > 0 && (
          <button
            type="button"
            onClick={() => setVisible((v) => ({ ...v, [key]: limit + LOAD_MORE_STEP }))}
            className="w-full px-4 py-2.5 text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)]"
          >
            {t('tugas.showMore', { shown: Math.min(rest, LOAD_MORE_STEP), rest })}
          </button>
        )}
      </>
    );
  };

  const activeMenuItem = openMenu ? items.find((i) => i.id === openMenu.id) ?? null : null;

  return (
    <section aria-label={t('tugas.liveClass.listAria')} className="space-y-3">
      {/* Toolbar: Search + Unified FilterButton */}
      <div className="flex items-center justify-between gap-2">
        <label className="relative flex-1 min-w-0 max-w-md">
          <span className="sr-only">{t('tugas.liveClass.searchLabel')}</span>
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('tugas.liveClass.searchPlaceholder')}
            className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-9 pr-3 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          />
        </label>

        <FilterButton
          label={t('files.filter.button')}
          headerTitle={t('files.filter.button')}
          activeCount={(courseFilter !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0)}
          hasCustomSort={sort !== 'grouped'}
          resetLabel={t('tugas.resetFilter')}
          onReset={() => {
            resetFilters();
            setSort('grouped');
          }}
          panelClassName="w-[300px] p-3.5"
        >
          {courses.length > 0 && (
            <FilterSection label={t('tugas.filterCourseAria')}>
              {courses.length <= 6 ? (
                <FilterOptionList
                  value={courseFilter}
                  onChange={onCourseFilterChange}
                  options={[
                    { value: 'all', label: t('tugas.allCourses') },
                    ...courses.map((c) => ({ value: c.id, label: c.code })),
                  ]}
                />
              ) : (
                <Select
                  aria-label={t('tugas.filterCourseAria')}
                  value={courseFilter}
                  onChange={(e) => onCourseFilterChange(e.target.value)}
                  className="w-full h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs"
                >
                  <option value="all">{t('tugas.allCourses')}</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code}
                    </option>
                  ))}
                </Select>
              )}
            </FilterSection>
          )}

          <FilterSection label={t('tugas.filterStatusAria')}>
            <FilterOptionList
              value={status}
              onChange={(val) => setStatus(val as LiveStatusFilter)}
              options={STATUS_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
            />
          </FilterSection>

          <FilterSection label={t('tugas.sortAria')}>
            <FilterOptionList
              layout="list"
              value={sort}
              onChange={(val) => setSort(val as LiveSortKey)}
              options={SORT_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
            />
          </FilterSection>
        </FilterButton>
      </div>

      {/* Count & summary row */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)]"
        aria-live="polite"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span>
            {filtered.length === items.length
              ? t('tugas.liveClass.countAll', { count: items.length })
              : t('tugas.liveClass.countFiltered', { shown: filtered.length, total: items.length })}
          </span>
          {(summaryCounts.awaitingRelease > 0 || summaryCounts.needsReview > 0) && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {t('tugas.liveClassSubtitle', {
                  waitingRelease: summaryCounts.awaitingRelease,
                  needsReview: summaryCounts.needsReview,
                })}
              </span>
            </>
          )}
        </div>
        {filtering && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 font-semibold text-[var(--brand-text)] hover:underline"
          >
            <X className="w-3 h-3" aria-hidden="true" />
            {t('tugas.resetFilter')}
          </button>
        )}
      </div>

      {/* Table / Empty state */}
      {filtered.length === 0 ? (
        <EmptyState
          title={filtering ? t('tugas.liveClass.emptyFilteredTitle') : t('tugas.liveClassEmptyTitle')}
          description={filtering ? t('tugas.emptyDescription') : t('tugas.liveClassEmptyDesc')}
          icon={Radio}
          action={filtering ? { label: t('tugas.resetFilter'), onClick: resetFilters } : undefined}
        />
      ) : (
        <div className="bento-card overflow-hidden p-0">
          <div
            className="hidden md:flex items-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[10px] font-bold uppercase tracking-wide text-[var(--text-ink-3)]"
            aria-hidden="true"
          >
            <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_132px_150px_168px] gap-4 px-4 py-2">
              <span>{t('tugas.liveClass.colSession')}</span>
              <span>{t('tugas.liveClass.colSchedule')}</span>
              <span>{t('tugas.colSubmitted')}</span>
              <span className="justify-self-end">{t('tugas.colStatus')}</span>
            </div>
            <div className={`${actionColWidth} pr-3 pl-1 shrink-0`} />
          </div>

          {sort === 'grouped'
            ? grouped.map((group) => {
                const isCollapsed =
                  Boolean(collapsed[group.key]) && !(query.trim() || status === 'released');
                return (
                  <div
                    key={group.key}
                    className="border-b border-[var(--border-subtle)] last:border-b-0"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsed((c) => ({ ...c, [group.key]: !c[group.key] }))
                      }
                      aria-expanded={!isCollapsed}
                      className="w-full flex items-center gap-2 px-4 py-2 text-left bg-[var(--bg-surface-2)]/60 hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[var(--text-ink-3)] transition-transform duration-150 ${
                          isCollapsed ? '-rotate-90' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={`text-xs font-bold ${
                          group.key === 'attention'
                            ? 'text-[var(--semantic-warning)]'
                            : 'text-[var(--text-ink)]'
                        }`}
                      >
                        {t(GROUP_LABEL_KEY[group.key])}
                      </span>
                      <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-3)]">
                        {group.rows.length}
                      </span>
                    </button>
                    <AnimatedAccordion open={!isCollapsed}>
                      {renderRows(group.rows, group.key)}
                    </AnimatedAccordion>
                  </div>
                );
              })
            : renderRows(flat, 'flat')}
        </div>
      )}

      {/* Fixed-position row overflow menu */}
      <AnimatedPortalPopover
        open={Boolean(openMenu && activeMenuItem)}
        placement="bottom-right"
        role="menu"
        panelRef={menuRef}
        style={openMenu ? { top: openMenu.top, right: openMenu.right } : undefined}
        className="fixed z-50 w-48 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl py-1 text-xs"
      >
        {activeMenuItem && (
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onOpenGrading(activeMenuItem);
              }}
              className="w-full px-3 py-2 text-left font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
              <span>{t('tugas.liveClass.actionGrade')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onOpenSession(activeMenuItem);
              }}
              className="w-full px-3 py-2 text-left font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
            >
              <Radio className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
              <span>{t('tugas.liveClass.actionOpenSession')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onOpenBuilder(activeMenuItem);
              }}
              className="w-full px-3 py-2 text-left font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
              <span>{t('tugas.liveClass.actionBuilder')}</span>
            </button>
            {onDeleteSession && (
              <>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = activeMenuItem;
                    setOpenMenu(null);
                    setDeleteTarget(target);
                  }}
                  className="w-full px-3 py-2 text-left font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('common.delete')}</span>
                </button>
              </>
            )}
          </>
        )}
      </AnimatedPortalPopover>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        destructive
        busy={deleting}
        title="Hapus sesi kelas live?"
        itemName={deleteTarget?.session.title ?? ''}
        description={
          deleteTarget && deleteTarget.submittedCount > 0
            ? `Sesi ini sudah memiliki ${deleteTarget.submittedCount} pengumpulan mahasiswa. Menghapus sesi akan menghapus seluruh jawaban dan nilai sesi ini secara permanen.`
            : 'Sesi kelas live dan seluruh aktivitas di dalamnya akan dihapus secara permanen.'
        }
        confirmLabel={t('common.delete')}
        onCancel={() => !deleting && setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget || !onDeleteSession || deleting) return;
          setDeleting(true);
          try {
            await onDeleteSession(deleteTarget);
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </section>
  );
};
