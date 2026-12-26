import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck,
  Eye,
  EyeOff,
  Layers,
  Plus,
  RefreshCw,
  Search,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import {
  AttendanceStatus,
  AuthUser,
  HeldClassScore,
  Course,
  CourseEnrollmentSettings,
  StudentLearningProfile,
} from '../types/lms';
import { ApiError, api, generateRequestId, getApi, toApiError, unwrapResult } from '../data/api';
import type { CourseSectionsListing, ClassSection, EnrollStudentStatus } from '../data/api/types';
import { filterBySection, type PenilaianSortKey, type SectionSelection } from '../shared/penilaianSort';
import {
  buildRosterView,
  countRosterBySection,
  effectiveSectionSelection,
  type RosterCounts,
} from '../shared/rosterView';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from './states';
import { useT, type TKey } from '../i18n';
import { AnimatedAccordion, AnimatedModal, SlidingTabIndicator } from './motion';
import { ManageClassesModal } from './course/ManageClassesModal';
import { AddStudentModal } from './course/AddStudentModal';
import { sectionErrorMessage, sectionNameOf, useCourseSections } from './course/useCourseSections';
import { AttendanceMatrix } from './attendance/AttendanceMatrix';
import { AttendanceStatusGlyph } from './attendance/AttendanceStatusMark';
import { useIsDesktop } from './attendance/useIsDesktop';
import { ATTENDANCE_STATUS_ORDER, ATTENDANCE_VISUAL_SPEC } from '../shared/attendanceVisualSpec';
import { DateField, Select } from './ui/controls';
import { SelfEnrollmentSettingsCard } from './courses/SelfEnrollmentSettingsCard';

const SORT_OPTIONS: { key: PenilaianSortKey; label: TKey }[] = [
  { key: 'name-asc', label: 'sections.sort.nameAsc' },
  { key: 'name-desc', label: 'sections.sort.nameDesc' },
  { key: 'nim-asc', label: 'sections.sort.nimAsc' },
];

const selectClass =
  'px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 max-w-full';

