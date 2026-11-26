import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, FileText, Search, X } from 'lucide-react';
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

export interface TugasListItem extends TugasRow {
  accentColor?: string;
  /** Lecturer view */
  needsGrading: number;
  submitted: number;
  enrolled: number;
  /** Student view */
  statusLabel?: string;
  statusTone?: StatusDisplay['tone'];
  scoreLabel?: string;
}

interface TugasListProps {
  items: TugasListItem[];
  role: 'dosen' | 'mahasiswa';
  courses: { id: string; code: string }[];
  courseFilter: string;
  onCourseFilterChange: (courseId: string) => void;
  todayIso: string;
  onOpen: (item: TugasListItem) => void;
  onCreate?: () => void;
}

const INITIAL_VISIBLE = 15;
const LOAD_MORE_STEP = 25;

const GROUP_LABEL: Record<TugasGroupKey, { dosen: string; mahasiswa: string }> = {
  perhatian: { dosen: 'Perlu dinilai', mahasiswa: 'Perlu perhatian' },
  minggu_ini: { dosen: 'Dalam 7 hari', mahasiswa: 'Dalam 7 hari' },
  nanti: { dosen: 'Nanti', mahasiswa: 'Nanti' },
  selesai: { dosen: 'Selesai', mahasiswa: 'Sudah dikumpulkan' },
};

const STATUS_OPTIONS: { value: TugasStatusFilter; label: string }[] = [
  { value: 'all', label: 'Semua status' },
  { value: 'perhatian', label: 'Perlu perhatian' },
  { value: 'akan_datang', label: 'Akan datang' },
  { value: 'selesai', label: 'Selesai' },
];

const SORT_OPTIONS: { value: TugasSort; label: string }[] = [
  { value: 'tenggat', label: 'Tenggat (dikelompokkan)' },
  { value: 'judul', label: 'Judul A–Z' },
  { value: 'kelas', label: 'Kelas' },
];

