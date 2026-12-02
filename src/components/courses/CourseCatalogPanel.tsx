import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, KeyRound, LockOpen, Users } from 'lucide-react';
import { generateRequestId, getApi } from '../../data/api';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';
import type { CourseCatalogItem } from '../../types/lms';
import { Select } from '../ui/controls';
import { LoadingSkeleton } from '../states';

export const CourseCatalogPanel: React.FC = () => {
  const { refreshWorkspace, pushToast } = useLMS();
  const { t } = useI18n();
  const [courses, setCourses] = useState<CourseCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSection, setSelectedSection] = useState<Record<string, string>>({});
  const [enrollCodes, setEnrollCodes] = useState<Record<string, string>>({});
  const [enrollingId, setEnrollingId] = useState<string | null>(null);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const res = await getApi().courses.listCatalog();
      if (res.ok) {
        setCourses(res.data.courses);
      } else {
        pushToast(res.error.message, 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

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
      await Promise.all([refreshWorkspace(), loadCatalog()]);
    } finally {
      setEnrollingId(null);
    }
  };

  return (
    <section className="bento-card p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-ink)] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
            <span>{t('selfEnroll.catalogTitle')}</span>
          </h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            {t('selfEnroll.catalogSubtitle')}
          </p>
        </div>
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
                    <span className="text-[11px] font-mono-tabular font-semibold text-[var(--brand-text)]">
                      {course.code}
                    </span>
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