/** Class filter: All, Unassigned and each class, with counts. Render only when the course has classes. */
const ClassFilterSelect: React.FC<{
  value: SectionSelection;
  onChange: (value: SectionSelection) => void;
  sections: ClassSection[];
  counts: RosterCounts;
}> = ({ value, onChange, sections, counts }) => {
  const t = useT();
  const withCount = (label: string, count: number) => t('sections.optionWithCount', { label, count });
  return (
    <Select
      aria-label={t('sections.filterLabel')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={selectClass}
    >
      <option value="all">{withCount(t('sections.all'), counts.all)}</option>
      <option value="unassigned">{withCount(t('sections.unassigned'), counts.unassigned)}</option>
      {sections.map((sec) => (
        <option key={sec.id} value={sec.id}>
          {withCount(t('sections.label', { name: sec.name }), counts.bySection[sec.id] ?? 0)}
        </option>
      ))}
    </Select>
  );
};

const ATTENDANCE_LABEL_KEY: Record<AttendanceStatus, TKey> = {
  present: 'courseRoster.attendance.present',
  late: 'courseRoster.attendance.late',
  absent: 'courseRoster.attendance.absent',
  excused: 'courseRoster.attendance.excused',
};

export const CourseRosterTab: React.FC<{
  course: Course;
  initialSubTab?: 'roster' | 'attendance' | 'enrollment';
  /** Classes the course page already loaded, so the filter is there from the start. */
  knownSections?: CourseSectionsListing;
}> = ({ course, initialSubTab, knownSections }) => {
  const {
    role,
    navigate,
    students: workspaceStudents,
    attendance,
    updateAttendanceStatus,
    setAttendanceCells,
    createAttendanceSession,
    createAttendanceBatch,
    getCourseStudentAverage,
    pushToast,
    refreshWorkspace,
  } = useLMS();
  const t = useT();

  const [subTab, setSubTab] = useState<'roster' | 'attendance' | 'enrollment'>(
    initialSubTab ?? 'roster'
  );
  useEffect(() => {
    setSubTab(initialSubTab ?? 'roster');
  }, [initialSubTab]);

  const handleSubTabChange = (next: 'roster' | 'attendance' | 'enrollment') => {
    setSubTab(next);
    navigate(
      { view: 'course', courseId: course.id, tab: 'mahasiswa', rosterSubTab: next },
      { replace: true }
    );
  };
  // Desktop (768px+) gets the attendance matrix; phones keep the per-student list below.
  const isDesktop = useIsDesktop();
  const {
    sections,
    unassignedCount,
    setListing: setSectionsListing,
    reload: reloadSections,
  } = useCourseSections(course.id, role === 'dosen', knownSections);
  const [classFilter, setClassFilter] = useState<SectionSelection>('all');
  const [attClassFilter, setAttClassFilter] = useState<SectionSelection>('all');
  const [sortKey, setSortKey] = useState<PenilaianSortKey>('name-asc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkTarget, setBulkTarget] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<AuthUser | null>(null);
  const [removing, setRemoving] = useState(false);
  const [newAttSectionId, setNewAttSectionId] = useState('');
  const [enrolledStudents, setEnrolledStudents] = useState<AuthUser[]>([]);
  const [rosterLoading, setRosterLoading] = useState(true);
  const [rosterError, setRosterError] = useState<ApiError | null>(null);
  const [rosterSearch, setRosterSearch] = useState('');
  const [profileStudent, setProfileStudent] = useState<AuthUser | null>(null);
  const [sharedByStudentId, setSharedByStudentId] = useState<Record<string, boolean>>({});
  const [learningProfileLoading, setLearningProfileLoading] = useState(false);
  const [learningProfileShared, setLearningProfileShared] = useState(false);
  const [learningProfileData, setLearningProfileData] = useState<StudentLearningProfile | null>(null);
  const [enrollmentSettings, setEnrollmentSettings] = useState<CourseEnrollmentSettings | null>(null);
  const [enrollmentLoading, setEnrollmentLoading] = useState(false);
  const [enrollmentError, setEnrollmentError] = useState<ApiError | null>(null);
  const [enrollmentLoadSeq, setEnrollmentLoadSeq] = useState(0);
  const enrollmentReqIdRef = useRef(0);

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

  const loadEnrollmentSettings = useCallback(async () => {
    if (role !== 'dosen') return;
    const reqId = ++enrollmentReqIdRef.current;
    setEnrollmentLoading(true);
    setEnrollmentError(null);
    try {
      const res = await getApi().courses.getEnrollmentSettings(course.id);
      if (reqId !== enrollmentReqIdRef.current) return;
      if (res.ok) {
        setEnrollmentSettings(res.data);
        setEnrollmentLoadSeq((seq) => seq + 1);
      } else {
        setEnrollmentError(res.error);
        pushToast(res.error.message || t('courseRoster.enrollmentLoadFailed'), 'error');
      }
    } catch (err) {
      if (reqId !== enrollmentReqIdRef.current) return;
      const apiErr = toApiError(err);
      setEnrollmentError(apiErr);
      pushToast(apiErr.message || t('courseRoster.enrollmentLoadFailed'), 'error');
    } finally {
      if (reqId === enrollmentReqIdRef.current) {
        setEnrollmentLoading(false);
      }
    }
  }, [course.id, pushToast, role, t]);

  useEffect(() => {
    enrollmentReqIdRef.current += 1;
    setEnrollmentSettings(null);
    setEnrollmentError(null);
    setEnrollmentLoading(false);
  }, [course.id]);

  useEffect(() => {
    if (subTab === 'enrollment') {
      void loadEnrollmentSettings();
    }
  }, [subTab, loadEnrollmentSettings]);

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

  const [heldScores, setHeldScores] = useState<HeldClassScore[]>([]);
  const [movingHeld, setMovingHeld] = useState(false);

  const sectionIds = useMemo(() => sections.map((sec) => sec.id), [sections]);
  const hasSections = sections.length > 0;
  const rosterPending = rosterLoading && enrolledStudents.length === 0;
  // Until the list arrives, count what the course already knows instead of showing 0
  const expectedCounts = {
    all: course.enrolledCount,
    unassigned: unassignedCount,
    bySection: Object.fromEntries(sections.map((sec) => [sec.id, sec.studentCount])),
  };
  const activeFilter = effectiveSectionSelection(classFilter, sectionIds);
  const rosterCounts = useMemo(() => countRosterBySection(enrolledStudents), [enrolledStudents]);

  const filteredStudents = useMemo(
    () => buildRosterView(enrolledStudents, { search: rosterSearch, section: activeFilter, sort: sortKey }),
    [enrolledStudents, rosterSearch, activeFilter, sortKey]
  );

  const visibleSelected = filteredStudents.filter((stu) => selectedIds.has(stu.id));
  const allVisibleSelected =
    filteredStudents.length > 0 && visibleSelected.length === filteredStudents.length;

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllVisible = () =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) filteredStudents.forEach((stu) => next.delete(stu.id));
      else filteredStudents.forEach((stu) => next.add(stu.id));
      return next;
    });

  /** Moves students to a class (null = Unassigned), 200 per request. Returns true when all moved. */
  const moveStudents = async (ids: string[], sectionId: string | null): Promise<boolean> => {
    let moved = 0;
    const held: HeldClassScore[] = [];
    try {
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const data = unwrapResult(
          await api.courseSections.assignStudents(
            course.id,
            { studentIds: chunk, sectionId },
            generateRequestId()
          )
        );
        const chunkSet = new Set(chunk);
        const name = sectionNameOf(data.sections, sectionId);
        setSectionsListing({ sections: data.sections, unassignedCount: data.unassignedCount });
        setEnrolledStudents((prev) =>
          prev.map((stu) => (chunkSet.has(stu.id) ? { ...stu, sectionId, sectionName: name } : stu))
        );
        moved += data.updated;
        held.push(...(data.heldScores ?? []));
      }
      setHeldScores(held);
      // Scores follow the student, so the grade books changed too.
      void refreshWorkspace();
      pushToast(t('sections.toast.moved', { count: moved }), 'success');
      return true;
    } catch (err) {
      pushToast(sectionErrorMessage(t, err), 'error');
      void loadStudents();
      void reloadSections();
      return false;
    }
  };

  const handleMoveHeldScores = async () => {
    setMovingHeld(true);
    try {
      const ids = [...new Set(heldScores.filter((h) => h.canMove).map((h) => h.studentId))];
      let count = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const data = unwrapResult(
          await api.courseSections.moveClassScores(course.id, ids.slice(i, i + 200), generateRequestId())
        );
        count += data.moved;
      }
      pushToast(t('sections.held.moved', { count }), 'success');
      setHeldScores([]);
      void refreshWorkspace();
    } catch (err) {
      pushToast(sectionErrorMessage(t, err), 'error');
    } finally {
      setMovingHeld(false);
    }
  };

  const handleBulkMove = async () => {
    if (!bulkTarget || visibleSelected.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ok = await moveStudents(
      visibleSelected.map((stu) => stu.id),
      bulkTarget === 'unassigned' ? null : bulkTarget
    );
    setBulkBusy(false);
    if (ok) {
      setSelectedIds(new Set());
      setBulkTarget('');
    }
  };

  const handleStudentAdded = ({
    status,
    student,
    heldScores: held,
  }: {
    status: EnrollStudentStatus;
    student: AuthUser | null;
    heldScores?: HeldClassScore[];
  }) => {
    setHeldScores(held ?? []);
    const name = student?.name ?? '';
    if (student) {
      setEnrolledStudents((prev) =>
        prev.some((stu) => stu.id === student.id)
          ? prev.map((stu) => (stu.id === student.id ? { ...stu, ...student } : stu))
          : [...prev, student]
      );
    }
    void reloadSections();
    pushToast(
      t(
        status === 'enrolled'
          ? 'sections.toast.added'
          : status === 'reactivated'
          ? 'sections.toast.readded'
          : 'sections.toast.alreadyIn',
        { name }
      ),
      'success'
    );
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    try {
      unwrapResult(
        await api.courseSections.removeStudent(course.id, removeTarget.id, generateRequestId())
      );
      const gone = removeTarget;
      setEnrolledStudents((prev) => prev.filter((stu) => stu.id !== gone.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(gone.id);
        return next;
      });
      void reloadSections();
      pushToast(t('sections.toast.dropped', { name: gone.name }), 'success');
      setRemoveTarget(null);
    } catch (err) {
      pushToast(sectionErrorMessage(t, err), 'error');
      void loadStudents();
    } finally {
      setRemoving(false);
    }
  };

  if (role !== 'dosen') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  const handleCreateAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAttTitle.trim()) return;
    void createAttendanceSession(
      course.id,
      newAttTitle.trim(),
      newAttDate,
      hasSections && newAttSectionId ? newAttSectionId : null
    );
    setAddingAtt(false);
    setNewAttTitle('');
    setNewAttSectionId('');
  };

  const attendanceStudents =
    enrolledStudents.length > 0
      ? enrolledStudents.map((s) => ({
          id: s.id,
          name: s.name,
          nim: s.nim ?? '-',
          major: s.major ?? t('courseRoster.generalMajor'),
          sectionId: s.sectionId ?? null,
        }))
      : workspaceStudents.map((s) => ({
          id: s.id,
          name: s.name,
          nim: s.nim,
          major: s.major,
          sectionId: null as string | null,
        }));

  const attendanceInSession = activeAtt?.sectionId
    ? filterBySection(attendanceStudents, activeAtt.sectionId)
    : attendanceStudents;
  const attendanceCounts = countRosterBySection(attendanceInSession);
  const attendanceFilter = effectiveSectionSelection(attClassFilter, sectionIds);
  const attendanceShown = filterBySection(attendanceInSession, attendanceFilter);
  const filtersActive = Boolean(rosterSearch) || activeFilter !== 'all';

  const profileStats = profileStudent
    ? workspaceStudents.find((s) => s.id === profileStudent.id)
    : undefined;

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0 max-w-full">
        <div
          role="group"
          aria-label={t('courseRoster.subTabsLabel')}
          className="inline-flex max-w-full overflow-x-auto no-scrollbar rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
        >
          <button
            type="button"
            onClick={() => handleSubTabChange('roster')}
            aria-pressed={subTab === 'roster'}
            className={`relative shrink-0 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 ${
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
              {t('courseRoster.rosterTab', { count: rosterPending ? course.enrolledCount : enrolledStudents.length })}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleSubTabChange('attendance')}
            aria-pressed={subTab === 'attendance'}
            className={`relative shrink-0 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 ${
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
          <button
            type="button"
            onClick={() => handleSubTabChange('enrollment')}
            aria-pressed={subTab === 'enrollment'}
            className={`relative shrink-0 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 ${
              subTab === 'enrollment'
                ? 'text-white'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {subTab === 'enrollment' && (
              <SlidingTabIndicator
                layoutId="course-roster-subtab"
                className="rounded-md bg-[var(--brand-action)]"
              />
            )}
            <span className="relative z-10">
              {t('courseRoster.enrollmentTab')}
            </span>
          </button>
        </div>

        {subTab === 'roster' ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <button
              type="button"
              onClick={() => setManageOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              {t('sections.manage')}
              {hasSections && (
                <span className="tabular-nums text-[var(--text-ink-3)]">{sections.length}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setAddStudentOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              {t('sections.addStudent')}
            </button>
            <button
              type="button"
              aria-label={t('common.reload')}
              title={t('common.reload')}
              onClick={() => {
                void loadStudents();
                void reloadSections();
              }}
              className="inline-flex items-center px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rosterLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        ) : subTab === 'attendance' && !isDesktop ? (
          <button
            type="button"
            onClick={() => setAddingAtt((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t('courseRoster.newSheet')}
          </button>
        ) : null}
      </div>

      {/* READ-ONLY ENROLLED STUDENTS TABLE */}
      {subTab === 'roster' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden w-full min-w-0 max-w-full">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 min-w-0">
            <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-48 sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder={t('courseRoster.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              />
            </div>
            {hasSections && (
              <ClassFilterSelect
                value={activeFilter}
                onChange={setClassFilter}
                sections={sections}
                counts={rosterPending ? expectedCounts : rosterCounts}
              />
            )}
            <Select
              aria-label={t('sections.sortLabel')}
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as PenilaianSortKey)}
              className={selectClass}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {t(opt.label)}
                </option>
              ))}
            </Select>
            <span className="text-xs text-[var(--text-ink-3)] tabular-nums sm:ml-auto">
              {t('courseRoster.summary', { count: rosterPending ? course.enrolledCount : filteredStudents.length })}
            </span>
          </div>

          {hasSections && visibleSelected.length > 0 && (
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--brand-tint)] flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--brand-text)] tabular-nums">
                {t('sections.selected', { count: visibleSelected.length })}
              </span>
              <Select
                aria-label={t('sections.moveTo')}
                value={bulkTarget}
                onChange={(e) => setBulkTarget(e.target.value)}
                className={selectClass}
              >
                <option value="" disabled>
                  {t('sections.moveChoose')}
                </option>
                <option value="unassigned">{t('sections.unassigned')}</option>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {t('sections.label', { name: sec.name })}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                disabled={!bulkTarget || bulkBusy}
                onClick={() => void handleBulkMove()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
              >
                {t('sections.move')}
              </button>
              <button
                type="button"
                aria-label={t('sections.clearSelection')}
                title={t('sections.clearSelection')}
                onClick={() => setSelectedIds(new Set())}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {rosterPending ? (
            <div className="p-4">
              <LoadingSkeleton variant="table" count={5} label={t('courseRoster.loadingList')} />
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
                title={filtersActive ? t('courseRoster.emptyNoMatch') : t('courseRoster.emptyNone')}
                description={
                  filtersActive
                    ? t('courseRoster.emptySearchHint')
                    : t('courseRoster.emptyNoneHint')
                }
                action={
                  filtersActive
                    ? {
                        label: t('courseRoster.resetSearch'),
                        onClick: () => {
                          setRosterSearch('');
                          setClassFilter('all');
                        },
                      }
                    : undefined
                }
              />
            </div>
          ) : (
            <div className="relative overflow-x-auto w-full min-w-0 max-w-full">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                  <tr>
                    {hasSections && (
                      <th className="py-2.5 pl-3 pr-0 w-8">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleAllVisible}
                          aria-label={t('sections.selectAll')}
                          className="accent-[var(--brand-action)] w-4 h-4 align-middle"
                        />
                      </th>
                    )}
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">NIM</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">{t('courseRoster.colStudent')}</th>
                    {hasSections && <th className="py-2.5 px-3 font-medium whitespace-nowrap">{t('sections.colClass')}</th>}
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">{t('courseRoster.colProgram')}</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">{t('courseRoster.colStatus')}</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">{t('courseRoster.colLanguage')}</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap" title={t('courseRoster.colAverage')}>{t('gradebook.kpi.classAvg')}</th>
                    <th className="py-2.5 px-2 font-medium text-center" title={t('learningProfile.rosterColHeading')}>
                      <span className="sr-only">{t('learningProfile.rosterColHeading')}</span>
                      <Eye className="w-3.5 h-3.5 mx-auto" aria-hidden="true" />
                    </th>
                    <th className="py-2.5 px-2 w-10" aria-hidden="true" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredStudents.map((stu) => {
                    const avg = getCourseStudentAverage(course.id, stu.id, true);
                    const isPending = stu.mustChangePassword;
                    const isShared = Boolean(sharedByStudentId[stu.id]);
                    return (
                      <tr key={stu.id} className="hover:bg-[var(--bg-surface-2)]/80">
                        {hasSections && (
                          <td className="py-2.5 pl-3 pr-0">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(stu.id)}
                              onChange={() => toggleSelected(stu.id)}
                              aria-label={t('sections.selectRow', { name: stu.name })}
                              className="accent-[var(--brand-action)] w-4 h-4 align-middle"
                            />
                          </td>
                        )}
                        <td className="py-2.5 px-3 font-mono font-medium text-[var(--text-ink)] tabular-nums whitespace-nowrap">
                          {stu.nim ?? '-'}
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => setProfileStudent(stu)}
                            className="block w-full max-w-[12rem] text-left hover:underline"
                          >
                            <p className="truncate font-medium text-[var(--text-ink)]" title={stu.name}>{stu.name}</p>
                            <p className="truncate text-[var(--text-ink-3)]" title={stu.email}>{stu.email}</p>
                          </button>
                        </td>
                        {hasSections && (
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <Select
                              aria-label={t('sections.assignAria', { name: stu.name })}
                              value={stu.sectionId ?? ''}
                              onChange={(e) => void moveStudents([stu.id], e.target.value || null)}
                              className={`${selectClass} w-[6.5rem]`}
                            >
                              <option value="">{t('sections.unassigned')}</option>
                              {sections.map((sec) => (
                                <option key={sec.id} value={sec.id}>
                                  {t('sections.label', { name: sec.name })}
                                </option>
                              ))}
                            </Select>
                          </td>
                        )}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <p
                            className="max-w-[9rem] truncate text-[var(--text-ink-2)]"
                            title={[stu.major, stu.year].filter(Boolean).join(' · ') || undefined}
                          >
                            {stu.major ?? '-'}
                          </p>
                          {stu.year ? <p className="text-[11px] text-[var(--text-ink-3)]">{stu.year}</p> : null}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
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
                        <td className="py-2.5 px-3 font-mono text-[var(--text-ink-2)] uppercase whitespace-nowrap">
                          {stu.language}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-medium text-[var(--text-ink)] tabular-nums whitespace-nowrap">
                          {avg !== null ? `${avg}%` : '-'}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => setProfileStudent(stu)}
                            aria-label={t('learningProfile.rosterColHeading')}
                            title={t('learningProfile.rosterColHeading')}
                            className={`inline-flex items-center justify-center p-1.5 rounded-lg hover:bg-[var(--bg-surface-2)] ${
                              isShared ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
                            }`}
                          >
                            {isShared ? (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-2">
                          <button
                            type="button"
                            aria-label={t('sections.removeStudent', { name: stu.name })}
                            title={t('sections.removeStudent', { name: stu.name })}
                            onClick={() => setRemoveTarget(stu)}
                            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)]"
                          >
                            <UserMinus className="w-4 h-4" aria-hidden="true" />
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
        <div className="space-y-4 min-w-0 max-w-full">
          {!isDesktop && <AnimatedAccordion open={addingAtt}>
            <form
              onSubmit={handleCreateAttendance}
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 flex flex-wrap items-end gap-3 min-w-0"
            >
              <div className="flex-1 min-w-0 w-full sm:min-w-52">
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
                <DateField
                  value={newAttDate}
                  onChange={(e) => setNewAttDate(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm font-mono"
                />
              </div>
              {hasSections && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    {t('sections.audience')}
                  </label>
                  <Select
                    value={newAttSectionId}
                    onChange={(e) => setNewAttSectionId(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)]"
                  >
                    <option value="">{t('sections.wholeCourse')}</option>
                    {sections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {t('sections.label', { name: sec.name })}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('courseRoster.saveSheet')}
              </button>
            </form>
          </AnimatedAccordion>}

          {isDesktop ? (
            <AttendanceMatrix
              key={course.id}
              sessions={courseAttendance}
              students={attendanceStudents}
              sections={sections}
              onApplyChanges={(changes) => {
                void setAttendanceCells(course.id, changes);
              }}
              courseCode={course.code}
              planRows={course.sections.map((row) => ({
                id: row.id,
                week: row.week,
                date: row.date,
                title: row.title,
                topic: row.topic,
              }))}
              todayIso={api.schedule.getTodayIso()}
              onCreateMeetings={(input) => createAttendanceBatch(course.id, input)}
              onNotify={pushToast}
            />
          ) : courseAttendance.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-8 text-center">
              <CalendarCheck className="w-6 h-6 text-[var(--text-ink-3)] mx-auto" aria-hidden="true" />
              <p className="text-sm text-[var(--text-ink-2)] mt-2">
                {t('courseRoster.attendanceEmpty')}
              </p>
            </div>
          ) : (
            <div className="bento-card overflow-hidden w-full min-w-0 max-w-full">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full min-w-0">
                  {courseAttendance.map((sess) => (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => setSelectedAttId(sess.id)}
                      className={`tactile-press px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap ${
                        activeAtt?.id === sess.id
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25'
                          : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      {sess.title} ({sess.date})
                      {sess.sectionId && sectionNameOf(sections, sess.sectionId)
                        ? ` · ${t('sections.label', { name: sectionNameOf(sections, sess.sectionId) ?? '' })}`
                        : ''}
                    </button>
                  ))}
                </div>
                {hasSections && (
                  <ClassFilterSelect
                    value={attendanceFilter}
                    onChange={setAttClassFilter}
                    sections={sections}
                    counts={attendanceCounts}
                  />
                )}
              </div>

              {activeAtt && (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {attendanceShown.length === 0 && (
                    <p className="px-5 py-6 text-sm text-center text-[var(--text-ink-3)]">
                      {t('courseRoster.emptyNoMatch')}
                    </p>
                  )}
                  {attendanceShown.map((stu) => {
                    const currentStatus: AttendanceStatus = activeAtt.records[stu.id] ?? 'present';
                    return (
                      <div
                        key={stu.id}
                        className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--text-ink)] break-words">
                            {stu.name}{' '}
                            <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">({stu.nim})</span>
                          </p>
                          <p className="text-xs text-[var(--text-ink-3)] break-words">
                            {stu.major}
                            {hasSections && sectionNameOf(sections, stu.sectionId)
                              ? ` · ${t('sections.label', { name: sectionNameOf(sections, stu.sectionId) ?? '' })}`
                              : ''}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
                          {ATTENDANCE_STATUS_ORDER.map((st) => {
                            const active = currentStatus === st;
                            const spec = ATTENDANCE_VISUAL_SPEC[st];
                            return (
                              <button
                                key={st}
                                type="button"
                                aria-pressed={active}
                                onClick={() => updateAttendanceStatus(activeAtt.id, stu.id, st)}
                                className={`tactile-press inline-flex min-h-[38px] items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap transition-colors ${
                                  active
                                    ? spec.solidClass
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 text-[var(--text-ink-2)] hover:border-[var(--border-strong)] hover:text-[var(--text-ink)]'
                                }`}
                              >
                                <AttendanceStatusGlyph status={st} size="sm" animate={active} />
                                <span>{t(ATTENDANCE_LABEL_KEY[st])}</span>
                              </button>
                            );
                          })}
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

      {/* ENROLLMENT SETTINGS SUB-TAB */}
      {subTab === 'enrollment' && (
        <div className="min-w-0 max-w-full">
          {enrollmentLoading && !enrollmentSettings ? (
            <div className="bento-card p-5">
              <LoadingSkeleton
                variant="list"
                count={3}
                label={t('courseRoster.enrollmentLoading')}
              />
            </div>
          ) : enrollmentError && !enrollmentSettings ? (
            <ErrorState
              error={enrollmentError}
              contextLabel={t('courseRoster.enrollmentTab')}
              onRetry={() => void loadEnrollmentSettings()}
            />
          ) : enrollmentSettings ? (
            <SelfEnrollmentSettingsCard
              key={`${course.id}:${enrollmentLoadSeq}`}
              courseId={course.id}
              initialMode={enrollmentSettings.selfEnrollMode}
              initialCode={enrollmentSettings.enrollCode}
              initialClosesAt={enrollmentSettings.enrollClosesAt}
              initialStudentsChooseClass={enrollmentSettings.studentsChooseClass}
              sections={enrollmentSettings.sections}
              onSaved={() => {
                void loadEnrollmentSettings();
                void reloadSections();
              }}
            />
          ) : null}
        </div>
      )}

      <ManageClassesModal
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        courseId={course.id}
        sections={sections}
        unassignedCount={rosterCounts.unassigned}
        onListing={(listing) => {
          setSectionsListing({ sections: listing.sections, unassignedCount: listing.unassignedCount });
          // A rename changes the cached class name on each student row.
          const names = new Map(listing.sections.map((sec) => [sec.id, sec.name] as const));
          setEnrolledStudents((prev) =>
            prev.map((stu) =>
              stu.sectionId ? { ...stu, sectionName: names.get(stu.sectionId) ?? null } : stu
            )
          );
        }}
        pushToast={pushToast}
      />

      <AddStudentModal
        open={addStudentOpen}
        onClose={() => setAddStudentOpen(false)}
        courseId={course.id}
        sections={sections}
        defaultSectionId={activeFilter !== 'all' && activeFilter !== 'unassigned' ? activeFilter : ''}
        onAdded={handleStudentAdded}
      />

      <AnimatedModal
        open={heldScores.length > 0}
        role="alertdialog"
        onBackdropClick={() => !movingHeld && setHeldScores([])}
        ariaLabelledBy="held-scores-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 id="held-scores-title" className="text-sm font-bold text-[var(--text-ink)]">
            {t('sections.held.title')}
          </h3>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">{t('sections.held.body')}</p>
        </div>
        <ul className="max-h-60 overflow-y-auto divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-xs">
          {heldScores.map((h) => (
            <li key={`${h.studentId}:${h.title}`} className="py-2 flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-[var(--text-ink)]">
                {h.studentName} · {h.title}
                {!h.canMove && (
                  <span className="block text-[var(--text-ink-3)]">{t('sections.held.noColumn')}</span>
                )}
              </span>
              <span className="tabular-nums text-[var(--text-ink-2)]">{h.score ?? '-'}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={movingHeld}
            onClick={() => setHeldScores([])}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('sections.held.keep')}
          </button>
          {heldScores.some((h) => h.canMove) && (
            <button
              type="button"
              disabled={movingHeld}
              onClick={() => void handleMoveHeldScores()}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              {t('sections.held.move')}
            </button>
          )}
        </div>
      </AnimatedModal>

      <AnimatedModal
        open={Boolean(removeTarget)}
        role="alertdialog"
        onBackdropClick={() => !removing && setRemoveTarget(null)}
        ariaLabel={t('sections.removeStudentTitle', { name: removeTarget?.name ?? '' })}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4"
      >
        {removeTarget && (
          <>
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-[var(--text-ink)]">
                {t('sections.removeStudentTitle', { name: removeTarget.name })}
              </h3>
              <p className="text-sm text-[var(--text-ink-2)]">{t('sections.removeStudentBody')}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={removing}
                onClick={() => setRemoveTarget(null)}
                className="px-3 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={removing}
                onClick={() => void handleConfirmRemove()}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] hover:opacity-90 disabled:opacity-50"
              >
                {t('sections.removeStudentConfirm')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>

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
                      {learningProfileData.goals || '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                      {t('learningProfile.priorExperienceLabel')}
                    </p>
                    <p className="text-[var(--text-ink)] mt-0.5 whitespace-pre-wrap">
                      {learningProfileData.priorExperience || '-'}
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