const selectClass =
  'shrink-0 h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]';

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
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState<TugasStatusFilter>('all');
  const [sort, setSort] = useState<TugasSort>('tenggat');
  const [collapsed, setCollapsed] = useState<Partial<Record<TugasGroupKey, boolean>>>({
    selesai: true,
  });
  const [visible, setVisible] = useState<Partial<Record<TugasGroupKey | 'flat', number>>>({});

  const filters: TugasFilters = { query, courseId: courseFilter, category, status };
  const filtering = hasActiveFilters(filters);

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

  const renderRow = (item: TugasListItem) => {
    const overdue = !item.done && item.dueDate < todayIso;
    const dueClass = overdue
      ? 'text-[var(--semantic-danger)]'
      : item.attention && role === 'mahasiswa'
      ? 'text-[var(--semantic-warning)]'
      : 'text-[var(--text-ink-2)]';
    const pct =
      item.enrolled > 0 ? Math.min(100, Math.round((item.submitted / item.enrolled) * 100)) : 0;

    return (
      <li key={item.id}>
        <button
          type="button"
          onClick={() => onOpen(item)}
          className={`w-full text-left px-4 py-3 hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)] transition-colors ${ROW_GRID}`}
        >
          <span className="min-w-0 block col-start-1 row-start-1 md:col-start-auto md:row-start-auto">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-ink-3)]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.accentColor ?? 'var(--text-ink-3)' }}
                aria-hidden="true"
              />
              <span>{item.courseCode}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{item.category}</span>
            </span>
            <span className="block text-sm font-bold text-[var(--text-ink)] line-clamp-2 md:line-clamp-1 mt-0.5">
              {item.title}
            </span>
          </span>

          <span className={`text-xs font-semibold whitespace-nowrap col-start-1 row-start-2 md:col-start-auto md:row-start-auto ${dueClass}`}>
            {formatDueLabel(item.dueDate, item.dueTime)}
          </span>

          {role === 'dosen' ? (
            <span className="flex items-center gap-2 w-28 col-start-2 row-start-2 md:w-auto md:col-start-auto md:row-start-auto" title={`${item.submitted} dari ${item.enrolled} terkumpul`}>
              <span className="h-1.5 flex-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                <span
                  className="block h-full rounded-full bg-[var(--brand-action)]"
                  style={{ width: `${pct}%` }}
                />
              </span>
              <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-2)] whitespace-nowrap">
                {item.submitted}/{item.enrolled}
              </span>
            </span>
          ) : (
            <span className="font-mono-tabular text-xs font-semibold text-[var(--text-ink)] col-start-2 row-start-2 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-auto">
              {item.scoreLabel ?? `${item.points} poin`}
            </span>
          )}

          <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto">
            {role === 'dosen' ? (
              item.needsGrading > 0 ? (
                <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap">
                  {item.needsGrading} perlu dinilai
                </span>
              ) : item.done ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] whitespace-nowrap">
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                  Selesai dinilai
                </span>
              ) : (
                <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)] whitespace-nowrap">
                  Berjalan
                </span>
              )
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
            className="w-full px-4 py-2.5 text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)]"
          >
            Tampilkan {Math.min(rest, LOAD_MORE_STEP)} lainnya ({rest} tersisa)
          </button>
        )}
      </>
    );
  };

  return (
    <section aria-label="Daftar tugas" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative w-full md:flex-1 md:min-w-[200px] md:max-w-md">
          <span className="sr-only">Cari tugas</span>
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari judul, kelas, atau kategori…"
            className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-9 pr-3 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          />
        </label>

        <div className="flex items-center gap-2 w-full md:w-auto md:contents overflow-x-auto no-scrollbar pb-0.5 md:pb-0">
        <select
          aria-label="Filter kelas"
          value={courseFilter}
          onChange={(e) => onCourseFilterChange(e.target.value)}
          className={selectClass}
        >
          <option value="all">Semua kelas</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter kategori"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className={selectClass}
        >
          <option value="all">Semua kategori</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter status"
          value={status}
          onChange={(e) => setStatus(e.target.value as TugasStatusFilter)}
          className={selectClass}
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Urutkan"
          value={sort}
          onChange={(e) => setSort(e.target.value as TugasSort)}
          className={`${selectClass} md:ml-auto`}
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              Urut: {o.label}
            </option>
          ))}
        </select>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-3)]" aria-live="polite">
        <span>
          {filtered.length === items.length
            ? `${items.length} tugas`
            : `${filtered.length} dari ${items.length} tugas`}
        </span>
        {filtering && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 font-semibold text-[var(--brand-text)] hover:underline"
          >
            <X className="w-3 h-3" aria-hidden="true" />
            Reset filter
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Tidak ada tugas yang cocok"
          description="Coba ubah kata kunci atau filter."
          icon={FileText}
          action={
            filtering
              ? { label: 'Reset filter', onClick: resetFilters }
              : role === 'dosen' && onCreate
              ? { label: 'Buat Tugas Baru', onClick: onCreate }
              : undefined
          }
        />
      ) : (
        <div className="bento-card overflow-hidden p-0">
          <div
            className={`hidden md:grid md:grid-cols-[minmax(0,1fr)_132px_150px_148px] gap-4 px-4 py-2 text-[10px] font-bold uppercase tracking-wide text-[var(--text-ink-3)] border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]`}
            aria-hidden="true"
          >
            <span>Tugas</span>
            <span>Tenggat</span>
            <span>{role === 'dosen' ? 'Terkumpul' : 'Nilai'}</span>
            <span className="justify-self-end">Status</span>
          </div>

          {sort === 'tenggat' ? (
            TUGAS_GROUP_ORDER.map((key) => groups.find((g) => g.key === key)).map((group) => {
              if (!group) return null;
              const isCollapsed =
                Boolean(collapsed[group.key]) && !(query.trim() || status === 'selesai');
              const label = GROUP_LABEL[group.key][role];
              return (
                <div key={group.key} className="border-b border-[var(--border-subtle)] last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [group.key]: !c[group.key] }))}
                    aria-expanded={!isCollapsed}
                    className="w-full flex items-center gap-2 px-4 py-2 text-left bg-[var(--bg-surface-2)]/60 hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                    )}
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
                  {!isCollapsed && renderRows(group.rows as TugasListItem[], group.key)}
                </div>
              );
            })
          ) : (
            renderRows(flat as TugasListItem[], 'flat')
          )}
        </div>
      )}
    </section>
  );
};
