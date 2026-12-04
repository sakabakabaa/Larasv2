import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, KeyRound, LockOpen, Users } from 'lucide-react';
import { generateRequestId, getApi } from '../../data/api';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';
import { resolveCurrentTerm } from '../../shared/academicSchedule';
import { todayIsoLocal } from '../../shared/courseOverview';
import type { CourseCatalogItem } from '../../types/lms';
import { Select } from '../ui/controls';
import { LoadingSkeleton } from '../states';

export const CourseCatalogPanel: React.FC = () => {
  const { academicTerms, refreshWorkspace, pushToast } = useLMS();
  const { t } = useI18n();
  const today = useMemo(() => todayIsoLocal(), []);
  const currentTerm = useMemo(
    () => resolveCurrentTerm(academicTerms, today),
    [academicTerms, today]
  );
  const [selectedTermId, setSelectedTermId] = useState<string>(() => currentTerm?.id ?? 'all');
  const [termInitialized, setTermInitialized] = useState(false);
  const [courses, setCourses] = useState<CourseCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSection, setSelectedSection] = useState<Record<string, string>>({});
  const [enrollCodes, setEnrollCodes] = useState<Record<string, string>>({});
  const [enrollingId, setEnrollingId] = useState<string | null>(null);

  useEffect(() => {
    if (!termInitialized && currentTerm) {
      setSelectedTermId(currentTerm.id);
      setTermInitialized(true);
    }
  }, [termInitialized, currentTerm]);

  const loadCatalog = useCallback(
    async (termIdFilter: string) => {
      setLoading(true);
      try {
        const res = await getApi().courses.listCatalog(
          termIdFilter && termIdFilter !== 'all' ? termIdFilter : null
        );
        if (res.ok) {
          setCourses(res.data.courses);
        } else {
          pushToast(res.error.message, 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void loadCatalog(selectedTermId);
  }, [selectedTermId, loadCatalog]);

  const handleEnroll = async (course: CourseCatalogItem) => {
    setEnrollingId(course.id);
    try {
      const sectionId =
        course.studentsChooseClass && selectedSection[course.id]
          ? selectedSection[course.id]
          : null;
      const enrollCode = (enrollCodes[course.id] ?? '').trim() || null;
      const res = await getApi().courses.selfEnroll(
        course.id,
        { sectionId, enrollCode },
        generateRequestId()
      );
      if (!res.ok) {
        pushToast(res.error.message, 'error');
        return;
      }
      if (res.data.status === 'already_enrolled') {
        pushToast(t('selfEnroll.alreadyEnrolledToast'), 'success');
      } else if (res.data.sectionName) {
        pushToast(
          t('selfEnroll.enrolledWithClassToast', {
            code: course.code,
            section: res.data.sectionName,
          }),
          'success'
        );
      } else if (course.sections.length > 0) {
        pushToast(
          t('selfEnroll.enrolledUnassignedToast', { code: course.code }),
          'success'
        );
      } else {
        pushToast(t('selfEnroll.enrolledToast'), 'success');
      }
      await Promise.all([refreshWorkspace(), loadCatalog(selectedTermId)]);
    } finally {
      setEnrollingId(null);
    }
  };

  return (
    <section className="bento-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-ink)] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
            <span>{t('selfEnroll.catalogTitle')}</span>
          </h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            {t('selfEnroll.catalogSubtitle')}
          </p>
        </div>
        {academicTerms.length > 0 && (
          <Select
            aria-label={t('adminCourses.filterTermLabel')}
            value={selectedTermId}
            onChange={(e) => setSelectedTermId(e.target.value)}
            className="h-9 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink)]"
          >
            <option value="all">{t('selfEnroll.termFilterAll')}</option>
            {academicTerms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}
                {term.isCurrent ? ` (${t('academicCalendar.term.currentBadge')})` : ''}
              </option>
            ))}
          </Select>
        )}
      </div>

      {loading ? (
        <LoadingSkeleton variant="card-grid" count={4} label={t('selfEnroll.loading')} />
      ) : courses.length === 0 ? (
        <p className="text-xs text-[var(--text-ink-3)] py-4">{t('selfEnroll.empty')}</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {courses.map((course) => {
            const canChooseClass = course.studentsChooseClass && course.sections.length > 0;
            const sectionVal = selectedSection[course.id] ?? '';
            const needsCode = course.selfEnrollMode === 'code_required';
            const busy = enrollingId === course.id;
            return (
              <div
                key={course.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-mono-tabular font-semibold text-[var(--brand-text)]">
                        {course.code}
                      </span>
                      {course.curriculumSemester ? (
                        <span className="inline-flex px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                          {t('selfEnroll.semesterBadge', { n: course.curriculumSemester })}
                        </span>
                      ) : null}
                    </div>
                    {course.alreadyEnrolled ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        <span>{t('selfEnroll.enrolledBadge')}</span>
                      </span>
                    ) : needsCode ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                        <KeyRound className="w-3 h-3" aria-hidden="true" />
                        <span>{t('selfEnroll.codeRequiredBadge')}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                        <LockOpen className="w-3 h-3" aria-hidden="true" />
                        <span>{t('selfEnroll.openBadge')}</span>
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                    {course.title}
                  </h3>
                  <p className="text-xs text-[var(--text-ink-3)]">
                    {course.instructor}
                    {course.scheduleLabel ? ` · ${course.scheduleLabel}` : ''}
                  </p>
                </div>

                {course.alreadyEnrolled ? (
                  !course.enrolledSectionId && course.sections.length > 0 ? (
                    <p className="text-xs text-[var(--text-ink-3)] pt-1">
                      {t('selfEnroll.joinedAwaitingClassBanner')}
                    </p>
                  ) : null
                ) : (
                  <div className="space-y-2 pt-1">
                    {canChooseClass ? (
                      <div className="flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                        <Select
                          aria-label={t('selfEnroll.chooseSection')}
                          value={sectionVal}
                          onChange={(e) =>
                            setSelectedSection((prev) => ({
                              ...prev,
                              [course.id]: e.target.value,
                            }))
                          }
                          className="w-full"
                        >
                          <option value="">{t('selfEnroll.assignLaterOption')}</option>
                          {course.sections.map((sec) => (
                            <option key={sec.id} value={sec.id} disabled={sec.isFull}>
                              {sec.name}
                              {sec.capacity !== null
                                ? ` (${sec.enrolledCount}/${sec.capacity})`
                                : ''}
                              {sec.isFull ? ` - ${t('selfEnroll.sectionFull')}` : ''}
                            </option>
                          ))}
                        </Select>
                      </div>
                    ) : course.sections.length > 0 ? (
                      <p className="text-xs text-[var(--text-ink-3)]">
                        {t('selfEnroll.lecturerAssignsClassNote')}
                      </p>
                    ) : null}

                    {needsCode && (
                      <input
                        type="text"
                        value={enrollCodes[course.id] ?? ''}
                        onChange={(e) =>
                          setEnrollCodes((prev) => ({
                            ...prev,
                            [course.id]: e.target.value,
                          }))
                        }
                        placeholder={t('selfEnroll.codePlaceholder')}
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono-tabular text-[var(--text-ink)]"
                      />
                    )}

                    <button
                      type="button"
                      disabled={busy || (needsCode && !(enrollCodes[course.id] ?? '').trim())}
                      onClick={() => void handleEnroll(course)}
                      className="w-full min-h-[44px] sm:min-h-0 inline-flex items-center justify-center px-3 py-2 rounded-xl text-xs font-semibold btn-brand disabled:opacity-50"
                    >
                      {busy ? t('selfEnroll.enrolling') : t('selfEnroll.enrollButton')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
