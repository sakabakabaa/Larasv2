import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TranslationKey } from '../../i18n';
import { api, generateRequestId, toApiError, unwrapResult, type AdminCourseRowDTO } from '../../data/api';
import type { AdminCourseProposalsResponseDTO } from '../../shared/adminAi';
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
import { AdminHorizontalBarChart, AdminSegmentedBar } from './AdminCharts';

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

const CURRICULUM_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/** Admin oversight & management list of every course (term assignment, archive/restore). */
export const AdminCoursesView: React.FC = () => {
  const { role, academicTerms, navigate, pushToast } = useLMS();
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<AdminCourseRowDTO[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AdminCourseFilter>('active');
  const [termFilter, setTermFilter] = useState<string>('all');
  const [sort, setSort] = useState<AdminCourseSort>('code');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busyCourseIds, setBusyCourseIds] = useState<Set<string>>(() => new Set());
  const [bulkTermValue, setBulkTermValue] = useState<string>('');
  const [bulkCurrSemValue, setBulkCurrSemValue] = useState<string>('keep');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [aiProposals, setAiProposals] = useState<AdminCourseProposalsResponseDTO | null>(null);
  const [aiProposalIds, setAiProposalIds] = useState<Set<string>>(() => new Set());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiApplying, setAiApplying] = useState(false);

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

  const unlinkedCount = useMemo(
    () => (rows ? rows.filter((c) => !c.archivedAt && c.termId === null).length : 0),
    [rows]
  );

  const visibleIds = useMemo(() => visible.map((c) => c.id), [visible]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const someVisibleSelected =
    !allVisibleSelected && visibleIds.some((id) => selectedIds.has(id));

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleIds) next.delete(id);
      } else {
        for (const id of visibleIds) next.add(id);
      }
      return next;
    });
  };

  const toggleSelectRow = (courseId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(courseId)) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
  };

  const setRowBusy = (courseId: string, busy: boolean) => {
    setBusyCourseIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(courseId);
      else next.delete(courseId);
      return next;
    });
  };

  const handleInlineTermChange = async (course: AdminCourseRowDTO, rawValue: string) => {
    const nextTermId = rawValue === '' ? null : rawValue;
    if (nextTermId === course.termId) return;
    setRowBusy(course.id, true);
    try {
      const { course: updated } = unwrapResult(
        await api.courses.setCourseTerm(course.id, nextTermId, generateRequestId())
      );
      setRows((prev) =>
        prev
          ? prev.map((row) =>
              row.id === course.id
                ? {
                    ...row,
                    termId: updated.termId ?? null,
                    semester: updated.semester,
                  }
                : row
            )
          : prev
      );
      pushToast(t('adminCourses.toast.termUpdated', { code: course.code }), 'success');
    } catch {
      pushToast(t('adminCourses.toast.actionFailed'), 'error');
    } finally {
      setRowBusy(course.id, false);
    }
  };

  const handleInlineCurrSemChange = async (course: AdminCourseRowDTO, rawValue: string) => {
    const nextCurrSem = rawValue === '' ? null : Number(rawValue);
    if (nextCurrSem === course.curriculumSemester) return;
    setRowBusy(course.id, true);
    try {
      const { course: updated } = unwrapResult(
        await api.courses.setCourseCurriculumSemester(course.id, nextCurrSem, generateRequestId())
      );
      setRows((prev) =>
        prev
          ? prev.map((row) =>
              row.id === course.id
                ? {
                    ...row,
                    curriculumSemester: updated.curriculumSemester ?? null,
                  }
                : row
            )
          : prev
      );
      pushToast(t('adminCourses.toast.termUpdated', { code: course.code }), 'success');
    } catch {
      pushToast(t('adminCourses.toast.actionFailed'), 'error');
    } finally {
      setRowBusy(course.id, false);
    }
  };

  const handleToggleArchive = async (course: AdminCourseRowDTO) => {
    const nextArchived = !course.archivedAt;
    setRowBusy(course.id, true);
    try {
      const { course: updated } = unwrapResult(
        await api.courses.setCourseArchived(course.id, nextArchived, generateRequestId())
      );
      setRows((prev) =>
        prev
          ? prev.map((row) =>
              row.id === course.id ? { ...row, archivedAt: updated.archivedAt ?? null } : row
            )
          : prev
      );
      pushToast(
        nextArchived
          ? t('adminCourses.toast.archived', { code: course.code })
          : t('adminCourses.toast.restored', { code: course.code }),
        'success'
      );
    } catch {
      pushToast(t('adminCourses.toast.actionFailed'), 'error');
    } finally {
      setRowBusy(course.id, false);
    }
  };

  const handleBulkAssign = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkTermValue === '') return;
    const targetTermId = bulkTermValue === '__unlinked__' ? null : bulkTermValue;
    const curriculumSemester =
      bulkCurrSemValue === 'keep'
        ? undefined
        : bulkCurrSemValue === 'clear'
          ? null
          : Number(bulkCurrSemValue);

    setBulkBusy(true);
    try {
      const result = unwrapResult(
        await api.admin.assignCoursesTerm(
          {
            courseIds: ids,
            termId: targetTermId,
            ...(curriculumSemester !== undefined ? { curriculumSemester } : {}),
          },
          generateRequestId()
        )
      );
      setRows(result.courses);
      setSelectedIds(new Set());
      setBulkTermValue('');
      setBulkCurrSemValue('keep');
      pushToast(t('adminCourses.toast.bulkAssigned', { count: result.updatedCount }), 'success');
    } catch {
      pushToast(t('adminCourses.toast.actionFailed'), 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleGenerateAiProposals = async () => {
    setAiLoading(true);
    try {
      const result = unwrapResult(
        await api.admin.generateCourseProposals(locale === 'en' ? 'en' : 'id')
      );
      setAiProposals(result);
      setAiProposalIds(new Set(result.proposals.map((p) => p.id)));
    } catch {
      pushToast(t('adminAi.courses.failedToast'), 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyAiProposals = async () => {
    if (!aiProposals) return;
    const chosen = aiProposals.proposals.filter((p) => aiProposalIds.has(p.id));
    if (chosen.length === 0) return;
    setAiApplying(true);
    let applied = 0;
    try {
      const linkByGroup = new Map<string, { termId: string; cs: number | null; ids: string[] }>();
      for (const p of chosen) {
        if (p.kind === 'link_term' && p.proposedTermId) {
          const key = `${p.proposedTermId}::${p.proposedCurriculumSemester ?? 'keep'}`;
          const existing = linkByGroup.get(key);
          if (existing) existing.ids.push(p.courseId);
          else {
            linkByGroup.set(key, {
              termId: p.proposedTermId,
              cs: p.proposedCurriculumSemester,
              ids: [p.courseId],
            });
          }
        }
      }
      for (const group of linkByGroup.values()) {
        const res = unwrapResult(
          await api.admin.assignCoursesTerm(
            {
              courseIds: group.ids,
              termId: group.termId,
              ...(group.cs !== null ? { curriculumSemester: group.cs } : {}),
            },
            generateRequestId()
          )
        );
        applied += res.updatedCount;
      }
      for (const p of chosen) {
        if (p.kind === 'archive') {
          unwrapResult(await api.courses.setCourseArchived(p.courseId, true, generateRequestId()));
          applied += 1;
        }
      }
      await load();
      setAiProposals(null);
      setAiProposalIds(new Set());
      pushToast(t('adminAi.courses.appliedToast', { count: applied }), 'success');
    } catch {
      pushToast(t('adminCourses.toast.actionFailed'), 'error');
    } finally {
      setAiApplying(false);
    }
  };

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  // First load: one loader for the whole page, so the summary cannot push the filters down later.
  if (rows === null && !error) return <LogoLoader label={t('states.loading.adminCourses')} />;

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
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={aiLoading || rows === null}
            onClick={() => void handleGenerateAiProposals()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-50"
          >
            {aiLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {aiLoading ? t('adminAi.courses.suggesting') : t('adminAi.courses.suggestBtn')}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminCourses.refresh')}
          </button>
        </div>
      </header>

      {/* Visual Course Health & Enrollment Summary Strip */}
      {rows && rows.length > 0 && (() => {
        const activeRows = rows.filter((c) => !c.archivedAt);
        const archivedCount = rows.length - activeRows.length;
        const linkedActive = activeRows.filter((c) => c.termId !== null).length;
        const unlinkedActive = activeRows.length - linkedActive;
        const attentionCount = activeRows.filter((c) => courseFlags(c).length > 0).length;
        const totalStudents = activeRows.reduce((s, c) => s + c.studentCount, 0);
        const totalToGrade = activeRows.reduce((s, c) => s + c.toGradeCount, 0);
        const topEnrolled = [...activeRows]
          .sort((a, b) => b.studentCount - a.studentCount)
          .slice(0, 4);
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-7 bento-card p-4 sm:p-5 flex flex-col justify-between gap-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)] px-3 py-2.5">
                  <p className="text-[10.5px] font-medium text-[var(--text-ink-3)] uppercase tracking-wider">{t('adminCourses.filter.active')}</p>
                  <p className="mt-1 text-xl font-mono font-bold text-[var(--text-ink)] tabular-nums">{activeRows.length}</p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)] px-3 py-2.5">
                  <p className="text-[10.5px] font-medium text-[var(--text-ink-3)] uppercase tracking-wider">{t('adminCourses.col.students')}</p>
                  <p className="mt-1 text-xl font-mono font-bold text-[var(--text-ink)] tabular-nums">{totalStudents}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setFilter(filter === 'attention' ? 'active' : 'attention')}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    filter === 'attention'
                      ? 'border-[var(--semantic-warning)] bg-[var(--semantic-warning-tint)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 hover:border-[var(--semantic-warning)]/50'
                  }`}
                >
                  <p className="text-[10.5px] font-medium text-[var(--text-ink-3)] uppercase tracking-wider">{t('adminCourses.col.toGrade')}</p>
                  <p className="mt-1 text-xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                    {totalToGrade}
                    {attentionCount > 0 && (
                      <span className="ml-1.5 text-[11px] font-semibold text-[var(--semantic-warning)]">· {attentionCount}!</span>
                    )}
                  </p>
                </button>
              </div>
              <AdminSegmentedBar
                height={9}
                onSelect={(id) => {
                  if (id === 'archived') setFilter('archived');
                  else if (id === 'unlinked') {
                    setFilter('active');
                    setTermFilter('unlinked');
                  } else {
                    setFilter('active');
                    setTermFilter('all');
                  }
                }}
                segments={[
                  { id: 'linked', label: t('adminCourses.filter.active'), value: linkedActive, color: 'var(--semantic-success)' },
                  { id: 'unlinked', label: t('adminCourses.filterTermUnlinked'), value: unlinkedActive, color: 'var(--semantic-warning)' },
                  { id: 'archived', label: t('adminCourses.filter.archived'), value: archivedCount, color: 'var(--text-ink-3)' },
                ]}
              />
            </section>

            <section className="lg:col-span-5 bento-card p-4 sm:p-5 space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                {t('adminCourses.sort.students')}
              </h2>
              <AdminHorizontalBarChart
                maxItems={4}
                activeId={query || null}
                onSelect={(code) => setQuery(query === code ? '' : code)}
                items={topEnrolled.map((c) => ({
                  id: c.code,
                  label: c.code,
                  sublabel: c.title,
                  value: c.studentCount,
                  color: 'var(--brand-action)',
                  monoLabel: true,
                }))}
              />
            </section>
          </div>
        );
      })()}

      {aiProposals && (
        <section className="rounded-2xl border border-[var(--brand-action)]/30 bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('adminAi.courses.panelTitle')}
                </h2>
                <span className="text-[10px] font-mono text-[var(--text-ink-3)]">
                  {aiProposals.source === 'ai' && aiProposals.modelUsed
                    ? t('adminAi.digest.sourceAi', { model: aiProposals.modelUsed })
                    : t('adminAi.digest.sourceRules')}
                </span>
              </div>
              <p className="text-xs text-[var(--text-ink-2)] mt-0.5">{aiProposals.summary}</p>
            </div>
            <div className="flex items-center gap-2">
              {aiProposals.proposals.length > 0 && (
                <button
                  type="button"
                  disabled={aiApplying || aiProposalIds.size === 0}
                  onClick={() => void handleApplyAiProposals()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--brand-action)] text-white text-xs font-semibold disabled:opacity-50 hover:opacity-95"
                >
                  {aiApplying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {aiApplying
                    ? t('adminAi.courses.applying')
                    : t('adminAi.courses.applySelected', { count: aiProposalIds.size })}
                </button>
              )}
              <button
                type="button"
                disabled={aiApplying}
                onClick={() => setAiProposals(null)}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                {t('adminAi.courses.dismiss')}
              </button>
            </div>
          </div>

          {aiProposals.proposals.length === 0 ? (
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('adminAi.courses.emptyProposals')}
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] overflow-hidden">
              {aiProposals.proposals.map((p) => {
                const checked = aiProposalIds.has(p.id);
                return (
                  <label
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs bg-[var(--bg-canvas)]/40 hover:bg-[var(--bg-surface-2)]/60 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAiProposalIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(p.id)) next.delete(p.id);
                            else next.add(p.id);
                            return next;
                          })
                        }
                        className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--brand-action)]"
                      />
                      <span className="min-w-0">
                        <span className="font-mono-tabular font-bold text-[var(--brand-text)] mr-1.5">
                          {p.courseCode}
                        </span>
                        <span className="font-semibold text-[var(--text-ink)]">{p.courseTitle}</span>
                        <span className="block text-[11px] text-[var(--text-ink-3)] mt-0.5">
                          {p.reason}
                        </span>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          p.kind === 'archive'
                            ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        }`}
                      >
                        {p.kind === 'archive'
                          ? t('adminAi.courses.kindArchive')
                          : t('adminAi.courses.kindLink')}
                      </span>
                      {p.kind === 'link_term' && p.proposedTermLabel && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-ink-2)]">
                          <span className="text-[var(--text-ink-3)]">{p.currentTermLabel}</span>
                          <ArrowRight className="w-3 h-3 text-[var(--text-ink-3)]" aria-hidden="true" />
                          <span className="font-semibold text-[var(--text-ink)]">
                            {p.proposedTermLabel}
                            {p.proposedCurriculumSemester ? ` · Sem ${p.proposedCurriculumSemester}` : ''}
                          </span>
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </section>
      )}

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
        {academicTerms.length > 0 && unlinkedCount > 0 && (
          <button
            type="button"
            onClick={() => setTermFilter((prev) => (prev === 'unlinked' ? 'all' : 'unlinked'))}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold transition-colors ${
              termFilter === 'unlinked'
                ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:opacity-90'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminCourses.unlinkedPill', { count: unlinkedCount })}
          </button>
        )}
      </div>

      {selectedIds.size > 0 && (
        <div
          role="region"
          aria-label={t('adminCourses.bulk.selected', { count: selectedIds.size })}
          className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 rounded-2xl border border-[var(--brand-action)]/30 bg-[var(--brand-tint)]/60"
        >
          <span className="text-xs font-semibold text-[var(--brand-text)] mr-1">
            {t('adminCourses.bulk.selected', { count: selectedIds.size })}
          </span>
          <Select
            aria-label={t('adminCourses.col.term')}
            value={bulkTermValue}
            onChange={(e) => setBulkTermValue(e.target.value)}
            disabled={bulkBusy}
            className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)]"
          >
            <option value="">{t('adminCourses.bulk.termPlaceholder')}</option>
            {academicTerms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}
                {term.isCurrent ? ` (${t('academicCalendar.term.currentBadge')})` : ''}
              </option>
            ))}
            <option value="__unlinked__">{t('adminCourses.filterTermUnlinked')}</option>
          </Select>
          <Select
            aria-label={t('coursesDir.curriculumSemester')}
            value={bulkCurrSemValue}
            onChange={(e) => setBulkCurrSemValue(e.target.value)}
            disabled={bulkBusy}
            className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)]"
          >
            <option value="keep">{t('adminCourses.bulk.keepCurrSem')}</option>
            {CURRICULUM_SEMESTERS.map((n) => (
              <option key={n} value={String(n)}>
                {t('coursesDir.curriculumSemesterOption', { n })}
              </option>
            ))}
            <option value="clear">{t('adminCourses.bulk.clearCurrSem')}</option>
          </Select>
          <button
            type="button"
            onClick={() => void handleBulkAssign()}
            disabled={bulkBusy || bulkTermValue === ''}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--brand-action)] text-white text-xs font-semibold disabled:opacity-50 hover:opacity-95"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminCourses.bulk.apply')}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            disabled={bulkBusy}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] ml-auto"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminCourses.bulk.clear')}
          </button>
        </div>
      )}

      {error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : rows === null ? null : visible.length === 0 ? (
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
                <th className="pl-3.5 pr-1 py-3 w-8">
                  <input
                    type="checkbox"
                    aria-label={t('adminCourses.selectAll')}
                    checked={allVisibleSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someVisibleSelected;
                    }}
                    onChange={toggleSelectAllVisible}
                    className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--brand-action)] cursor-pointer"
                  />
                </th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.course')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.term')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.lecturer')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.classes')}</th>
                <th className="px-3 py-3 font-semibold text-right">{t('adminCourses.col.students')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.enrollment')}</th>
                <th className="px-3 py-3 font-semibold text-right">{t('adminCourses.col.toGrade')}</th>
                <th className="px-3 py-3 font-semibold">{t('adminCourses.col.activity')}</th>
                <th className="px-3 py-3 font-semibold text-right">{t('adminCourses.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => {
                const flags = courseFlags(c);
                const isSelected = selectedIds.has(c.id);
                const isBusy = busyCourseIds.has(c.id) || bulkBusy;
                return (
                  <tr
                    key={c.id}
                    className={`border-b last:border-b-0 border-[var(--border-subtle)] align-top transition-colors ${
                      isSelected ? 'bg-[var(--brand-tint)]/35' : ''
                    }`}
                  >
                    <td className="pl-3.5 pr-1 py-3.5">
                      <input
                        type="checkbox"
                        aria-label={t('adminCourses.selectRow', { code: c.code })}
                        checked={isSelected}
                        onChange={() => toggleSelectRow(c.id)}
                        className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--brand-action)] cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-3 min-w-[190px]">
                      <div className="font-mono-tabular text-[11px] font-bold text-[var(--brand-text)]">
                        {c.code}
                        {c.archivedAt && (
                          <span className="ml-1.5 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold bg-[var(--bg-subtle)] text-[var(--text-ink-3)]">
                            {t('adminCourses.archivedBadge')}
                          </span>
                        )}
                      </div>
                      <div className="font-semibold text-[var(--text-ink)]">{c.title}</div>
                      {academicTerms.length === 0 && (
                        <div className="text-xs text-[var(--text-ink-3)]">
                          {formatCourseTerm(c, termsById)}
                        </div>
                      )}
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
                    <td className="px-3 py-3 min-w-[175px]">
                      {academicTerms.length > 0 ? (
                        <div className="space-y-1">
                          <Select
                            aria-label={t('adminCourses.inlineTermAria', { code: c.code })}
                            value={c.termId ?? ''}
                            onChange={(e) => void handleInlineTermChange(c, e.target.value)}
                            disabled={isBusy}
                            className={`w-full h-8 px-2 rounded-lg border text-xs font-medium bg-[var(--bg-surface)] disabled:opacity-50 ${
                              c.termId === null
                                ? 'border-[var(--semantic-warning)]/50 text-[var(--semantic-warning)]'
                                : 'border-[var(--border-subtle)] text-[var(--text-ink)]'
                            }`}
                          >
                            <option value="">{t('adminCourses.filterTermUnlinked')}</option>
                            {academicTerms.map((term) => (
                              <option key={term.id} value={term.id}>
                                {term.name}
                                {term.isCurrent ? ` (${t('academicCalendar.term.currentBadge')})` : ''}
                              </option>
                            ))}
                          </Select>
                          <Select
                            aria-label={t('adminCourses.inlineCurrSemAria', { code: c.code })}
                            value={c.curriculumSemester ? String(c.curriculumSemester) : ''}
                            onChange={(e) => void handleInlineCurrSemChange(c, e.target.value)}
                            disabled={isBusy}
                            className="w-full h-7 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-ink-2)] disabled:opacity-50"
                          >
                            <option value="">{t('adminCourses.currSemUnset')}</option>
                            {CURRICULUM_SEMESTERS.map((n) => (
                              <option key={n} value={String(n)}>
                                {t('adminCourses.currSemShort', { n })}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ) : (
                        <div className="text-xs text-[var(--text-ink-2)]">
                          {formatCourseTerm(c, termsById)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 min-w-[150px]">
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
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleToggleArchive(c)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--text-ink-3)] disabled:opacity-50"
                      >
                        {c.archivedAt ? (
                          <>
                            <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                            {t('adminCourses.action.restore')}
                          </>
                        ) : (
                          <>
                            <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                            {t('adminCourses.action.archive')}
                          </>
                        )}
                      </button>
                    </td>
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
