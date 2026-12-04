import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, RefreshCw, Search, UserRound } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT, type TranslationKey } from '../../i18n';
import { api, toApiError, unwrapResult, type AdminCourseRowDTO } from '../../data/api';
import {
  courseFlags,
  daysSince,
  filterAndSortCourses,
  type AdminCourseFilter,
  type AdminCourseFlag,
  type AdminCourseSort,
} from '../../shared/adminCourses';
import { formatCourseTerm } from '../../shared/courseOverview';
import { EmptyState, ErrorState, ForbiddenState, LogoLoader } from '../states';
import { Select } from '../ui/controls';

const FLAG_KEYS: Readonly<Record<AdminCourseFlag, TranslationKey>> = {
  noStudents: 'adminCourses.flag.noStudents',
  inactive: 'adminCourses.flag.inactive',
  openPastClose: 'adminCourses.flag.openPastClose',
  unassignedStudents: 'adminCourses.flag.unassignedStudents',
};

const MODE_KEYS: Readonly<Record<string, TranslationKey>> = {
  closed: 'adminCourses.enroll.closed',
  open: 'adminCourses.enroll.open',
  code_required: 'adminCourses.enroll.code',
};

/** Read-only oversight list of every course. No grades, no submission content, no enrollment codes. */
export const AdminCoursesView: React.FC = () => {
  const { role, academicTerms, navigate } = useLMS();
  const t = useT();
  const [rows, setRows] = useState<AdminCourseRowDTO[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AdminCourseFilter>('active');
  const [termFilter, setTermFilter] = useState<string>('all');
  const [sort, setSort] = useState<AdminCourseSort>('code');

  const termsById = useMemo(
    () => new Map(academicTerms.map((term) => [term.id, term])),
    [academicTerms]
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = unwrapResult(await api.admin.listCourses());
      setRows(data.courses);
    } catch (err) {
      setError(toApiError(err));
    }
  }, []);

  useEffect(() => {
    if (role === 'admin') void load();
  }, [role, load]);

  const visible = useMemo(
    () => (rows ? filterAndSortCourses(rows, { query, filter, sort, termId: termFilter }) : []),
    [rows, query, filter, sort, termFilter]
  );

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const lastActivityText = (iso: string | null) => {
    const days = daysSince(iso);
    if (days === null) return t('adminCourses.activity.never');
    if (days === 0) return t('adminCourses.activity.today');
    return t('adminCourses.activity.daysAgo', { days });
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)] tracking-tight flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-[var(--brand-text)]" aria-hidden="true" />
            {t('nav.item.adminCourses')}
          </h1>
          <p className="text-xs text-[var(--text-ink-2)] mt-1 max-w-[60ch]">{t('adminCourses.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          {t('adminCourses.refresh')}
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[200px] max-w-sm">
          <span className="sr-only">{t('adminCourses.searchLabel')}</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('adminCourses.searchPlaceholder')}
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
          />
        </label>
        <Select
          aria-label={t('adminCourses.filterLabel')}
          value={filter}
          onChange={(e) => setFilter(e.target.value as AdminCourseFilter)}
          className="h-9 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)]"
        >
          <option value="active">{t('adminCourses.filter.active')}</option>
          <option value="all">{t('adminCourses.filter.all')}</option>
          <option value="attention">{t('adminCourses.filter.attention')}</option>
          <option value="openEnrollment">{t('adminCourses.filter.openEnrollment')}</option>
          <option value="archived">{t('adminCourses.filter.archived')}</option>
        </Select>
        {academicTerms.length > 0 && (
          <Select
            aria-label={t('adminCourses.filterTermLabel')}
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
            className="h-9 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)]"
          >
            <option value="all">{t('adminCourses.filterTermAll')}</option>
            {academicTerms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}
                {term.isCurrent ? ` (${t('academicCalendar.term.currentBadge')})` : ''}
              </option>
            ))}
            <option value="unlinked">{t('adminCourses.filterTermUnlinked')}</option>
          </Select>
        )}
        <Select
          aria-label={t('adminCourses.sortLabel')}
          value={sort}
          onChange={(e) => setSort(e.target.value as AdminCourseSort)}
          className="h-9 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)]"
        >
          <option value="code">{t('adminCourses.sort.code')}</option>
          <option value="students">{t('adminCourses.sort.students')}</option>
          <option value="toGrade">{t('adminCourses.sort.toGrade')}</option>
          <option value="activity">{t('adminCourses.sort.activity')}</option>
        </Select>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : rows === null ? (
        <LogoLoader embedded label={t('states.loading.adminCourses')} />
      ) : visible.length === 0 ? (
        <EmptyState
          title={t('adminCourses.empty.title')}
          description={rows.length === 0 ? t('adminCourses.empty.none') : t('adminCourses.empty.noMatch')}
          icon={BookOpen}
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] border-b border-[var(--border-subtle)]">
                <th className="px-4 py-3 font-semibold">{t('adminCourses.col.course')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.lecturer')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.classes')}</th>
                <th className="px-3 py-3 font-semibold text-right">{t('adminCourses.col.students')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.enrollment')}</th>
                <th className="px-3 py-3 font-semibold text-right">{t('adminCourses.col.toGrade')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.activity')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => {
                const flags = courseFlags(c);
                return (
                  <tr key={c.id} className="border-b last:border-b-0 border-[var(--border-subtle)] align-top">
                    <td className="px-4 py-3 min-w-[200px]">
                      <div className="font-mono-tabular text-[11px] font-bold text-[var(--brand-text)]">{c.code}</div>
                      <div className="font-semibold text-[var(--text-ink)]">{c.title}</div>
                      <div className="text-xs text-[var(--text-ink-3)]">
                        {formatCourseTerm(c, termsById)}
                        {c.curriculumSemester
                          ? ` · ${t('coursesDir.curriculumSemesterOption', { n: c.curriculumSemester })}`
                          : ''}
                        {c.archivedAt ? ` · ${t('adminCourses.archivedBadge')}` : ''}
                      </div>
                      {flags.length > 0 && (
                        <ul className="mt-1.5 flex flex-wrap gap-1.5">
                          {flags.map((f) => (
                            <li
                              key={f}
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]"
                            >
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              {t(FLAG_KEYS[f])}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-3 py-3 min-w-[160px]">
                      <button
                        type="button"
                        onClick={() => navigate({ view: 'admin_user', userId: c.lecturer.id })}
                        title={t('adminCourses.viewLecturer')}
                        className="inline-flex items-center gap-1.5 text-left font-medium text-[var(--text-ink)] hover:text-[var(--brand-text)] hover:underline"
                      >
                        <UserRound className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                        <span>{c.lecturer.name}</span>
                      </button>
                      <div className="text-xs text-[var(--text-ink-3)] break-all">{c.lecturer.email}</div>
                    </td>
                    <td className="px-3 py-3 text-[var(--text-ink-2)]">
                      {c.sections.length === 0
                        ? '-'
                        : c.sections.map((s) => `${s.name} ${s.studentCount}`).join(' · ')}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-tabular">{c.studentCount}</td>
                    <td className="px-3 py-3 text-[var(--text-ink-2)]">
                      <div>{t(MODE_KEYS[c.enrollment.mode] ?? 'adminCourses.enroll.closed')}</div>
                      {c.enrollment.closesAt && (
                        <div className="text-xs text-[var(--text-ink-3)]">
                          {t('adminCourses.enroll.closes', { date: c.enrollment.closesAt.slice(0, 10) })}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-tabular">{c.toGradeCount}</td>
                    <td className="px-3 py-3 text-[var(--text-ink-2)] whitespace-nowrap">{lastActivityText(c.lastActivityAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
