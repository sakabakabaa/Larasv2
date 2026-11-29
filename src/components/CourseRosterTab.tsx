import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Eye, EyeOff, Plus, RefreshCw, Search, Users, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { AttendanceStatus, AuthUser, Course, StudentLearningProfile } from '../types/lms';
import { ApiError, api, getApi, toApiError, unwrapResult } from '../data/api';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from './states';
import { useT, type TKey } from '../i18n';
import { AnimatedAccordion, AnimatedModal, SlidingTabIndicator } from './motion';

const ATTENDANCE_LABEL_KEY: Record<AttendanceStatus, TKey> = {
  present: 'courseRoster.attendance.present',
  late: 'courseRoster.attendance.late',
  absent: 'courseRoster.attendance.absent',
  excused: 'courseRoster.attendance.excused',
};

export const CourseRosterTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    navigate,
    students: workspaceStudents,
    attendance,
    updateAttendanceStatus,
    createAttendanceSession,
    getCourseStudentAverage,
    pushToast,
  } = useLMS();
  const t = useT();

  const [subTab, setSubTab] = useState<'roster' | 'attendance'>('roster');
  const [enrolledStudents, setEnrolledStudents] = useState<AuthUser[]>([]);
  const [rosterLoading, setRosterLoading] = useState(true);
  const [rosterError, setRosterError] = useState<ApiError | null>(null);
  const [rosterSearch, setRosterSearch] = useState('');
  const [profileStudent, setProfileStudent] = useState<AuthUser | null>(null);
  const [sharedByStudentId, setSharedByStudentId] = useState<Record<string, boolean>>({});
  const [learningProfileLoading, setLearningProfileLoading] = useState(false);
  const [learningProfileShared, setLearningProfileShared] = useState(false);
  const [learningProfileData, setLearningProfileData] = useState<StudentLearningProfile | null>(null);

  // Attendance creation
  const [newAttTitle, setNewAttTitle] = useState('');
  const [newAttDate, setNewAttDate] = useState(() => api.schedule.getTodayIso());
  const [addingAtt, setAddingAtt] = useState(false);

  const courseAttendance = attendance.filter((a) => a.courseId === course.id);
  const [selectedAttId, setSelectedAttId] = useState<string>(courseAttendance[0]?.id ?? '');
  const activeAtt = courseAttendance.find((a) => a.id === selectedAttId) ?? courseAttendance[0];

  const loadStudents = useCallback(async () => {
    if (role !== 'dosen') return;
    setRosterLoading(true);
    setRosterError(null);
    try {
      const [studentsRes, sharingRes] = await Promise.all([
        api.courses.listStudents(course.id),
        getApi().learningProfiles.listCourseSharingStatuses(course.id),
      ]);
      const data = unwrapResult(studentsRes);
      setEnrolledStudents(data.students);
      if (sharingRes.ok) {
        setSharedByStudentId(sharingRes.data.sharedByStudentId);
      }
    } catch (err) {
      const apiErr = toApiError(err);
      setRosterError(apiErr);
      pushToast(apiErr.message || t('courseRoster.loadFailed'), 'error');
    } finally {
      setRosterLoading(false);
    }
  }, [course.id, pushToast, role, t]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    if (!profileStudent) {
      setLearningProfileData(null);
      setLearningProfileShared(false);
      return;
    }
    let cancelled = false;
    setLearningProfileLoading(true);
    getApi()
      .learningProfiles.getStudentProfileForCourse(course.id, profileStudent.id)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setLearningProfileShared(res.data.shared);
          setLearningProfileData(res.data.profile);
        } else {
          setLearningProfileShared(false);
          setLearningProfileData(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLearningProfileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [course.id, profileStudent]);

  const filteredStudents = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return enrolledStudents;
    return enrolledStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.nim?.toLowerCase().includes(q) ?? false)
    );
  }, [enrolledStudents, rosterSearch]);

  if (role !== 'dosen') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  const handleCreateAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAttTitle.trim()) return;
    void createAttendanceSession(course.id, newAttTitle.trim(), newAttDate);
    setAddingAtt(false);
    setNewAttTitle('');
  };

  const attendanceStudents =
    enrolledStudents.length > 0
      ? enrolledStudents.map((s) => ({
          id: s.id,
          name: s.name,
          nim: s.nim ?? '-',
          major: s.major ?? t('courseRoster.generalMajor'),
        }))
      : workspaceStudents.map((s) => ({
          id: s.id,
          name: s.name,
          nim: s.nim,
          major: s.major,
        }));

  const profileStats = profileStudent
    ? workspaceStudents.find((s) => s.id === profileStudent.id)
    : undefined;

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          <button
            type="button"
            onClick={() => setSubTab('roster')}
            className={`relative px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'roster'
                ? 'text-white'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {subTab === 'roster' && (
              <SlidingTabIndicator
                layoutId="course-roster-subtab"
                className="rounded-md bg-[var(--brand-action)]"
              />
            )}
            <span className="relative z-10">
              {t('courseRoster.rosterTab', { count: enrolledStudents.length })}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('attendance')}
            className={`relative px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'attendance'
                ? 'text-white'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {subTab === 'attendance' && (
              <SlidingTabIndicator
                layoutId="course-roster-subtab"
                className="rounded-md bg-[var(--brand-action)]"
              />
            )}
            <span className="relative z-10">
              {t('courseRoster.attendanceTab', { count: courseAttendance.length })}
            </span>
          </button>
        </div>

        {subTab === 'roster' ? (
          <button
            type="button"
            onClick={() => void loadStudents()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rosterLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {t('common.reload')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAddingAtt((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t('courseRoster.newSheet')}
          </button>
        )}
      </div>

      {/* READ-ONLY ENROLLED STUDENTS TABLE */}
      {subTab === 'roster' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-48 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder={t('courseRoster.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              />
            </div>
            <span className="text-xs text-[var(--text-ink-3)]">
              {t('courseRoster.summary', { count: filteredStudents.length })}
            </span>
          </div>

          {rosterLoading && enrolledStudents.length === 0 ? (
            <div className="p-4">
              <LoadingSkeleton variant="list" count={4} label={t('courseRoster.loadingList')} />
            </div>
          ) : rosterError && enrolledStudents.length === 0 ? (
            <div className="p-4">
              <ErrorState
                error={rosterError}
                contextLabel={t('courseRoster.contextLabel')}
                onRetry={loadStudents}
              />
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="p-4">
              <EmptyState
                compact
                icon={Users}
                title={rosterSearch ? t('courseRoster.emptyNoMatch') : t('courseRoster.emptyNone')}
                description={
                  rosterSearch
                    ? t('courseRoster.emptySearchHint')
                    : t('courseRoster.emptyNoneHint')
                }
                action={
                  rosterSearch
                    ? { label: t('courseRoster.resetSearch'), onClick: () => setRosterSearch('') }
                    : undefined
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-medium">NIM</th>
                    <th className="py-3 px-4 font-medium">{t('courseRoster.colStudent')}</th>
                    <th className="py-3 px-4 font-medium">{t('courseRoster.colProgram')}</th>
                    <th className="py-3 px-4 font-medium">{t('courseRoster.colStatus')}</th>
                    <th className="py-3 px-4 font-medium">{t('courseRoster.colLanguage')}</th>
                    <th className="py-3 px-4 font-medium">{t('courseRoster.colAverage')}</th>
                    <th className="py-3 px-4 font-medium">{t('learningProfile.rosterColHeading')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredStudents.map((stu) => {
                    const avg = getCourseStudentAverage(course.id, stu.id, true);
                    const isPending = stu.mustChangePassword;
                    const isShared = Boolean(sharedByStudentId[stu.id]);
                    return (
                      <tr key={stu.id} className="hover:bg-[var(--bg-surface-2)]/80">
                        <td className="py-3 px-4 font-mono font-medium text-[var(--text-ink)] tabular-nums whitespace-nowrap">
                          {stu.nim ?? '-'}
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setProfileStudent(stu)}
                            className="text-left hover:underline"
                          >
                            <p className="font-medium text-[var(--text-ink)]">{stu.name}</p>
                            <p className="text-[var(--text-ink-3)]">{stu.email}</p>
                          </button>
                        </td>
                        <td className="py-3 px-4 text-[var(--text-ink-2)]">
                          {stu.major ?? '-'}
                          {stu.year ? ` · ${stu.year}` : ''}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                              isPending
                                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30'
                                : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30'
                            }`}
                          >
                            {isPending ? t('courseRoster.statusPending') : t('courseRoster.statusActive')}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[var(--text-ink-2)] uppercase">
                          {stu.language}
                        </td>
                        <td className="py-3 px-4 font-mono font-medium text-[var(--text-ink)] tabular-nums">
                          {avg !== null ? `${avg}%` : '-'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setProfileStudent(stu)}
                            className={`inline-flex items-center gap-1 text-xs font-medium hover:underline ${
                              isShared ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
                            }`}
                          >
                            {isShared ? (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                {t('learningProfile.viewSharedBtn')}
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                {t('learningProfile.statusPrivate')}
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
      )}

      {/* ATTENDANCE SUB-TAB */}
      {subTab === 'attendance' && (
        <div className="space-y-4">
          <AnimatedAccordion open={addingAtt}>
            <form
              onSubmit={handleCreateAttendance}
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-52">
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('courseRoster.sessionTitle')}
                </label>
                <input
                  required
                  value={newAttTitle}
                  onChange={(e) => setNewAttTitle(e.target.value)}
                  placeholder={t('courseRoster.sessionTitlePlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('courseRoster.date')}
                </label>
                <input
                  type="date"
                  value={newAttDate}
                  onChange={(e) => setNewAttDate(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('courseRoster.saveSheet')}
              </button>
            </form>
          </AnimatedAccordion>

          {courseAttendance.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-8 text-center">
              <CalendarCheck className="w-6 h-6 text-[var(--text-ink-3)] mx-auto" aria-hidden="true" />
              <p className="text-sm text-[var(--text-ink-2)] mt-2">
                {t('courseRoster.attendanceEmpty')}
              </p>
            </div>
          ) : (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto">
                  {courseAttendance.map((sess) => (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => setSelectedAttId(sess.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                        activeAtt?.id === sess.id
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25'
                          : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                      }`}
                    >
                      {sess.title} ({sess.date})
                    </button>
                  ))}
                </div>
              </div>

              {activeAtt && (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {attendanceStudents.map((stu) => {
                    const currentStatus: AttendanceStatus = activeAtt.records[stu.id] ?? 'present';
                    const statuses: AttendanceStatus[] = ['present', 'late', 'absent', 'excused'];
                    return (
                      <div
                        key={stu.id}
                        className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-medium text-[var(--text-ink)]">
                            {stu.name}{' '}
                            <span className="font-mono text-xs text-[var(--text-ink-3)]">({stu.nim})</span>
                          </p>
                          <p className="text-xs text-[var(--text-ink-3)]">{stu.major}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {statuses.map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => updateAttendanceStatus(activeAtt.id, stu.id, st)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                                currentStatus === st
                                  ? st === 'present'
                                    ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)]'
                                    : st === 'late'
                                    ? 'bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)]'
                                    : st === 'absent'
                                    ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)]'
                                    : 'bg-[var(--brand-action)] text-[var(--on-brand)]'
                                  : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] hover:bg-[var(--border-strong)]'
                              }`}
                            >
                              {t(ATTENDANCE_LABEL_KEY[st])}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Read-Only Student Profile Modal */}
      <AnimatedModal
        open={Boolean(profileStudent)}
        onBackdropClick={() => setProfileStudent(null)}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4"
      >
        {profileStudent && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[var(--brand-text)]">
                  NIM {profileStudent.nim ?? '-'}
                </p>
                <h3 className="text-lg font-semibold text-[var(--text-ink)] mt-0.5">
                  {profileStudent.name}
                </h3>
                <p className="text-xs text-[var(--text-ink-3)]">
                  {profileStudent.major ?? '-'} · {profileStudent.year ?? '-'} · {profileStudent.email}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('courseRoster.closeProfile')}
                onClick={() => setProfileStudent(null)}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {getCourseStudentAverage(course.id, profileStudent.id, true) ?? '-'}%
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{t('courseRoster.colAverage')}</p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {profileStats?.practiceSessionsCount ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{t('courseRoster.practice')}</p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {profileStats?.feedbackUptakeRate ?? 100}%
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{t('courseRoster.feedbackRead')}</p>
              </div>
            </div>
            <div className="text-xs text-[var(--text-ink-2)] space-y-1">
              <p>
                <strong>{t('courseRoster.accountStatus')}</strong>{' '}
                {profileStudent.mustChangePassword ? t('courseRoster.statusPending') : t('courseRoster.statusActive')}
              </p>
              <p>
                <strong>{t('courseRoster.preferredLanguage')}</strong> {profileStudent.language.toUpperCase()}
              </p>
            </div>

            {/* Shared Student Learning Profile */}
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                  {t('learningProfile.heading')}
                </h4>
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {learningProfileShared
                    ? t('learningProfile.statusShared')
                    : t('learningProfile.statusPrivate')}
                </span>
              </div>

              {learningProfileLoading ? (
                <p className="text-xs text-[var(--text-ink-3)]">{t('learningProfile.loading')}</p>
              ) : !learningProfileShared || !learningProfileData ? (
                <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-3)] flex items-start gap-2">
                  <EyeOff className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{t('learningProfile.notSharedNotice')}</span>
                </div>
              ) : (
                <div className="space-y-2 text-xs bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-xl p-3.5">
                  <div className="grid grid-cols-3 gap-2 pb-2 border-b border-[var(--border-subtle)]">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[var(--text-ink-3)]">
                        {t('learningProfile.confidenceLabel')}
                      </p>
                      <p className="font-mono-tabular font-semibold text-[var(--text-ink)] mt-0.5">
                        {learningProfileData.confidence}/5
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[var(--text-ink-3)]">
                        {t('learningProfile.explanationLangShort')}
                      </p>
                      <p className="font-medium text-[var(--text-ink)] mt-0.5">
                        {t(`learningProfile.explanationLang.${learningProfileData.preferredExplanationLanguage}` as TKey)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[var(--text-ink-3)]">
                        {t('learningProfile.supportStyleShort')}
                      </p>
                      <p className="font-medium text-[var(--text-ink)] mt-0.5">
                        {t(`learningProfile.supportStyle.${learningProfileData.supportStyle}` as TKey)}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                      {t('learningProfile.goalsLabel')}
                    </p>
                    <p className="text-[var(--text-ink)] mt-0.5 whitespace-pre-wrap">
                      {learningProfileData.goals || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                      {t('learningProfile.priorExperienceLabel')}
                    </p>
                    <p className="text-[var(--text-ink)] mt-0.5 whitespace-pre-wrap">
                      {learningProfileData.priorExperience || '—'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
              >
                {t('common.close')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>
    </div>
  );
};
