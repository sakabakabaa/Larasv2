import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  FileText,
  Loader2,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { BatchAiJobStatus } from '../types/lms';
import {
  DEFAULT_TUGAS_FILTERS,
  groupRows,
  hasActiveFilters,
  matchesFilters,
  sortRows,
  TUGAS_GROUP_ORDER,
  type TugasFilters,
  type TugasGroupKey,
  type TugasRow,
  type TugasSort,
  type TugasStatusFilter,
} from '../shared/tugasList';
import { formatDueLabel, getStatusPillClasses } from '../utils/formatters';
import type { StatusDisplay } from '../utils/formatters';
import { EmptyState } from './states';
import { useT, type TKey } from '../i18n';
import { AnimatedAccordion, AnimatedProgressBar, AnimatedSheet } from './motion';
import { FilterButton, FilterOptionList, FilterSection, Select } from './ui/controls';
import { FilterChipRail } from './mobile/FilterChipRail';

export interface TugasListItem extends TugasRow {
  accentColor?: string;
  /** Lecturer view */
  /** Set when the task is for one class only. */
  className?: string;
  needsGrading: number;
  submitted: number;
  enrolled: number;
  isInteractive?: boolean;
  canPreGrade?: boolean;
  activeBatchStatus?: BatchAiJobStatus | null;
  /** Student view */
  statusLabel?: string;
  statusTone?: StatusDisplay['tone'];
  scoreLabel?: string;
  hasUnseenGrade?: boolean;
}

interface TugasListProps {
  items: TugasListItem[];
  role: 'dosen' | 'mahasiswa';
  courses: { id: string; code: string; accentColor?: string }[];
  courseFilter: string;
  onCourseFilterChange: (courseId: string) => void;
  todayIso: string;
  onOpen: (item: TugasListItem) => void;
  onCreate?: () => void;
  onPreGrade?: (item: TugasListItem) => void;
  renderRowActions?: (item: TugasListItem) => React.ReactNode;
}

const INITIAL_VISIBLE = 15;
const LOAD_MORE_STEP = 25;

const GROUP_LABEL: Record<TugasGroupKey, { dosen: TKey; mahasiswa: TKey }> = {
  perhatian: { dosen: 'tugas.group.needsGrading', mahasiswa: 'tugas.group.needsAttention' },
  minggu_ini: { dosen: 'tugas.group.within7Days', mahasiswa: 'tugas.group.within7Days' },
  nanti: { dosen: 'tugas.group.later', mahasiswa: 'tugas.group.later' },
  selesai: { dosen: 'tugas.group.done', mahasiswa: 'tugas.group.submitted' },
};

const STATUS_OPTIONS_DOSEN: { value: TugasStatusFilter; labelKey: TKey }[] = [
  { value: 'all', labelKey: 'tugas.status.all' },
  { value: 'draft', labelKey: 'tugas.status.draft' },
  { value: 'perhatian', labelKey: 'tugas.status.attention' },
  { value: 'akan_datang', labelKey: 'tugas.status.upcoming' },
  { value: 'selesai', labelKey: 'tugas.status.done' },
];

const STATUS_OPTIONS_MAHASISWA: { value: TugasStatusFilter; labelKey: TKey }[] = [
  { value: 'all', labelKey: 'tugas.status.all' },
  { value: 'perhatian', labelKey: 'tugas.status.attention' },
  { value: 'akan_datang', labelKey: 'tugas.status.upcoming' },
  { value: 'selesai', labelKey: 'tugas.status.done' },
];

const SORT_OPTIONS: { value: TugasSort; labelKey: TKey }[] = [
  { value: 'tenggat', labelKey: 'tugas.sort.dueGrouped' },
  { value: 'judul', labelKey: 'tugas.sort.title' },
  { value: 'kelas', labelKey: 'tugas.sort.course' },
];

const ROW_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 items-center md:grid-cols-[minmax(0,1fr)_132px_150px_148px] md:gap-4';

export const TugasList: React.FC<TugasListProps> = ({
  items,
  role,
  courses,
  courseFilter,
  onCourseFilterChange,
  todayIso,
  onOpen,
  onCreate,
  onPreGrade,
  renderRowActions,
}) => {
  const t = useT();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState<TugasStatusFilter>('all');
  const [sort, setSort] = useState<TugasSort>('tenggat');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Partial<Record<TugasGroupKey, boolean>>>({
    selesai: true,
  });
  const [visible, setVisible] = useState<Partial<Record<TugasGroupKey | 'flat', number>>>({});

  const filters: TugasFilters = { query, courseId: courseFilter, category, status };
  const filtering = hasActiveFilters(filters);
  const activeFilterCount =
    (courseFilter !== 'all' ? 1 : 0) +
    (category !== 'all' ? 1 : 0) +
    (status !== 'all' ? 1 : 0);

  const categories = useMemo(
    () => Array.from(new Set(items.map((i) => i.category))).sort((a, b) => a.localeCompare(b)),
    [items]
  );

  const filtered = useMemo(
    () => items.filter((i) => matchesFilters(i, filters, todayIso)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, query, courseFilter, category, status, todayIso]
  );

  const groups = useMemo(() => groupRows(filtered, todayIso), [filtered, todayIso]);
  const flat = useMemo(
    () => (sort === 'tenggat' ? [] : sortRows(filtered, sort)),
    [filtered, sort]
  );

  const resetFilters = () => {
    setQuery(DEFAULT_TUGAS_FILTERS.query);
    setCategory(DEFAULT_TUGAS_FILTERS.category);
    setStatus(DEFAULT_TUGAS_FILTERS.status);
    onCourseFilterChange(DEFAULT_TUGAS_FILTERS.courseId);
  };

  const statusChips = useMemo(
    () =>
      (role === 'dosen' ? STATUS_OPTIONS_DOSEN : STATUS_OPTIONS_MAHASISWA).map((opt) => ({
        id: opt.value,
        label: t(opt.labelKey),
      })),
    [role, t]
  );

  const courseChips = useMemo(
    () =>
      courses.length > 1
        ? courses.map((c) => ({
            id: c.id,
            label: c.code,
            accentColor: c.accentColor,
          }))
        : [],
    [courses]
  );

  const hasPreGradeCol = useMemo(
    () =>
      role === 'dosen' &&
      Boolean(onPreGrade) &&
      filtered.some((item) => item.needsGrading > 0 && (item.canPreGrade ?? !item.isInteractive)),
    [role, onPreGrade, filtered]
  );
  const hasTrailingMenu = role === 'dosen' && Boolean(renderRowActions);
  const actionColWidth = hasPreGradeCol
    ? hasTrailingMenu
      ? 'w-[92px] sm:w-[168px]'
      : 'w-[52px] sm:w-[132px]'
    : hasTrailingMenu
    ? 'w-11'
    : '';

  const renderRow = (item: TugasListItem) => {
    const overdue = !item.done && item.dueDate < todayIso;
    const dueClass = overdue
      ? 'text-[var(--semantic-danger)]'
      : item.attention && role === 'mahasiswa'
      ? 'text-[var(--semantic-warning)]'
      : 'text-[var(--text-ink-2)]';
    const pct =
      item.enrolled > 0 ? Math.min(100, Math.round((item.submitted / item.enrolled) * 100)) : 0;

    const canQuickPreGrade =
      role === 'dosen' &&
      Boolean(onPreGrade) &&
      item.needsGrading > 0 &&
      (item.canPreGrade ?? !item.isInteractive);
    const isBatchRunning =
      item.activeBatchStatus === 'queued' || item.activeBatchStatus === 'running';

    return (
      <li
        key={item.id}
        className="flex items-stretch hover:bg-[var(--bg-surface-2)] active:bg-[var(--bg-surface-2)] transition-colors"
      >
        <button
          type="button"
          onClick={() => onOpen(item)}
          className={`flex-1 min-w-0 min-h-[60px] lg:min-h-0 text-left px-4 py-3.5 lg:py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)] ${ROW_GRID}`}
        >
          <span className="min-w-0 block col-start-1 row-start-1 md:col-start-auto md:row-start-auto">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-ink-3)]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.accentColor ?? 'var(--text-ink-3)' }}
                aria-hidden="true"
              />
              <span>{item.courseCode}</span>
              {item.className && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">{t('sections.label', { name: item.className })}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="truncate">{item.category}</span>
            </span>
            <span className="flex items-center gap-2 mt-0.5 min-w-0">
              <span className="text-sm font-bold text-[var(--text-ink)] line-clamp-2 md:line-clamp-1 min-w-0">
                {item.title}
              </span>
              {role === 'mahasiswa' && item.hasUnseenGrade && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] whitespace-nowrap shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-action)]" aria-hidden="true" />
                  {t('notifications.pill.newGrade')}
                </span>
              )}
            </span>
          </span>

          <span className={`text-xs font-semibold whitespace-nowrap col-start-1 row-start-2 md:col-start-auto md:row-start-auto ${dueClass}`}>
            {formatDueLabel(item.dueDate, item.dueTime)}
          </span>

          {role === 'dosen' ? (
            item.published === false ? (
              <span className="font-mono-tabular text-[11px] font-medium text-[var(--text-ink-3)] col-start-2 row-start-2 md:col-start-auto md:row-start-auto">
                —
              </span>
            ) : (
              <span className="flex items-center gap-2 w-28 col-start-2 row-start-2 md:w-auto md:col-start-auto md:row-start-auto" title={t('tugas.submittedOf', { submitted: item.submitted, enrolled: item.enrolled })}>
                <AnimatedProgressBar
                  percent={pct}
                  className="h-1.5 flex-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                  barClassName="bg-[var(--brand-action)]"
                />
                <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-2)] whitespace-nowrap">
                  {item.submitted}/{item.enrolled}
                </span>
              </span>
            )
          ) : (
            <span className="font-mono-tabular text-xs font-semibold text-[var(--text-ink)] col-start-2 row-start-2 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-auto">
              {item.scoreLabel ?? t('tugas.points', { points: item.points })}
            </span>
          )}

          <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto flex flex-col items-end gap-1">
            {role === 'dosen' ? (
              <>
                {item.published === false ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]" aria-hidden="true" />
                    {t('courseAsg.draftBadge')}
                  </span>
                ) : item.needsGrading > 0 ? (
                  <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap">
                    {t('tugas.needsGrading', { count: item.needsGrading })}
                  </span>
                ) : item.done ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] whitespace-nowrap">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    {t('tugas.graded')}
                  </span>
                ) : (
                  <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)] whitespace-nowrap">
                    {t('tugas.inProgress')}
                  </span>
                )}
                {isBatchRunning && item.activeBatchStatus && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--brand-action)] whitespace-nowrap">
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    <span>{t(`batchPreGrade.status.${item.activeBatchStatus}`)}</span>
                  </span>
                )}
              </>
            ) : (
              item.statusLabel && (
                <span
                  className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusPillClasses(
                    item.statusTone ?? 'slate'
                  )}`}
                >
                  {item.statusLabel}
                </span>
              )
            )}
          </span>
        </button>

        {actionColWidth && (
          <div className={`${actionColWidth} flex items-center justify-end gap-1.5 pr-3 pl-1 shrink-0`}>
            {canQuickPreGrade && onPreGrade && (
              <button
                type="button"
                onClick={() => onPreGrade(item)}
                title={t('batchPreGrade.action')}
                className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11.5px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-action)] hover:border-[var(--brand-action)]/40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{t('batchPreGrade.actionShort')}</span>
              </button>
            )}
            {renderRowActions?.(item)}
          </div>
        )}
      </li>
    );
  };

  const renderRows = (rows: TugasListItem[], key: TugasGroupKey | 'flat') => {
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
            className="w-full min-h-[44px] px-4 py-2.5 text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)]"
          >
            {t('tugas.showMore', { shown: Math.min(rest, LOAD_MORE_STEP), rest })}
          </button>
        )}
      </>
    );
  };

  return (
    <section aria-label={t('tugas.listAria')} className="space-y-3">
      {/* Search + Desktop Filter popover / Mobile Sheet trigger */}
      <div className="flex items-center justify-between gap-2">
        <label className="relative flex-1 min-w-0 max-w-md">
          <span className="sr-only">{t('tugas.searchLabel')}</span>
          <Search
            className="w-4 h-4 absolute left-3.5 lg:left-3 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('tugas.searchPlaceholder')}
            className="h-10 lg:h-9 w-full rounded-full lg:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-10 lg:pl-9 pr-3 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          />
        </label>

        {/* Mobile (< lg): compact Filter & Sort bottom-sheet trigger */}
        <button
          type="button"
          onClick={() => setMobileFilterOpen(true)}
          aria-label={t('files.filter.button')}
          className={`lg:hidden shrink-0 inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full border text-xs font-semibold transition-colors tactile-press ${
            activeFilterCount > 0 || sort !== 'tenggat'
              ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('files.filter.button')}</span>
          {activeFilterCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[var(--brand-action)] text-white font-mono-tabular text-[10px] leading-none">
              {activeFilterCount}
            </span>
          )}
        </button>

        {/* Desktop (lg+): unchanged FilterButton popover */}
        <div className="hidden lg:block">
          <FilterButton
            label={t('files.filter.button')}
            headerTitle={t('files.filter.button')}
            activeCount={activeFilterCount}
            hasCustomSort={sort !== 'tenggat'}
            resetLabel={t('tugas.resetFilter')}
            onReset={() => {
              resetFilters();
              setSort('tenggat');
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

            {categories.length > 0 && (
              <FilterSection label={t('tugas.filterCategoryAria')}>
                <FilterOptionList
                  value={category}
                  onChange={setCategory}
                  options={[
                    { value: 'all', label: t('tugas.allCategories') },
                    ...categories.map((c) => ({ value: c, label: c })),
                  ]}
                />
              </FilterSection>
            )}

            <FilterSection label={t('tugas.filterStatusAria')}>
              <FilterOptionList
                value={status}
                onChange={(val) => setStatus(val as TugasStatusFilter)}
                options={(role === 'dosen' ? STATUS_OPTIONS_DOSEN : STATUS_OPTIONS_MAHASISWA).map(
                  (o) => ({ value: o.value, label: t(o.labelKey) })
                )}
              />
            </FilterSection>

            <FilterSection label={t('tugas.sortAria')}>
              <FilterOptionList
                layout="list"
                value={sort}
                onChange={(val) => setSort(val as TugasSort)}
                options={SORT_OPTIONS.map((o) => ({
                  value: o.value,
                  label: t(o.labelKey),
                }))}
              />
            </FilterSection>
          </FilterButton>
        </div>
      </div>

      {/* Mobile (< lg): YouTube-style horizontal filter chip rail (status + course toggles) */}
      <FilterChipRail
        items={statusChips}
        activeId={status}
        onSelect={(val) => setStatus(val as TugasStatusFilter)}
        secondaryItems={courseChips}
        secondaryActiveId={courseFilter}
        onSecondarySelect={onCourseFilterChange}
        ariaLabel={t('tugas.filterStatusAria')}
        className="lg:hidden -mx-4 sm:-mx-8 px-4 sm:px-8 py-0.5"
      />

      <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-3)]" aria-live="polite">
        <span>
          {filtered.length === items.length
            ? t('tugas.countAll', { count: items.length })
            : t('tugas.countFiltered', { shown: filtered.length, total: items.length })}
        </span>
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

      {filtered.length === 0 ? (
        <EmptyState
          title={t('tugas.emptyTitle')}
          description={t('tugas.emptyDescription')}
          icon={FileText}
          action={
            filtering
              ? { label: t('tugas.resetFilter'), onClick: resetFilters }
              : role === 'dosen' && onCreate
              ? { label: t('tugas.createNew'), onClick: onCreate }
              : undefined
          }
        />
      ) : (
        /* Threads-style edge-to-edge hairline feed on < lg, bento-card on lg+ */
        <div className="-mx-4 sm:-mx-8 lg:mx-0 bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] lg:border lg:rounded-[24px] lg:shadow-[0_12px_32px_rgba(15,23,42,0.06)] overflow-hidden p-0">
          <div
            className="hidden md:flex items-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[10px] font-bold uppercase tracking-wide text-[var(--text-ink-3)]"
            aria-hidden="true"
          >
            <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_132px_150px_148px] gap-4 px-4 py-2">
              <span>{t('tugas.colAssignment')}</span>
              <span>{t('tugas.colDue')}</span>
              <span>{role === 'dosen' ? t('tugas.colSubmitted') : t('tugas.colScore')}</span>
              <span className="justify-self-end">{t('tugas.colStatus')}</span>
            </div>
            {actionColWidth && <div className={`${actionColWidth} pr-3 pl-1 shrink-0`} />}
          </div>

          {sort === 'tenggat' ? (
            TUGAS_GROUP_ORDER.map((key) => groups.find((g) => g.key === key)).map((group) => {
              if (!group) return null;
              const isCollapsed =
                Boolean(collapsed[group.key]) && !(query.trim() || status === 'selesai');
              const label = t(GROUP_LABEL[group.key][role]);
              return (
                <div key={group.key} className="border-b border-[var(--border-subtle)] last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [group.key]: !c[group.key] }))}
                    aria-expanded={!isCollapsed}
                    className="w-full min-h-[40px] lg:min-h-0 flex items-center gap-2 px-4 py-2.5 lg:py-2 text-left bg-[var(--bg-surface-2)]/60 hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[var(--text-ink-3)] transition-transform duration-150 ${
                        isCollapsed ? '-rotate-90' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span
                      className={`text-xs font-bold ${
                        group.key === 'perhatian'
                          ? 'text-[var(--semantic-warning)]'
                          : 'text-[var(--text-ink)]'
                      }`}
                    >
                      {label}
                    </span>
                    <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-3)]">
                      {group.rows.length}
                    </span>
                  </button>
                  <AnimatedAccordion open={!isCollapsed}>
                    {renderRows(group.rows as TugasListItem[], group.key)}
                  </AnimatedAccordion>
                </div>
              );
            })
          ) : (
            renderRows(flat as TugasListItem[], 'flat')
          )}
        </div>
      )}

      {/* Mobile (< lg) swipe-friendly Filter & Sort bottom sheet */}
      <AnimatedSheet
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        ariaLabel={t('files.filter.button')}
        panelClassName="bg-[var(--bg-surface)] rounded-t-[24px] w-full max-h-[82dvh] flex flex-col border-t border-[var(--border-subtle)] shadow-2xl"
      >
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-[var(--border-strong)]" aria-hidden="true" />
        </div>
        <div className="px-5 py-2.5 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
          <h2 className="text-sm font-bold text-[var(--text-ink)]">{t('files.filter.button')}</h2>
          <div className="flex items-center gap-3">
            {(filtering || sort !== 'tenggat') && (
              <button
                type="button"
                onClick={() => {
                  resetFilters();
                  setSort('tenggat');
                }}
                className="text-xs font-semibold text-[var(--brand-text)]"
              >
                {t('tugas.resetFilter')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              aria-label={t('common.close')}
              className="p-1.5 rounded-full text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {courses.length > 0 && (
            <FilterSection label={t('tugas.filterCourseAria')}>
              <FilterOptionList
                value={courseFilter}
                onChange={onCourseFilterChange}
                options={[
                  { value: 'all', label: t('tugas.allCourses') },
                  ...courses.map((c) => ({ value: c.id, label: c.code })),
                ]}
              />
            </FilterSection>
          )}

          {categories.length > 0 && (
            <FilterSection label={t('tugas.filterCategoryAria')}>
              <FilterOptionList
                value={category}
                onChange={setCategory}
                options={[
                  { value: 'all', label: t('tugas.allCategories') },
                  ...categories.map((c) => ({ value: c, label: c })),
                ]}
              />
            </FilterSection>
          )}

          <FilterSection label={t('tugas.filterStatusAria')}>
            <FilterOptionList
              value={status}
              onChange={(val) => setStatus(val as TugasStatusFilter)}
              options={(role === 'dosen' ? STATUS_OPTIONS_DOSEN : STATUS_OPTIONS_MAHASISWA).map(
                (o) => ({ value: o.value, label: t(o.labelKey) })
              )}
            />
          </FilterSection>

          <FilterSection label={t('tugas.sortAria')}>
            <FilterOptionList
              layout="list"
              value={sort}
              onChange={(val) => setSort(val as TugasSort)}
              options={SORT_OPTIONS.map((o) => ({
                value: o.value,
                label: t(o.labelKey),
              }))}
            />
          </FilterSection>
        </div>

        <div className="px-5 pt-3 pb-[calc(14px+var(--safe-bottom))] border-t border-[var(--border-subtle)] shrink-0">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(false)}
            className="w-full min-h-[44px] rounded-full bg-[var(--text-ink)] text-[var(--bg-surface)] text-sm font-semibold tactile-press"
          >
            {t('common.done')}
          </button>
        </div>
      </AnimatedSheet>
    </section>
  );
};
