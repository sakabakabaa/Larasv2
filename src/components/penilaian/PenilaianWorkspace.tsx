import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Lock,
  Minimize2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Unlock,
  Upload,
  Users,
  WifiOff,
} from 'lucide-react';
import type {
  AssessmentComponent,
  Course,
  GradebookColumnKind,
  GradeReleaseAction,
} from '../../types/lms';
import type { GradebookComponentSyncColumnInput } from '../../data/api/types';
import { useLMS } from '../../context/LMSContext';
import { getApi } from '../../data/api';
import { getActiveMockMode } from '../../data/api/config';
import { useI18n, useT, type TKey } from '../../i18n';
import { formatIsoTimestamp } from '../../utils/formatters';
import { liveGradingRoute, type ActiveRoute } from '../../shared/navigation';
import { routeToPath } from '../../shared/navigationHistory';
import { LogoLoader } from '../states';
import { AnimatedPopover } from '../motion';
import {
  buildCourseGradebook,
  courseForClass,
  type ResolvedGradebookColumn,
  type ResolvedStudentRow,
} from '../../shared/gradebook';
import {
  buildExportFilename,
  buildGradebookExportModel,
  type GradebookImportPlan,
} from '../../shared/gradebookSpreadsheet';
import {
  type StudentSectionMap,
} from '../../shared/gradebookClassView';
import {
  type SectionSelection,
} from '../../shared/penilaianSort';
import {
  computePenilaianKpis,
  countStudentsAffectedByEmptyMode,
  getCoursePublishState,
  isUasGradebookColumn,
  loadLastPenilaianCourseId,
  resolveInitialExpandedState,
  saveExpandedPref,
  saveLastPenilaianCourseId,
  STANDARD_GRADEBOOK_PRESET,
  type FinalGradeOverrideRecord,
  type PenilaianTab,
} from '../../shared/penilaianWorkspace';
import {
  applyKomponenModalEdit,
  buildKomponenModel,
  buildKomponenSyncPayload,
  buildSyncedAssessmentComponents,
  computeAutoFillWeights,
  formatWeightNumber,
  removeColumnFromKomponenModel,
  reorderMainItems,
  reorderSubItemsInGroup,
  roundWeight,
  type KomponenBonusItem,
  type KomponenMainItem,
} from '../../shared/penilaianComponents';
import { downloadGradebookExport } from '../../utils/gradebookExcelIO';
import { useCourseSections } from '../course/useCourseSections';
import { useStudentClassesState } from '../course/useStudentClasses';
import { ClassScopeControl } from './ClassScopeControl';
import {
  GradebookExportModal,
  type GradebookExportRequest,
} from '../gradebook/GradebookModals';
import { GradebookChangeSetsModal } from '../gradebook/GradebookChangeSetsModal';
import { AnimatedModal } from '../motion';
import { ConfirmDialog, SaveStatus, type SaveStatusKind } from '../states';
import {
  GradebookImportModal,
  type GradebookImportApplyProgress,
  type GradebookImportApplyResult,
} from './GradebookImportModal';
import { PenilaianAnalitikTab } from './PenilaianAnalitikTab';
import {
  AddComponentModal,
  PenilaianKomponenTab,
  type ComponentModalSavePayload,
} from './PenilaianKomponenTab';
import {
  PenilaianSpreadsheet,
  type PenilaianSpreadsheetHandle,
} from './PenilaianSpreadsheet';
import { StudentDetailDrawer } from './StudentDetailDrawer';
import { Select } from '../ui/controls';

const RELEASE_ACTION_KEY: Record<GradeReleaseAction, TKey> = {
  publish: 'courseGrades.release.publish',
  republish: 'courseGrades.release.republish',
  unrelease: 'courseGrades.release.unrelease',
  post_release_edit: 'courseGrades.release.postReleaseEdit',
};

export interface PenilaianWorkspaceProps {
  /** When set (Course > Nilai tab), locks to this course without the standalone course picker. */
  embeddedCourseId?: string;
  initialCourseId?: string;
  initialSectionId?: string;
  initialTab?: PenilaianTab;
  initialExpanded?: boolean;
}

interface QueuedManualEdit {
  key: string;
  courseId: string;
  column: ResolvedGradebookColumn;
  studentId: string;
  studentName: string;
  score: number | null;
}

interface ConflictPromptState {
  column: ResolvedGradebookColumn;
  row: ResolvedStudentRow;
  attemptedScore: number | null;
}

/** Weights that count, in a comparable form. */
const weightSignature = (components: readonly AssessmentComponent[] | null | undefined): string =>
  (components ?? [])
    .filter((c) => Number(c.weight) > 0)
    .map((c) => `${c.code}|${c.title}|${c.weight}`)
    .sort()
    .join('\n');

export const PenilaianWorkspace: React.FC<PenilaianWorkspaceProps> = ({
  embeddedCourseId,
  initialCourseId,
  initialSectionId,
  initialTab = 'nilai',
  initialExpanded,
}) => {
  const {
    authUser,
    role,
    courses,
    students,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    classGradebooks,
    studentSectionsByCourse,
    releaseHistory,
    isOffline,
    navigate,
    pushToast,
    refreshWorkspace,
    createOrUpsertGradebookColumn,
    ensurePersistedGradebookColumn,
    updateGradebookColumn,
    deleteGradebookColumn,
    upsertGradebookEntry,
    syncGradebookComponentsAndRps,
    syncGradebookWithRps,
    setEmptyCellMode,
  } = useLMS();
  const t = useT();
  const { locale } = useI18n();
  const exportLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const isEmbedded = Boolean(embeddedCourseId);
  const mockMode = getActiveMockMode();

  // Resolve active course (embedded -> URL -> last saved -> first available)
  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => {
    if (embeddedCourseId) return embeddedCourseId;
    if (initialCourseId && courses.some((c) => c.id === initialCourseId)) return initialCourseId;
    const saved = loadLastPenilaianCourseId();
    if (saved && courses.some((c) => c.id === saved)) return saved;
    return courses[0]?.id ?? '';
  });

  // One effect resolves the course: embedded > URL > current selection (if still valid) >
  // last saved > first. It must not depend on selectedCourseId (picking a course would
  // re-apply the stale URL course before navigation lands), and the URL must win over
  // the fallback when both apply in the same pass (fresh load, list arrives late).
  useEffect(() => {
    if (embeddedCourseId) {
      setSelectedCourseId(embeddedCourseId);
      return;
    }
    if (initialCourseId && courses.some((c) => c.id === initialCourseId)) {
      setSelectedCourseId(initialCourseId);
      return;
    }
    setSelectedCourseId((prev) => {
      if (courses.some((c) => c.id === prev)) return prev;
      const saved = loadLastPenilaianCourseId();
      return (saved && courses.some((c) => c.id === saved) ? saved : courses[0]?.id) ?? '';
    });
  }, [embeddedCourseId, initialCourseId, courses]);

  const baseCourse: Course | null = useMemo(() => {
    if (mockMode === 'empty') return null;
    return courses.find((c) => c.id === selectedCourseId) ?? courses[0] ?? null;
  }, [courses, selectedCourseId, mockMode]);

  const courseHistory = useMemo(
    () => (baseCourse ? releaseHistory.filter((h) => h.courseId === baseCourse.id) : []),
    [releaseHistory, baseCourse]
  );

  const lecturerId = authUser?.id ?? 'lecturer';
  const [activeTab, setActiveTab] = useState<PenilaianTab>(initialTab);
  const [pickedSection, setPickedSection] = useState<SectionSelection>(initialSectionId || 'all');
  // Class sections & student section membership
  const { sections, ready: sectionsReady } = useCourseSections(baseCourse?.id ?? '', Boolean(baseCourse));
  const { map: rosterClasses, status: rosterStatus } = useStudentClassesState(
    baseCourse?.id ?? '',
    Boolean(baseCourse)
  );
  // Only the students enrolled in this course (the LMS list holds every student in the system).
  // If the roster could not be loaded, fall back to the full list instead of showing nothing.
  const rosterLoading = Boolean(baseCourse) && rosterStatus === 'loading';
  const courseId = baseCourse?.id ?? '';
  const studentClasses: StudentSectionMap = useMemo(
    () =>
      rosterStatus === 'ok' ? rosterClasses : new Map(Object.entries(studentSectionsByCourse[courseId] ?? {})),
    [rosterStatus, rosterClasses, studentSectionsByCourse, courseId]
  );
  const courseStudents = useMemo(
    () =>
      (rosterStatus === 'ok' ? students.filter((s) => studentClasses.has(s.id)) : students).map((s) => {
        const found = studentClasses.get(s.id);
        return found ? { ...s, sectionId: found.sectionId, sectionName: found.sectionName } : s;
      }),
    [rosterStatus, students, studentClasses]
  );

  // One grade book per class. Classes without students have no grades to show yet.
  const sectionCounts = useMemo(() => {
    const bySectionId: Record<string, number> = {};
    let unassigned = 0;
    for (const s of courseStudents) {
      if (s.sectionId) bySectionId[s.sectionId] = (bySectionId[s.sectionId] ?? 0) + 1;
      else unassigned += 1;
    }
    return { total: courseStudents.length, unassigned, bySectionId };
  }, [courseStudents]);
  const gradedClasses = useMemo(() => {
    const listed = sections.filter((s) => (sectionCounts.bySectionId[s.id] ?? 0) > 0);
    if (listed.length > 0) return listed;
    // The class list failed to load; the students still carry their class.
    const names = new Map<string, string>();
    for (const s of courseStudents) if (s.sectionId) names.set(s.sectionId, s.sectionName ?? s.sectionId);
    return [...names].map(([id, name], sortOrder) => ({
      id,
      name,
      sortOrder,
      studentCount: sectionCounts.bySectionId[id] ?? 0,
    }));
  }, [sections, sectionCounts, courseStudents]);
  const selectedSection: SectionSelection =
    gradedClasses.length === 0
      ? 'all'
      : gradedClasses.some((s) => s.id === pickedSection) ||
        (pickedSection === 'unassigned' && sectionCounts.unassigned > 0)
      ? pickedSection
      : gradedClasses[0].id;
  const hasClassBooks = classGradebooks.some((b) => b.courseId === courseId);
  const bookSectionId: string | null | undefined =
    selectedSection === 'all'
      ? hasClassBooks
        ? null
        : undefined
      : selectedSection === 'unassigned'
      ? null
      : selectedSection;
  const classBook = classGradebooks.find((b) => b.courseId === courseId && b.sectionId === bookSectionId);
  // The course as this class grades it. RPS itself stays in baseCourse.
  const activeCourse: Course | null = useMemo(
    () => (baseCourse ? courseForClass(baseCourse, classGradebooks, bookSectionId) : null),
    [baseCourse, classGradebooks, bookSectionId]
  );
  const weightsDifferFromRps = Boolean(
    classBook?.assessmentComponents &&
      weightSignature(classBook.assessmentComponents) !== weightSignature(baseCourse?.assessmentComponents)
  );


  const [isExpanded, setIsExpanded] = useState<boolean>(() =>
    resolveInitialExpandedState({
      urlExpanded: initialExpanded,
      lecturerId: authUser?.id ?? 'lecturer',
      activeTab: initialTab,
    })
  );

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialSectionId) {
      setPickedSection(initialSectionId);
    }
  }, [initialSectionId]);

  useEffect(() => {
    if (initialExpanded !== undefined) {
      setIsExpanded(initialExpanded);
    }
  }, [initialExpanded]);

  // Sync standalone URL query parameters & remember last course (replace navigation)
  const syncRoute = useCallback(
    (
      nextCourseId: string,
      nextSection: SectionSelection,
      nextTab: PenilaianTab,
      nextExpanded: boolean,
      preserveScroll = false
    ) => {
      if (nextCourseId) saveLastPenilaianCourseId(nextCourseId);
      if (isEmbedded) return;
      navigate(
        {
          view: 'penilaian',
          ...(nextCourseId ? { courseId: nextCourseId } : {}),
          ...(nextSection !== 'all' ? { sectionId: nextSection } : {}),
          tab: nextTab,
          ...(nextTab === 'nilai' && nextExpanded ? { expanded: true } : {}),
        },
        { replace: true, preserveScroll }
      );
    },
    [isEmbedded, navigate]
  );

  const setExpandedMode = useCallback(
    (nextExpanded: boolean) => {
      setIsExpanded(nextExpanded);
      saveExpandedPref(lecturerId, nextExpanded);
      syncRoute(baseCourse?.id ?? '', selectedSection, activeTab, nextExpanded, true);
    },
    [lecturerId, syncRoute, baseCourse?.id, selectedSection, activeTab]
  );

  const handleToggleExpanded = useCallback(() => {
    setExpandedMode(!isExpanded);
  }, [isExpanded, setExpandedMode]);

  // If standalone route loaded from localStorage as expanded without URL param, reflect &expanded=1 via replace
  const didSyncInitialExpandedUrlRef = useRef(false);
  useEffect(() => {
    if (didSyncInitialExpandedUrlRef.current) return;
    didSyncInitialExpandedUrlRef.current = true;
    if (!isEmbedded && isExpanded && initialExpanded === undefined && activeTab === 'nilai' && baseCourse) {
      syncRoute(baseCourse.id, selectedSection, activeTab, true, true);
    }
  }, [isEmbedded, isExpanded, initialExpanded, activeTab, baseCourse, selectedSection, syncRoute]);

  const handleCourseChange = (nextCourseId: string) => {
    setSelectedCourseId(nextCourseId);
    setPickedSection('all');
    setUnlockedPublishedEdits(false);
    setDrawerStudentId(null);
    syncRoute(nextCourseId, 'all', activeTab, isExpanded);
  };

  const handleSectionChange = (nextSection: SectionSelection) => {
    setUnlockedPublishedEdits(false);
    setDrawerStudentId(null);
    setPickedSection(nextSection);
    syncRoute(baseCourse?.id ?? '', nextSection, activeTab, isExpanded);
  };

  const handleTabChange = (nextTab: PenilaianTab) => {
    const nextExpanded = nextTab === 'nilai' ? isExpanded : false;
    setActiveTab(nextTab);
    if (nextTab !== 'nilai' && isExpanded) {
      setIsExpanded(false);
    }
    syncRoute(baseCourse?.id ?? '', selectedSection, nextTab, nextExpanded);
  };

  // Overrides state (loaded via GradebookApi with local persistence fallback)
  const [overrides, setOverrides] = useState<FinalGradeOverrideRecord[]>([]);
  const [loadingOverrides, setLoadingOverrides] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingOverride, setSavingOverride] = useState(false);

  const loadOverrides = useCallback(async () => {
    if (!activeCourse) {
      setOverrides([]);
      return;
    }
    setLoadingOverrides(true);
    setLoadError(null);
    const res = await getApi().gradebook.listFinalOverrides(activeCourse.id);
    if (res.ok) {
      setOverrides(res.data.overrides);
    } else if (res.error.code !== 'OFFLINE') {
      setLoadError(res.error.message);
    }
    setLoadingOverrides(false);
  }, [activeCourse]);

  useEffect(() => {
    void loadOverrides();
  }, [loadOverrides]);

  const overridesByStudentId = useMemo(() => {
    const map = new Map<string, FinalGradeOverrideRecord>();
    for (const ov of overrides) map.set(ov.studentId, ov);
    return map;
  }, [overrides]);

  // The grade book of the chosen class: only its students, columns, live sessions and weights.
  const classLedger = useMemo(() => {
    if (!baseCourse || rosterLoading) return null;
    return buildCourseGradebook({
      course: baseCourse,
      students: courseStudents,
      assignments,
      submissions,
      liveSessions,
      attendance,
      persistedColumns: gradebookColumns,
      persistedEntries: gradebookEntries,
      classGradebooks,
      bookSectionId,
      viewerRole: 'dosen',
    });
  }, [
    baseCourse,
    rosterLoading,
    courseStudents,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    classGradebooks,
    bookSectionId,
  ]);

  const emptyModeAffectedCount = useMemo(
    () => (classLedger ? countStudentsAffectedByEmptyMode(classLedger.rows, overridesByStudentId) : 0),
    [classLedger, overridesByStudentId]
  );

  const handleEmptyCellModeChange = (next: 'skip' | 'zero') => {
    if (next === emptyCellMode) return;
    setEmptyModeTarget(next);
  };

  const handleConfirmEmptyMode = async () => {
    if (!activeCourse || !emptyModeTarget) return;
    setEmptyModeSaving(true);
    const res = await setEmptyCellMode(activeCourse.id, emptyModeTarget, bookSectionId);
    setEmptyModeSaving(false);
    if (res.ok) {
      pushToast(
        t(emptyModeTarget === 'zero' ? 'penilaian.emptyMode.successZero' : 'penilaian.emptyMode.successSkip'),
        'success'
      );
      setEmptyModeTarget(null);
    } else {
      pushToast(t('penilaian.emptyMode.error'), 'error');
    }
  };

  const kpis = useMemo(() => {
    if (!classLedger) return null;
    return computePenilaianKpis(classLedger.rows, classLedger.columns, overridesByStudentId);
  }, [classLedger, overridesByStudentId]);

  const komponenModel = useMemo(() => {
    if (!activeCourse || !classLedger) return null;
    return buildKomponenModel(activeCourse, classLedger);
  }, [activeCourse, classLedger]);

  // Published status & post-release edit lock (Pre-UAS interim release stays unlocked)
  const publishState = useMemo(
    () => (classLedger ? getCoursePublishState(classLedger.columns) : 'unpublished'),
    [classLedger]
  );
  const isCoursePublished = publishState === 'published';
  const isPreUasPublished = publishState === 'pre_uas';
  const hasAnyPublishedColumns = publishState !== 'unpublished';

  const [unlockedPublishedEdits, setUnlockedPublishedEdits] = useState(false);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const isGradesLocked = isCoursePublished && !unlockedPublishedEdits;

  // Save status & offline queue & conflict handling
  const [saveStatus, setSaveStatus] = useState<SaveStatusKind>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [offlineQueue, setOfflineQueue] = useState<QueuedManualEdit[]>([]);
  const [conflictPrompt, setConflictPrompt] = useState<ConflictPromptState | null>(null);

  useEffect(() => {
    if (isOffline || mockMode === 'offline') {
      setSaveStatus('offline');
    } else if (offlineQueue.length > 0) {
      setSaveStatus('unsaved');
    }
  }, [isOffline, mockMode, offlineQueue.length]);

  const stampSaved = () => {
    setSaveStatus('saved');
    setLastSavedAt(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    );
  };

  // Modals & drawer state
  const [drawerStudentId, setDrawerStudentId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingMainItem, setEditingMainItem] = useState<KomponenMainItem | null>(null);
  const [editingBonusItem, setEditingBonusItem] = useState<KomponenBonusItem | null>(null);
  const [editingColumn, setEditingColumn] = useState<ResolvedGradebookColumn | null>(null);
  const [changeSetsOpen, setChangeSetsOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [publishMode, setPublishMode] = useState<'pre_uas' | 'final'>('pre_uas');
  const [selectedPublishColIds, setSelectedPublishColIds] = useState<Set<string>>(() => new Set());
  // Empty-cell rule: the target mode waits in the confirm dialog until Apply.
  const [emptyModeTarget, setEmptyModeTarget] = useState<'skip' | 'zero' | null>(null);
  const [emptyModeSaving, setEmptyModeSaving] = useState(false);
  const emptyCellMode: 'skip' | 'zero' = activeCourse?.emptyCellMode ?? 'skip';
  const [publishing, setPublishing] = useState(false);
  const [clearConfirmCol, setClearConfirmCol] = useState<ResolvedGradebookColumn | null>(null);
  const [deleteConfirmCol, setDeleteConfirmCol] = useState<ResolvedGradebookColumn | null>(null);
  const [deleteConfirmMainItem, setDeleteConfirmMainItem] = useState<KomponenMainItem | null>(null);
  const [savingColumn, setSavingColumn] = useState(false);
  const [followRpsOpen, setFollowRpsOpen] = useState(false);
  const [applyingPreset, setApplyingPreset] = useState(false);
  const [rpsSyncState, setRpsSyncState] = useState<'synced' | 'saving' | 'error'>('synced');
  const rpsPulseTimerRef = useRef<number | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [focusMoreMenuOpen, setFocusMoreMenuOpen] = useState(false);

  useEffect(() => {
    return () => {
      if (rpsPulseTimerRef.current !== null) {
        window.clearTimeout(rpsPulseTimerRef.current);
      }
    };
  }, []);

  const moreMenuRef = useRef<HTMLDivElement>(null);
  const focusMoreMenuRef = useRef<HTMLDivElement>(null);
  const spreadsheetShellRef = useRef<HTMLDivElement>(null);
  const spreadsheetHandleRef = useRef<PenilaianSpreadsheetHandle>(null);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedInOverlayRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
      if (focusMoreMenuRef.current && !focusMoreMenuRef.current.contains(e.target as Node)) {
        setFocusMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const drawerRow = useMemo(() => {
    if (!drawerStudentId || !classLedger) return null;
    return classLedger.rows.find((r) => r.student.id === drawerStudentId) ?? null;
  }, [drawerStudentId, classLedger]);

  const courseAssignments = useMemo(
    () => (activeCourse ? assignments.filter((a) => a.courseId === activeCourse.id) : []),
    [assignments, activeCourse]
  );

  // Manual score commit with offline queueing & conflict handling
  const executeManualSave = useCallback(
    async (
      col: ResolvedGradebookColumn,
      row: ResolvedStudentRow,
      score: number | null,
      forceOverwrite = false
    ) => {
      if (!activeCourse) return;
      if (isOffline || mockMode === 'offline') {
        const key = `${activeCourse.id}:${col.id}:${row.student.id}`;
        setOfflineQueue((prev) => [
          ...prev.filter((q) => q.key !== key),
          {
            key,
            courseId: activeCourse.id,
            column: col,
            studentId: row.student.id,
            studentName: row.student.name,
            score,
          },
        ]);
        setSaveStatus('offline');
        return;
      }

      if (mockMode === 'conflict' && !forceOverwrite) {
        setConflictPrompt({ column: col, row, attemptedScore: score });
        setSaveStatus('error');
        return;
      }

      setSaveStatus('saving');
      let targetColumnId = col.persistedId ?? col.id;
      if (!col.persistedId) {
        const ensured = await ensurePersistedGradebookColumn(activeCourse.id, col);
        if (!ensured.ok) {
          setSaveStatus('error');
          pushToast(t('penilaian.state.saveFailed', { student: row.student.name }), 'error');
          return;
        }
        targetColumnId = ensured.data.column.id;
      }

      const res = await upsertGradebookEntry(activeCourse.id, targetColumnId, row.student.id, {
        score,
        status: 'normal',
      });

      if (!res.ok) {
        if (res.error.code === 'CONFLICT' && !forceOverwrite) {
          setConflictPrompt({ column: col, row, attemptedScore: score });
          setSaveStatus('error');
          return;
        }
        if (res.error.code === 'OFFLINE') {
          const key = `${activeCourse.id}:${col.id}:${row.student.id}`;
          setOfflineQueue((prev) => [
            ...prev.filter((q) => q.key !== key),
            {
              key,
              courseId: activeCourse.id,
              column: col,
              studentId: row.student.id,
              studentName: row.student.name,
              score,
            },
          ]);
          setSaveStatus('offline');
          return;
        }
        setSaveStatus('error');
        pushToast(t('penilaian.state.saveFailed', { student: row.student.name }), 'error');
        return;
      }

      stampSaved();
    },
    [
      activeCourse,
      isOffline,
      mockMode,
      ensurePersistedGradebookColumn,
      upsertGradebookEntry,
      pushToast,
      t,
    ]
  );

  const flushOfflineQueue = useCallback(async () => {
    if (offlineQueue.length === 0 || isOffline || mockMode === 'offline') return;
    setSaveStatus('saving');
    const remaining: QueuedManualEdit[] = [];
    for (const item of offlineQueue) {
      let colId = item.column.persistedId ?? item.column.id;
      if (!item.column.persistedId) {
        const ensured = await ensurePersistedGradebookColumn(item.courseId, item.column);
        if (!ensured.ok) {
          remaining.push(item);
          continue;
        }
        colId = ensured.data.column.id;
      }
      const res = await upsertGradebookEntry(item.courseId, colId, item.studentId, {
        score: item.score,
        status: 'normal',
      });
      if (!res.ok) remaining.push(item);
    }
    setOfflineQueue(remaining);
    if (remaining.length === 0) {
      stampSaved();
    } else {
      setSaveStatus('error');
    }
  }, [offlineQueue, isOffline, mockMode, ensurePersistedGradebookColumn, upsertGradebookEntry]);

  // ==========================================
  // AUTOMATIC RPS SYNC + COMPONENT OPERATIONS
  // ==========================================
  const runWithRpsPulse = useCallback(async (action: () => Promise<boolean>): Promise<boolean> => {
    if (rpsPulseTimerRef.current !== null) {
      window.clearTimeout(rpsPulseTimerRef.current);
      rpsPulseTimerRef.current = null;
    }
    setRpsSyncState('saving');
    setSaveStatus('saving');
    const startedAt = Date.now();
    const ok = await action();
    const elapsed = Date.now() - startedAt;
    const waitMs = Math.max(0, 600 - elapsed);
    if (waitMs > 0) {
      await new Promise<void>((resolve) => {
        rpsPulseTimerRef.current = window.setTimeout(() => {
          rpsPulseTimerRef.current = null;
          resolve();
        }, waitMs);
      });
    }
    if (ok) {
      setRpsSyncState('synced');
      stampSaved();
    } else {
      setRpsSyncState('error');
      setSaveStatus('error');
    }
    return ok;
  }, []);

  const persistKomponenMutation = useCallback(
    async (
      nextMainItems: readonly KomponenMainItem[],
      nextBonusItems: readonly KomponenBonusItem[],
      extraNewColumns: readonly GradebookComponentSyncColumnInput[] = []
    ): Promise<boolean> => {
      if (!activeCourse) return false;
      const { columns: syncColumns, assessmentComponents } = buildKomponenSyncPayload(
        nextMainItems,
        nextBonusItems,
        activeCourse.assessmentComponents ?? [],
        extraNewColumns
      );

      setSavingColumn(true);
      const ok = await runWithRpsPulse(async () => {
        const res = await syncGradebookComponentsAndRps(activeCourse.id, {
          sectionId: bookSectionId,
          columns: syncColumns,
          assessmentComponents,
        });
        if (!res.ok) {
          pushToast(res.error.message, 'error');
          return false;
        }
        return true;
      });
      setSavingColumn(false);
      return ok;
    },
    [activeCourse, bookSectionId, runWithRpsPulse, syncGradebookComponentsAndRps, pushToast]
  );

  const closeComponentModal = useCallback(() => {
    setAddModalOpen(false);
    setEditingMainItem(null);
    setEditingBonusItem(null);
    setEditingColumn(null);
  }, []);

  const openAddComponentModal = useCallback(() => {
    setEditingMainItem(null);
    setEditingBonusItem(null);
    setEditingColumn(null);
    setAddModalOpen(true);
  }, []);

  const openEditMainItem = useCallback((item: KomponenMainItem) => {
    setEditingBonusItem(null);
    setEditingColumn(null);
    setEditingMainItem(item);
    setAddModalOpen(true);
  }, []);

  const openEditBonusItem = useCallback((item: KomponenBonusItem) => {
    setEditingMainItem(null);
    setEditingColumn(null);
    setEditingBonusItem(item);
    setAddModalOpen(true);
  }, []);

  const openEditColumnSmart = useCallback(
    (col: ResolvedGradebookColumn) => {
      if (komponenModel) {
        const matchedBonus = komponenModel.bonusItems.find((b) => b.column.id === col.id);
        if (matchedBonus) {
          openEditBonusItem(matchedBonus);
          return;
        }
        const matchedStandaloneMain = komponenModel.mainItems.find(
          (m) => !m.isGroup && m.columns.some((c) => c.id === col.id)
        );
        if (matchedStandaloneMain) {
          openEditMainItem(matchedStandaloneMain);
          return;
        }
      }
      setEditingMainItem(null);
      setEditingBonusItem(null);
      setEditingColumn(col);
      setAddModalOpen(true);
    },
    [komponenModel, openEditBonusItem, openEditMainItem]
  );

  const handleUpdateMainWeight = useCallback(
    async (item: KomponenMainItem, nextWeight: number) => {
      if (!komponenModel) return;
      const nextMain = komponenModel.mainItems.map((m) =>
        m.key === item.key ? { ...m, weight: roundWeight(nextWeight) } : m
      );
      await persistKomponenMutation(nextMain, komponenModel.bonusItems);
    },
    [komponenModel, persistKomponenMutation]
  );

  const handleUpdateBonusMax = useCallback(
    async (item: KomponenBonusItem, nextMax: number) => {
      if (!komponenModel) return;
      const nextBonus = komponenModel.bonusItems.map((b) =>
        b.key === item.key ? { ...b, maxBonus: nextMax } : b
      );
      await persistKomponenMutation(komponenModel.mainItems, nextBonus);
    },
    [komponenModel, persistKomponenMutation]
  );

  const handleAutoFillRemaining = useCallback(async () => {
    if (!komponenModel) return;
    const filled = computeAutoFillWeights(komponenModel.mainItems);
    const weightByKey = new Map(filled.map((f) => [f.key, f.weight]));
    const nextMain = komponenModel.mainItems.map((m) => ({
      ...m,
      weight: weightByKey.get(m.key) ?? m.weight,
    }));
    await persistKomponenMutation(nextMain, komponenModel.bonusItems);
  }, [komponenModel, persistKomponenMutation]);

  const handleReorderMainItems = useCallback(
    async (fromKey: string, toKey: string) => {
      if (!komponenModel) return;
      const reordered = reorderMainItems(komponenModel.mainItems, fromKey, toKey);
      await persistKomponenMutation(reordered, komponenModel.bonusItems);
    },
    [komponenModel, persistKomponenMutation]
  );

  const handleReorderGroupSubItems = useCallback(
    async (groupKey: string, fromColId: string, toColId: string) => {
      if (!komponenModel) return;
      const reordered = reorderSubItemsInGroup(
        komponenModel.mainItems,
        groupKey,
        fromColId,
        toColId
      );
      await persistKomponenMutation(reordered, komponenModel.bonusItems);
    },
    [komponenModel, persistKomponenMutation]
  );

  const handleComponentModalSave = useCallback(
    async (payload: ComponentModalSavePayload) => {
      if (!activeCourse || !komponenModel) return;

      if (payload.mode === 'edit') {
        const edited = applyKomponenModalEdit(
          komponenModel.mainItems,
          komponenModel.bonusItems,
          {
            category: payload.category,
            title: payload.title,
            maxPoints: payload.maxPoints,
            weight: payload.weight,
            bonusMax: payload.bonusMax,
            reduceOtherKey: payload.reduceOtherKey,
            reduceOtherBy: payload.reduceOtherBy,
            editingMainItem: payload.editingMainItem,
            editingBonusItem: payload.editingBonusItem,
            editingColumn: payload.editingColumn,
          }
        );

        const ok = await persistKomponenMutation(edited.mainItems, edited.bonusItems);
        if (ok) {
          closeComponentModal();
          pushToast(t('penilaian.addModal.updatedToast', { title: payload.title }), 'success');
        }
        return;
      }

      // Apply optional 100%-cap donor weight deduction for Create mode
      let nextMain = komponenModel.mainItems.map((m) => {
        if (payload.reduceOtherKey && m.key === payload.reduceOtherKey && payload.reduceOtherBy) {
          return {
            ...m,
            weight: Math.max(0, roundWeight(m.weight - payload.reduceOtherBy)),
          };
        }
        return m;
      });
      let nextBonus = [...komponenModel.bonusItems];

      // Create mode: build atomic sync payload with the new component + RPS entry
      if (payload.category === 'bonus') {
        const extraBonus: GradebookComponentSyncColumnInput = {
          persistedId: null,
          title: payload.title,
          kind: 'bonus',
          sourceType: 'manual',
          sourceId: null,
          componentCode: null,
          maxPoints: payload.bonusMax,
          weight: 0,
          bonusMax: payload.bonusMax,
          sortOrder: 0,
          includeInTotal: true,
          published: false,
        };
        const ok = await persistKomponenMutation(nextMain, nextBonus, [extraBonus]);
        if (ok) {
          closeComponentModal();
          pushToast(t('penilaian.addModal.addedToast', { title: payload.title }), 'success');
        }
        return;
      }

      // Create Main Component (manual, assignment, or attendance)
      const kind: GradebookColumnKind =
        payload.source === 'attendance'
          ? 'attendance'
          : payload.source === 'assignment'
          ? 'assignment'
          : 'manual';

      const linkedAsgId = payload.source === 'assignment' ? payload.assignment?.id ?? null : null;
      const existingAsgCol = linkedAsgId
        ? classLedger?.columns.find(
            (c) => c.sourceType === 'assignment' && c.sourceId === linkedAsgId
          ) ?? null
        : null;

      if (linkedAsgId && existingAsgCol) {
        const detached = removeColumnFromKomponenModel(
          nextMain,
          nextBonus,
          existingAsgCol.id,
          existingAsgCol.persistedId
        );
        nextMain = detached.mainItems;
        nextBonus = detached.bonusItems;
      }

      const syntheticItemForRps = [
        ...nextMain,
        {
          title: payload.title,
          componentCode: null,
          weight: roundWeight(payload.weight),
          kind,
          source: payload.source,
        },
      ];
      const { assessmentComponents, codeByIndex } = buildSyncedAssessmentComponents(
        syntheticItemForRps,
        activeCourse.assessmentComponents ?? []
      );
      const newCode = codeByIndex[codeByIndex.length - 1] ?? null;

      const newMainColumn: GradebookComponentSyncColumnInput = {
        persistedId: existingAsgCol?.persistedId ?? null,
        title: payload.title,
        kind,
        sourceType: payload.source,
        sourceId: linkedAsgId,
        componentCode: newCode,
        maxPoints: payload.maxPoints,
        weight: roundWeight(payload.weight),
        bonusMax: 0,
        dueDate:
          existingAsgCol?.dueDate ??
          (payload.source === 'assignment' ? payload.assignment?.dueDate ?? null : null),
        sortOrder: 0,
        includeInTotal: true,
        published: existingAsgCol?.published ?? false,
      };

      const { columns: baseColumns } = buildKomponenSyncPayload(
        nextMain,
        nextBonus,
        activeCourse.assessmentComponents ?? []
      );
      // Insert the new main column right after existing main columns (before bonus columns)
      const mainOnlyCount = baseColumns.filter((c) => c.kind !== 'bonus').length;
      const orderedColumns = [
        ...baseColumns.slice(0, mainOnlyCount),
        newMainColumn,
        ...baseColumns.slice(mainOnlyCount),
      ].map((c, idx) => ({ ...c, sortOrder: (idx + 1) * 10 }));

      // Re-align componentCode on existing main columns with codeByIndex from syntheticItemForRps
      const mainCodeMap = new Map<string, string>();
      nextMain.forEach((m, idx) => {
        if (m.componentCode && codeByIndex[idx]) mainCodeMap.set(m.componentCode, codeByIndex[idx]);
      });
      const syncColumns = orderedColumns.map((c) =>
        c.kind !== 'bonus' && c.componentCode && mainCodeMap.has(c.componentCode)
          ? { ...c, componentCode: mainCodeMap.get(c.componentCode)! }
          : c
      );

      setSavingColumn(true);
      const ok = await runWithRpsPulse(async () => {
        const res = await syncGradebookComponentsAndRps(activeCourse.id, {
          sectionId: bookSectionId,
          columns: syncColumns,
          assessmentComponents,
        });
        if (!res.ok) {
          pushToast(res.error.message, 'error');
          return false;
        }
        return true;
      });
      setSavingColumn(false);
      if (ok) {
        closeComponentModal();
        pushToast(t('penilaian.addModal.addedToast', { title: payload.title }), 'success');
      }
    },
    [
      activeCourse,
      bookSectionId,
      classLedger,
      komponenModel,
      persistKomponenMutation,
      closeComponentModal,
      pushToast,
      t,
      runWithRpsPulse,
      syncGradebookComponentsAndRps,
    ]
  );

  const handleApplyStandardPreset = async () => {
    if (!activeCourse) return;
    setApplyingPreset(true);
    const mainPresets = STANDARD_GRADEBOOK_PRESET.filter((p) => p.kind !== 'bonus');
    const bonusPresets = STANDARD_GRADEBOOK_PRESET.filter((p) => p.kind === 'bonus');
    const { assessmentComponents, codeByIndex } = buildSyncedAssessmentComponents(
      mainPresets.map((p) => ({
        title: p.title,
        componentCode: null,
        weight: p.weight,
        kind: p.kind,
        source: p.sourceType === 'attendance' ? 'attendance' : 'manual',
      })),
      activeCourse.assessmentComponents ?? []
    );

    const syncColumns: GradebookComponentSyncColumnInput[] = [];
    let sortCursor = 10;
    mainPresets.forEach((item, idx) => {
      syncColumns.push({
        persistedId: null,
        title: item.title,
        kind: item.kind,
        sourceType: item.sourceType,
        sourceId: null,
        componentCode: codeByIndex[idx] ?? null,
        maxPoints: item.maxPoints,
        weight: item.weight,
        sortOrder: sortCursor,
        includeInTotal: true,
        published: false,
      });
      sortCursor += 10;
    });
    bonusPresets.forEach((item) => {
      syncColumns.push({
        persistedId: null,
        title: item.title,
        kind: 'bonus',
        sourceType: item.sourceType,
        sourceId: null,
        componentCode: null,
        maxPoints: item.bonusMax ?? item.maxPoints,
        weight: 0,
        bonusMax: item.bonusMax ?? item.maxPoints,
        sortOrder: sortCursor,
        includeInTotal: true,
        published: false,
      });
      sortCursor += 10;
    });

    const ok = await runWithRpsPulse(async () => {
      const res = await syncGradebookComponentsAndRps(activeCourse.id, {
        sectionId: bookSectionId,
        columns: syncColumns,
        assessmentComponents,
      });
      if (!res.ok) {
        pushToast(res.error.message, 'error');
        return false;
      }
      return true;
    });
    setApplyingPreset(false);
    if (ok) {
      pushToast(t('penilaian.komponen.presetApplied'), 'success');
    }
  };

  const handleConfirmClearColumn = async () => {
    if (!activeCourse || !clearConfirmCol || !classLedger) return;
    setSavingColumn(true);
    let colId = clearConfirmCol.persistedId ?? clearConfirmCol.id;
    if (!clearConfirmCol.persistedId) {
      const ensured = await ensurePersistedGradebookColumn(activeCourse.id, clearConfirmCol);
      if (!ensured.ok) {
        setSavingColumn(false);
        pushToast(ensured.error.message, 'error');
        return;
      }
      colId = ensured.data.column.id;
    }
    for (const row of classLedger.rows) {
      const cell = row.cellsByColumnId[clearConfirmCol.id];
      if (cell && (cell.score !== null || cell.status !== 'normal')) {
        await upsertGradebookEntry(activeCourse.id, colId, row.student.id, {
          score: null,
          status: 'normal',
        });
      }
    }
    setSavingColumn(false);
    setClearConfirmCol(null);
    stampSaved();
  };

  const handleConfirmDeleteColumn = async () => {
    if (!activeCourse || !deleteConfirmCol) return;
    const deletedId = deleteConfirmCol.id;
    setSavingColumn(true);
    let colId = deleteConfirmCol.persistedId ?? deleteConfirmCol.id;
    if (!deleteConfirmCol.persistedId) {
      const ensured = await ensurePersistedGradebookColumn(activeCourse.id, deleteConfirmCol);
      if (!ensured.ok) {
        setSavingColumn(false);
        pushToast(ensured.error.message, 'error');
        return;
      }
      colId = ensured.data.column.id;
    }
    const res = await deleteGradebookColumn(activeCourse.id, colId);
    setDeleteConfirmCol(null);
    if (res.ok && komponenModel) {
      // Automatically sync remaining components back to RPS (keeping any un-columned RPS items intact)
      const remaining = removeColumnFromKomponenModel(
        komponenModel.mainItems,
        komponenModel.bonusItems,
        deletedId,
        colId
      );
      await persistKomponenMutation(remaining.mainItems, remaining.bonusItems);
    } else if (!res.ok) {
      setSavingColumn(false);
      pushToast(res.error.message, 'error');
    } else {
      setSavingColumn(false);
      stampSaved();
    }
  };

  const handleConfirmDeleteMainItem = async () => {
    if (!activeCourse || !deleteConfirmMainItem || !komponenModel) return;
    const targetKey = deleteConfirmMainItem.key;
    const remainingMain = komponenModel.mainItems.filter((m) => m.key !== targetKey);
    setDeleteConfirmMainItem(null);
    await persistKomponenMutation(remainingMain, komponenModel.bonusItems);
  };

  const openPublishModal = () => {
    if (!classLedger) return;
    const cols = classLedger.columns;
    const hasUas = cols.some(isUasGradebookColumn);
    const nonUasIds = cols.filter((c) => !isUasGradebookColumn(c)).map((c) => c.id);
    const currentlyPublishedIds = cols.filter((c) => c.published).map((c) => c.id);

    if (publishState === 'published') {
      setPublishMode('final');
      setSelectedPublishColIds(new Set(cols.map((c) => c.id)));
    } else if (hasUas && nonUasIds.length > 0) {
      setPublishMode('pre_uas');
      setSelectedPublishColIds(
        new Set(currentlyPublishedIds.length > 0 ? currentlyPublishedIds : nonUasIds)
      );
    } else {
      setPublishMode('final');
      setSelectedPublishColIds(new Set(cols.map((c) => c.id)));
    }
    setPublishConfirmOpen(true);
  };

  // Publish course columns (either Pre-UAS selective release or Final all-column release)
  const handleConfirmPublish = async () => {
    if (!activeCourse || !classLedger) return;
    const wasPublishedBefore = classLedger.columns.some((c) => c.published);
    const targetIds =
      publishMode === 'final'
        ? new Set(classLedger.columns.map((c) => c.id))
        : selectedPublishColIds;

    setPublishing(true);
    let publishedColsCount = 0;
    for (const col of classLedger.columns) {
      const desiredPublished = targetIds.has(col.id);
      if (desiredPublished) publishedColsCount += 1;
      if (col.persistedId && col.published === desiredPublished) continue;
      if (!col.persistedId && !desiredPublished) continue;
      let colId = col.persistedId ?? col.id;
      if (!col.persistedId) {
        const ensured = await ensurePersistedGradebookColumn(activeCourse.id, col);
        if (!ensured.ok) continue;
        colId = ensured.data.column.id;
      }
      await updateGradebookColumn(activeCourse.id, colId, { published: desiredPublished });
    }
    setPublishing(false);
    setPublishConfirmOpen(false);
    setUnlockedPublishedEdits(false);
    const studentCount = classLedger.rows.length;
    pushToast(
      publishMode === 'pre_uas'
        ? t('penilaian.release.preUasToast', {
            count: studentCount,
            cols: publishedColsCount,
          })
        : wasPublishedBefore
          ? t('notifications.lecturerToast.releasedWithAlready', {
              count: studentCount,
              already: studentCount,
            })
          : t('notifications.lecturerToast.released', { count: studentCount }),
      'success'
    );
    stampSaved();
  };

  // Multi-format Export (.xlsx and .csv) with 4 presets
  const handleExportRequest = async (req: GradebookExportRequest) => {
    if (!activeCourse || !classLedger) return;
    setExportingCsv(true);
    try {
      const model = buildGradebookExportModel(classLedger, {
        preset: req.preset,
        section: req.section,
        overridesByStudentId,
        includeOverrides: req.includeOverrides,
        templatePrefill: req.templatePrefill,
        locale: exportLocale,
      });
      const classSuffix =
        req.section === 'all'
          ? null
          : req.section === 'unassigned'
            ? t('penilaian.classUnassigned')
            : sections.find((s) => s.id === req.section)?.name ?? req.section;
      const filename = buildExportFilename(
        activeCourse.code,
        req.preset,
        req.format,
        classSuffix
      );
      await downloadGradebookExport(model, {
        format: req.format,
        delimiter: req.delimiter,
        includeBom: true,
        filename,
      });
      setExportModalOpen(false);
      pushToast(t('gradebook.export.downloadedToast', { filename }), 'success');
    } catch {
      pushToast(t('gradebook.export.failedToast'), 'error');
    } finally {
      setExportingCsv(false);
    }
  };

  // One-click Import Template download from Import Wizard Step 1
  const handleDownloadImportTemplate = async () => {
    if (!activeCourse || !classLedger) return;
    const model = buildGradebookExportModel(classLedger, {
      preset: 'template',
      section: selectedSection,
      templatePrefill: false,
      locale: exportLocale,
    });
    const classSuffix =
      selectedSection === 'all'
        ? null
        : selectedSection === 'unassigned'
          ? t('penilaian.classUnassigned')
          : sections.find((s) => s.id === selectedSection)?.name ?? selectedSection;
    const filename = buildExportFilename(activeCourse.code, 'template', 'xlsx', classSuffix);
    await downloadGradebookExport(model, {
      format: 'xlsx',
      filename,
    });
    pushToast(t('gradebook.export.downloadedToast', { filename }), 'success');
  };

  // Batch commit approved spreadsheet import via existing GradebookApi methods
  const handleCommitImport = async (
    plan: GradebookImportPlan,
    options: {
      unlockConfirmed: boolean;
      onProgress: (p: GradebookImportApplyProgress) => void;
    }
  ): Promise<GradebookImportApplyResult> => {
    if (!activeCourse || !classLedger) {
      return { createdColumns: 0, savedEntries: 0, failedEntries: 0 };
    }
    if (options.unlockConfirmed && isGradesLocked) {
      setUnlockedPublishedEdits(true);
    }

    setSaveStatus('saving');
    const totalOps = plan.summary.columnsToCreate + plan.summary.totalWrites;
    let completed = 0;
    let createdColumns = 0;
    let savedEntries = 0;
    let failedEntries = 0;

    // Resolve persisted column IDs for both newly created and existing mapped manual columns
    const resolvedColumnIdByColIndex = new Map<number, string>();
    const ledgerColById = new Map(classLedger.columns.map((c) => [c.id, c]));

    for (const mapping of plan.activeMappings) {
      if (mapping.action === 'create') {
        options.onProgress({ completed, total: totalOps, phase: 'columns' });
        const created = await createOrUpsertGradebookColumn(activeCourse.id, {
          sectionId: bookSectionId,
          title: mapping.newTitle.trim(),
          kind: 'manual',
          sourceType: 'manual',
          componentCode: mapping.newComponentCode,
          maxPoints: mapping.newMaxPoints,
          weight: mapping.newWeight,
          includeInTotal: true,
          published: false,
        });
        completed += 1;
        if (created.ok) {
          createdColumns += 1;
          resolvedColumnIdByColIndex.set(mapping.colIndex, created.data.column.id);
        }
        options.onProgress({ completed, total: totalOps, phase: 'columns' });
      } else if (mapping.action === 'map' && mapping.targetColumnId) {
        const existing = ledgerColById.get(mapping.targetColumnId);
        if (!existing) continue;
        if (existing.persistedId) {
          resolvedColumnIdByColIndex.set(mapping.colIndex, existing.persistedId);
        } else {
          const ensured = await ensurePersistedGradebookColumn(activeCourse.id, existing);
          if (ensured.ok) {
            resolvedColumnIdByColIndex.set(mapping.colIndex, ensured.data.column.id);
          }
        }
      }
    }

    // Commit valid create & overwrite cells
    for (const row of plan.rows) {
      if (!row.matchedRow || row.isDuplicate) continue;
      for (const cell of row.cells) {
        if (cell.operation !== 'create' && cell.operation !== 'overwrite') continue;
        options.onProgress({ completed, total: totalOps, phase: 'entries' });
        const targetColId = resolvedColumnIdByColIndex.get(cell.colIndex);
        if (!targetColId) {
          failedEntries += 1;
          completed += 1;
          options.onProgress({ completed, total: totalOps, phase: 'entries' });
          continue;
        }
        const res = await upsertGradebookEntry(
          activeCourse.id,
          targetColId,
          row.matchedRow.student.id,
          {
            score: cell.nextScore,
            status: cell.nextStatus,
          }
        );
        if (res.ok) {
          savedEntries += 1;
        } else {
          failedEntries += 1;
        }
        completed += 1;
        options.onProgress({ completed, total: totalOps, phase: 'entries' });
      }
    }

    if (failedEntries === 0) {
      stampSaved();
      pushToast(
        t('penilaian.import.appliedToast', {
          entries: savedEntries,
          columns: createdColumns,
        }),
        'success'
      );
    } else {
      setSaveStatus('error');
      pushToast(
        t('penilaian.import.partialToast', {
          saved: savedEntries,
          failed: failedEntries,
        }),
        'error'
      );
    }

    return { createdColumns, savedEntries, failedEntries };
  };

  // Student final grade override handlers
  const handleSaveOverride = async (studentId: string, score: number, note: string) => {
    if (!activeCourse) return;
    setSavingOverride(true);
    const res = await getApi().gradebook.setFinalGradeOverride(activeCourse.id, studentId, {
      score,
      note,
    });
    setSavingOverride(false);
    if (res.ok) {
      setOverrides((prev) => [
        ...prev.filter((o) => o.studentId !== studentId),
        res.data.override,
      ]);
      const studentName =
        classLedger?.rows.find((r) => r.student.id === studentId)?.student.name ?? '';
      pushToast(t('penilaian.drawer.overrideSaved', { name: studentName }), 'success');
      stampSaved();
    } else {
      pushToast(res.error.message, 'error');
    }
  };

  const handleClearOverride = async (studentId: string) => {
    if (!activeCourse) return;
    setSavingOverride(true);
    const res = await getApi().gradebook.clearFinalGradeOverride(activeCourse.id, studentId);
    setSavingOverride(false);
    if (res.ok) {
      setOverrides((prev) => prev.filter((o) => o.studentId !== studentId));
      const studentName =
        classLedger?.rows.find((r) => r.student.id === studentId)?.student.name ?? '';
      pushToast(t('penilaian.drawer.overrideCleared', { name: studentName }), 'info');
      stampSaved();
    } else {
      pushToast(res.error.message, 'error');
    }
  };

  const activeClassScopeLabel = useMemo(() => {
    if (selectedSection === 'all') return t('penilaian.classAll');
    if (selectedSection === 'unassigned') return t('penilaian.classUnassigned');
    return sections.find((s) => s.id === selectedSection)?.name ?? selectedSection;
  }, [selectedSection, sections, t]);

  const bookLabel = activeCourse
    ? [`${activeCourse.code} ${activeCourse.title}`, selectedSection !== 'all' ? activeClassScopeLabel : '']
        .filter(Boolean)
        .join(' · ')
    : '';

  const handleFollowRps = async () => {
    if (!activeCourse) return;
    setSavingColumn(true);
    const res = await syncGradebookWithRps(activeCourse.id, bookSectionId);
    setSavingColumn(false);
    if (res.ok) setFollowRpsOpen(false);
  };

  const showSkeleton = (loadingOverrides || rosterLoading) && !classLedger;

  const hasWorkspaceOverlayOpen = Boolean(
    drawerStudentId ||
      exportModalOpen ||
      importModalOpen ||
      addModalOpen ||
      changeSetsOpen ||
      publishConfirmOpen ||
      unlockModalOpen ||
      clearConfirmCol ||
      deleteConfirmCol ||
      deleteConfirmMainItem ||
      conflictPrompt
  );

  const canShowSpreadsheet = Boolean(
    activeCourse &&
      mockMode !== 'error' &&
      !loadError &&
      !showSkeleton &&
      classLedger &&
      activeTab === 'nilai' &&
      classLedger.rows.length > 0 &&
      classLedger.columns.length > 0
  );
  const effectiveExpanded = isExpanded && canShowSpreadsheet;

  const currentPenilaianReturnTo = useMemo(() => {
    if (!activeCourse) return undefined;
    if (isEmbedded) {
      return routeToPath({ view: 'course', courseId: activeCourse.id, tab: 'nilai' });
    }
    return routeToPath({
      view: 'penilaian',
      courseId: activeCourse.id,
      ...(selectedSection !== 'all' ? { sectionId: selectedSection } : {}),
      tab: activeTab,
      ...(activeTab === 'nilai' && effectiveExpanded ? { expanded: true } : {}),
    });
  }, [activeCourse, isEmbedded, selectedSection, activeTab, effectiveExpanded]);

  const buildSubmissionRoute = useCallback(
    (assignmentId: string, submissionId: string): ActiveRoute => ({
      view: 'tugas',
      tab: 'perlu_dinilai',
      ...(activeCourse ? { courseId: activeCourse.id } : {}),
      assignmentId,
      submissionId,
      ...(currentPenilaianReturnTo ? { returnTo: currentPenilaianReturnTo } : {}),
    }),
    [activeCourse, currentPenilaianReturnTo]
  );

  const getSubmissionHref = useCallback(
    (assignmentId: string, submissionId: string): string =>
      routeToPath(buildSubmissionRoute(assignmentId, submissionId)),
    [buildSubmissionRoute]
  );

  const handleOpenSubmission = useCallback(
    (assignmentId: string, submissionId: string) => {
      if (activeCourse) saveLastPenilaianCourseId(activeCourse.id);
      navigate(buildSubmissionRoute(assignmentId, submissionId));
    },
    [activeCourse, buildSubmissionRoute, navigate]
  );

  const buildLiveAttemptRoute = useCallback(
    (sessionId: string, studentId: string): Extract<ActiveRoute, { view: 'live_grading' }> | undefined => {
      if (!activeCourse) return undefined;
      return liveGradingRoute(activeCourse.id, sessionId, {
        studentId,
        returnTo: currentPenilaianReturnTo,
      });
    },
    [activeCourse, currentPenilaianReturnTo]
  );

  const getLiveAttemptHref = useCallback((sessionId: string, studentId: string) => {
    const target = buildLiveAttemptRoute(sessionId, studentId);
    return target ? routeToPath(target) : undefined;
  }, [buildLiveAttemptRoute]);

  const handleOpenLiveAttempt = useCallback((sessionId: string, studentId: string) => {
    const target = buildLiveAttemptRoute(sessionId, studentId);
    if (!target?.courseId) return;
    saveLastPenilaianCourseId(target.courseId);
    navigate(target);
  }, [buildLiveAttemptRoute, navigate]);

  // Smooth 150ms fade/scale entry (respects prefers-reduced-motion via Tailwind motion-reduce)
  const [focusSettled, setFocusSettled] = useState<boolean>(effectiveExpanded);
  useEffect(() => {
    if (!effectiveExpanded) {
      setFocusSettled(false);
      setFocusMoreMenuOpen(false);
      return;
    }
    const raf = window.requestAnimationFrame(() => setFocusSettled(true));
    return () => window.cancelAnimationFrame(raf);
  }, [effectiveExpanded]);

  // Lock body scroll while focus mode overlay is active and restore on exit/unmount
  useEffect(() => {
    if (!effectiveExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [effectiveExpanded]);

  // Focus transfer on entering/leaving focus mode (never discards active inline edit)
  const wasExpandedRef = useRef<boolean>(effectiveExpanded);
  useEffect(() => {
    const prev = wasExpandedRef.current;
    wasExpandedRef.current = effectiveExpanded;
    if (prev === effectiveExpanded) return;
    if (effectiveExpanded) {
      const raf = window.requestAnimationFrame(() => {
        spreadsheetHandleRef.current?.focusGridCell();
      });
      return () => window.cancelAnimationFrame(raf);
    } else {
      const raf = window.requestAnimationFrame(() => {
        expandButtonRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [effectiveExpanded]);

  // Track last focused element inside focus overlay and restore focus when higher modals/drawers close
  useEffect(() => {
    if (!effectiveExpanded || hasWorkspaceOverlayOpen) return;
    const shell = spreadsheetShellRef.current;
    if (!shell) return;
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && shell.contains(target)) {
        lastFocusedInOverlayRef.current = target;
      }
    };
    shell.addEventListener('focusin', onFocusIn);
    return () => shell.removeEventListener('focusin', onFocusIn);
  }, [effectiveExpanded, hasWorkspaceOverlayOpen]);

  const prevOverlayOpenRef = useRef<boolean>(hasWorkspaceOverlayOpen);
  useEffect(() => {
    const wasOpen = prevOverlayOpenRef.current;
    prevOverlayOpenRef.current = hasWorkspaceOverlayOpen;
    if (wasOpen && !hasWorkspaceOverlayOpen && effectiveExpanded) {
      const raf = window.requestAnimationFrame(() => {
        const prevEl = lastFocusedInOverlayRef.current;
        if (
          prevEl &&
          spreadsheetShellRef.current?.contains(prevEl) &&
          document.body.contains(prevEl)
        ) {
          prevEl.focus({ preventScroll: true });
        } else {
          spreadsheetHandleRef.current?.focusGridCell();
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [hasWorkspaceOverlayOpen, effectiveExpanded]);

  // Coordinated Esc precedence & Tab focus trap while focus mode is active
  useEffect(() => {
    if (!effectiveExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || hasWorkspaceOverlayOpen) return;
        if (focusMoreMenuOpen) {
          e.preventDefault();
          setFocusMoreMenuOpen(false);
          return;
        }
        if (spreadsheetHandleRef.current?.hasActiveEditorOrPopover()) {
          if (spreadsheetHandleRef.current.closeActivePopover()) {
            e.preventDefault();
          }
          return;
        }
        e.preventDefault();
        setExpandedMode(false);
        return;
      }

      if (e.key === 'Tab' && !hasWorkspaceOverlayOpen && !e.defaultPrevented) {
        const shell = spreadsheetShellRef.current;
        if (!shell) return;
        const focusables = Array.from(
          shell.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (!active || !shell.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveExpanded, hasWorkspaceOverlayOpen, focusMoreMenuOpen, setExpandedMode]);

  // ==========================================
  // STATE VIEWS: Error, No Courses, Loading Skeleton
  // ==========================================
  if (mockMode === 'error' || loadError) {
    return (
      <div className={isEmbedded ? '' : 'max-w-[1600px] mx-auto px-5 sm:px-8 pt-4'}>
        <div className="rounded-2xl border border-[var(--semantic-danger)]/35 bg-[var(--bg-surface)] p-8 text-center space-y-3 max-w-lg mx-auto my-10">
          <AlertTriangle className="w-8 h-8 text-[var(--semantic-danger)] mx-auto" />
          <h2 className="text-base font-bold text-[var(--text-ink)]">
            {t('penilaian.state.errorTitle')}
          </h2>
          <p className="text-xs text-[var(--text-ink-2)]">
            {loadError || t('penilaian.state.errorBody')}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              void refreshWorkspace();
              void loadOverrides();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('penilaian.state.retryBtn')}
          </button>
        </div>
      </div>
    );
  }

  if (!activeCourse) {
    return (
      <div className={isEmbedded ? '' : 'max-w-[1600px] mx-auto px-5 sm:px-8 pt-4'}>
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center space-y-3 max-w-lg mx-auto my-10">
          <div className="w-12 h-12 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" />
          </div>
          <h1 className="text-base font-bold text-[var(--text-ink)]">
            {t('penilaian.state.noCoursesTitle')}
          </h1>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
            {t('penilaian.state.noCoursesBody')}
          </p>
          <button
            type="button"
            onClick={() => navigate({ view: 'kelas' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('penilaian.state.createCourseBtn')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        isEmbedded
          ? 'space-y-4'
          : 'w-full max-w-[1600px] mx-auto px-5 sm:px-8 pt-3 space-y-4'
      }
    >
      {/* 1. HEADER ROW */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-ink)]">
              {t('penilaian.title')}
            </h1>
            {/* Quiet automatic RPS sync status pill */}
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium transition-colors ${
                rpsSyncState === 'saving'
                  ? 'border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                  : rpsSyncState === 'error'
                  ? 'border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  rpsSyncState === 'saving'
                    ? 'bg-[var(--semantic-warning)] animate-pulse'
                    : rpsSyncState === 'error'
                    ? 'bg-[var(--semantic-danger)]'
                    : weightsDifferFromRps
                    ? 'bg-[var(--semantic-info)]'
                    : 'bg-[var(--semantic-success)]'
                }`}
                aria-hidden="true"
              />
              {rpsSyncState === 'saving'
                ? t(bookSectionId ? 'penilaian.rpsSync.savingClass' : 'penilaian.rpsSync.saving')
                : rpsSyncState === 'error'
                ? t(bookSectionId ? 'penilaian.rpsSync.errorClass' : 'penilaian.rpsSync.error')
                : t(weightsDifferFromRps ? 'penilaian.rpsSync.differs' : 'penilaian.rpsSync.synced')}
            </span>
            {weightsDifferFromRps && (
              <button
                type="button"
                onClick={() => setFollowRpsOpen(true)}
                className="text-[11px] font-medium text-[var(--brand-text)] hover:underline"
              >
                {t('penilaian.rpsSync.follow')}
              </button>
            )}
            {isEmbedded && (
              <button
                type="button"
                onClick={() =>
                  navigate({
                    view: 'penilaian',
                    courseId: activeCourse.id,
                    ...(selectedSection !== 'all' ? { sectionId: selectedSection } : {}),
                    tab: activeTab,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:border-[var(--brand-action)]"
              >
                {t('penilaian.action.openStandalone')}
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>
          <p className="text-xs text-[var(--text-ink-3)]">{t('penilaian.subtitle')}</p>
        </div>

        {/* Right Header Controls: Course Picker, Import, Export, Add Grade, More */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!isEmbedded && (
            <Select
              aria-label={t('penilaian.coursePickerLabel')}
              value={activeCourse.id}
              onChange={(e) => handleCourseChange(e.target.value)}
              className="max-w-xs px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </Select>
          )}

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)]"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
            {t('penilaian.action.import')}
          </button>

          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)]"
          >
            <Download className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
            {t('penilaian.action.export')}
          </button>

          <button
            type="button"
            onClick={openAddComponentModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)]"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('penilaian.action.addGrade')}
          </button>

          {/* Compact More menu (Change sets) */}
          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              aria-label={t('penilaian.action.more')}
              aria-expanded={moreMenuOpen}
              className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)]"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            <AnimatedPopover
              open={moreMenuOpen}
              placement="bottom-right"
              role="menu"
              ariaLabel={t('penilaian.action.more')}
              className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 py-1 text-xs"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setChangeSetsOpen(true);
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
              >
                <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                <span>{t('penilaian.action.changeSets')}</span>
              </button>
            </AnimatedPopover>
          </div>
        </div>
      </header>

      {/* OFFLINE QUEUE BANNER */}
      {(isOffline || mockMode === 'offline' || offlineQueue.length > 0) && (
        <div
          role="status"
          className="rounded-xl border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--semantic-warning)]"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span className="font-medium">
              {t('penilaian.state.offlineBanner', { count: offlineQueue.length })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void flushOfflineQueue()}
            className="px-3 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 font-semibold hover:opacity-90"
          >
            {t('penilaian.state.syncNowBtn')}
          </button>
        </div>
      )}

      {/* 2. FIVE SMALL KPI CARDS */}
      {kpis && (
        <section
          aria-label="Grade book summary metrics"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
        >
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3">
            <span className="text-[11px] font-medium text-[var(--text-ink-3)] block">
              {t('penilaian.kpi.students')}
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-[var(--text-ink)] mt-0.5">
              {kpis.studentCount}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3">
            <span className="text-[11px] font-medium text-[var(--text-ink-3)] block">
              {t('penilaian.kpi.average')}
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-[var(--text-ink)] mt-0.5">
              {kpis.averagePct !== null ? kpis.averagePct.toFixed(1) : '-'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3">
            <span className="text-[11px] font-medium text-[var(--text-ink-3)] block">
              {t('penilaian.kpi.highest')}
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-[var(--semantic-success)] mt-0.5">
              {kpis.highestPct !== null ? kpis.highestPct.toFixed(1) : '-'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3">
            <span className="text-[11px] font-medium text-[var(--text-ink-3)] block">
              {t('penilaian.kpi.lowest')}
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-[var(--semantic-warning)] mt-0.5">
              {kpis.lowestPct !== null ? kpis.lowestPct.toFixed(1) : '-'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3">
            <span className="text-[11px] font-medium text-[var(--text-ink-3)] block">
              {t('penilaian.kpi.incomplete')}
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-[var(--brand-text)] mt-0.5">
              {kpis.incompleteCount}
            </p>
          </div>
        </section>
      )}

      {/* 3. TABS + 4. RELEASE STATUS LINE */}
      <div className="space-y-2.5">
        <div className="border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <nav aria-label={t('penilaian.title')} className="flex items-center gap-1">
            {(['nilai', 'komponen', 'analitik'] as PenilaianTab[]).map((tabId) => {
              const active = activeTab === tabId;
              const showIncompleteWeightPill =
                tabId === 'komponen' &&
                komponenModel &&
                komponenModel.mainItems.length > 0 &&
                !komponenModel.isBalanced;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => handleTabChange(tabId)}
                  aria-current={active ? 'page' : undefined}
                  className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'border-[var(--brand-action)] text-[var(--brand-text)]'
                      : 'border-transparent text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <span>{t(`penilaian.tab.${tabId}`)}</span>
                  {showIncompleteWeightPill && komponenModel && (
                    <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-semibold">
                      {formatWeightNumber(komponenModel.totalMainWeightPct)}%
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pb-2 flex flex-wrap items-center gap-3">
            <ClassScopeControl
              sections={gradedClasses}
              counts={sectionCounts}
              value={selectedSection}
              onChange={handleSectionChange}
              ready={sectionsReady}
            />
            <SaveStatus
              status={saveStatus}
              pendingCount={offlineQueue.length}
              lastSavedAt={lastSavedAt}
              onRetry={() => void flushOfflineQueue()}
            />
          </div>
        </div>

        {/* Status line under tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-1">
          <div className="flex flex-wrap items-center gap-2">
            {isCoursePublished ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 text-xs font-semibold text-[var(--semantic-success)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('penilaian.release.publishedBadge')}
              </span>
            ) : isPreUasPublished ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--semantic-info-tint)] border border-[var(--semantic-info)]/30 text-xs font-semibold text-[var(--semantic-info)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('penilaian.release.preUasBadge')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-3)]">
                {t('penilaian.release.unpublishedBadge')}
              </span>
            )}

            {isGradesLocked && (
              <button
                type="button"
                onClick={() => setUnlockModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] text-xs font-semibold text-[var(--semantic-warning)] hover:opacity-90"
              >
                <Lock className="w-3 h-3" />
                {t('penilaian.release.unlockBtn')}
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!classLedger || classLedger.rows.length === 0 || publishing}
            onClick={openPublishModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {hasAnyPublishedColumns
              ? t('penilaian.release.republishBtn')
              : t('penilaian.release.publishBtn')}
          </button>
        </div>
      </div>

      {/* TAB BODY */}
      {showSkeleton ? (
        <LogoLoader embedded label={t('states.loading.penilaian')} minHeightClass="min-h-[320px]" />
      ) : !classLedger ? null : activeTab === 'nilai' ? (
        classLedger.rows.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center space-y-2.5">
            <Users className="w-7 h-7 text-[var(--text-ink-3)] mx-auto" />
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('penilaian.state.noStudentsTitle')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] max-w-md mx-auto">
              {t('penilaian.state.noStudentsBody')}
            </p>
          </div>
        ) : classLedger.columns.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('penilaian.komponen.emptyTitle')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] max-w-md mx-auto">
              {t('penilaian.komponen.emptyBody')}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={applyingPreset}
                onClick={() => void handleApplyStandardPreset()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {t('penilaian.komponen.presetBtn')}
              </button>
              <button
                type="button"
                onClick={openAddComponentModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('penilaian.action.addGrade')}
              </button>
            </div>
          </div>
        ) : (
          <div
            ref={spreadsheetShellRef}
            role={effectiveExpanded ? 'dialog' : undefined}
            aria-modal={effectiveExpanded ? true : undefined}
            aria-label={
              effectiveExpanded
                ? t('penilaian.expand.dialogAria', {
                    course: bookLabel,
                    classScope: activeClassScopeLabel,
                  })
                : undefined
            }
            className={
              effectiveExpanded
                ? `fixed inset-0 top-[var(--impersonation-bar-h)] z-40 bg-[var(--bg-canvas)] flex flex-col overflow-hidden transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none ${
                    focusSettled ? 'opacity-100' : 'opacity-0 scale-[0.992]'
                  }`
                : 'relative'
            }
          >
            {/* Focus-mode compact 48px top bar */}
            {effectiveExpanded && (
              <div className="h-12 shrink-0 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
                  <span className="font-mono text-xs font-semibold text-[var(--brand-text)] shrink-0">
                    {activeCourse.code}
                  </span>
                  <span className="text-xs font-semibold text-[var(--text-ink)] truncate max-w-[200px] xl:max-w-[260px]">
                    {activeCourse.title}
                  </span>
                  <ClassScopeControl
                    compact
                    sections={gradedClasses}
                    counts={sectionCounts}
                    value={selectedSection}
                    onChange={handleSectionChange}
                    ready={sectionsReady}
                  />

                  {isCoursePublished ? (
                    <span className="shrink-0 hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 text-[11px] font-semibold text-[var(--semantic-success)]">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      {t('penilaian.release.publishedBadge')}
                    </span>
                  ) : isPreUasPublished ? (
                    <span className="shrink-0 hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--semantic-info-tint)] border border-[var(--semantic-info)]/30 text-[11px] font-semibold text-[var(--semantic-info)]">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      {t('penilaian.release.preUasBadge')}
                    </span>
                  ) : null}

                  {isGradesLocked && (
                    <button
                      type="button"
                      onClick={() => setUnlockModalOpen(true)}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] text-[11px] font-semibold text-[var(--semantic-warning)] hover:opacity-90"
                    >
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      {t('penilaian.release.unlockBtn')}
                    </button>
                  )}

                  {kpis && (
                    <>
                      <span
                        className="hidden lg:block h-4 w-px bg-[var(--border-subtle)] shrink-0"
                        aria-hidden="true"
                      />
                      <span className="hidden lg:block truncate text-xs text-[var(--text-ink-2)] font-mono tabular-nums">
                        {t('penilaian.expand.kpiSummary', {
                          count: kpis.studentCount,
                          avg: kpis.averagePct !== null ? kpis.averagePct.toFixed(1) : '-',
                          highest: kpis.highestPct !== null ? kpis.highestPct.toFixed(1) : '-',
                          lowest: kpis.lowestPct !== null ? kpis.lowestPct.toFixed(1) : '-',
                          incomplete: kpis.incompleteCount,
                        })}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <SaveStatus
                    status={saveStatus}
                    pendingCount={offlineQueue.length}
                    lastSavedAt={lastSavedAt}
                    onRetry={() => void flushOfflineQueue()}
                  />

                  {/* Compact "..." menu for secondary & publish actions */}
                  <div className="relative" ref={focusMoreMenuRef}>
                    <button
                      type="button"
                      onClick={() => setFocusMoreMenuOpen((v) => !v)}
                      aria-label={t('penilaian.expand.moreActionsAria')}
                      aria-expanded={focusMoreMenuOpen}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)]"
                    >
                      <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <AnimatedPopover
                      open={focusMoreMenuOpen}
                      placement="bottom-right"
                      role="menu"
                      ariaLabel={t('penilaian.expand.moreActionsAria')}
                      className="absolute right-0 mt-1.5 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-50 py-1 text-xs"
                    >
                        <button
                          type="button"
                          disabled={!classLedger || classLedger.rows.length === 0 || publishing}
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            openPublishModal();
                          }}
                          className="w-full px-3 py-2 text-left text-[var(--brand-text)] font-semibold hover:bg-[var(--bg-surface-2)] flex items-center gap-2 disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {hasAnyPublishedColumns
                              ? t('penilaian.release.republishBtn')
                              : t('penilaian.release.publishBtn')}
                          </span>
                        </button>
                        <div className="my-1 border-t border-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            openAddComponentModal();
                          }}
                          className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                        >
                          <Plus className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                          <span>{t('penilaian.action.addGrade')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            setImportModalOpen(true);
                          }}
                          className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                        >
                          <Upload className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                          <span>{t('penilaian.action.import')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            setExportModalOpen(true);
                          }}
                          className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                        >
                          <Download className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                          <span>{t('penilaian.action.export')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            setChangeSetsOpen(true);
                          }}
                          className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                        >
                          <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                          <span>{t('penilaian.action.changeSets')}</span>
                        </button>
                    </AnimatedPopover>
                  </div>

                  {/* Exit focus mode button */}
                  <button
                    type="button"
                    onClick={() => setExpandedMode(false)}
                    aria-label={t('penilaian.toolbar.exitExpandBtn')}
                    title={t('penilaian.toolbar.exitExpandBtn')}
                    className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)] hover:border-[var(--border-strong)]"
                  >
                    <Minimize2 className="w-3.5 h-3.5 text-[var(--text-ink-2)]" aria-hidden="true" />
                    <span>{t('penilaian.expand.exitLabel')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Offline banner stays visible inside focus mode */}
            {effectiveExpanded &&
              (isOffline || mockMode === 'offline' || offlineQueue.length > 0) && (
                <div className="px-3 pt-2.5 shrink-0">
                  <div
                    role="status"
                    className="rounded-xl border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--semantic-warning)]"
                  >
                    <div className="flex items-center gap-2">
                      <WifiOff className="w-4 h-4 shrink-0" />
                      <span className="font-medium">
                        {t('penilaian.state.offlineBanner', { count: offlineQueue.length })}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void flushOfflineQueue()}
                      className="px-3 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 font-semibold hover:opacity-90"
                    >
                      {t('penilaian.state.syncNowBtn')}
                    </button>
                  </div>
                </div>
              )}

            <PenilaianSpreadsheet
              key="penilaian-spreadsheet"
              ref={spreadsheetHandleRef}
              course={activeCourse}
              lecturerId={lecturerId}
              rows={classLedger.rows}
              columns={classLedger.columns}
              sections={gradedClasses}
              overridesByStudentId={overridesByStudentId}
              isGradesLocked={isGradesLocked}
              isExpanded={effectiveExpanded}
              onToggleExpanded={handleToggleExpanded}
              expandButtonRef={expandButtonRef}
              onRequestUnlock={() => setUnlockModalOpen(true)}
              onCommitManualScore={(col, row, score) => executeManualSave(col, row, score)}
              onSelectStudentRow={(row) => setDrawerStudentId(row.student.id)}
              onEditColumn={openEditColumnSmart}
              onFillFromAssignment={(col) => {
                if (col.sourceType === 'assignment' && col.sourceId) {
                  navigate({
                    view: 'assignment',
                    courseId: activeCourse.id,
                    assignmentId: col.sourceId,
                  });
                } else {
                  openAddComponentModal();
                }
              }}
              onRequestClearColumn={(col) => setClearConfirmCol(col)}
              onRequestDeleteColumn={(col) => setDeleteConfirmCol(col)}
              emptyCellMode={emptyCellMode}
              onEmptyCellModeChange={handleEmptyCellModeChange}
              zeroFillColumnIds={classLedger.zeroFillColumnIds}
              onOpenAssignment={(assignmentId) =>
                navigate({ view: 'assignment', courseId: activeCourse.id, assignmentId })
              }
              onOpenSubmission={handleOpenSubmission}
              getSubmissionHref={getSubmissionHref}
              onOpenLiveAttempt={handleOpenLiveAttempt}
              getLiveAttemptHref={getLiveAttemptHref}
              onReorderMainItems={handleReorderMainItems}
              onReorderGroupSubItems={handleReorderGroupSubItems}
            />
          </div>
        )
      ) : activeTab === 'komponen' ? (
        <PenilaianKomponenTab
          course={activeCourse}
          ledger={classLedger}
          applyingPreset={applyingPreset}
          savingComponents={savingColumn}
          onOpenAddModal={openAddComponentModal}
          onApplyStandardPreset={handleApplyStandardPreset}
          onUpdateMainWeight={handleUpdateMainWeight}
          onUpdateBonusMax={handleUpdateBonusMax}
          onAutoFillRemaining={handleAutoFillRemaining}
          onReorderMainItems={handleReorderMainItems}
          onReorderGroupSubItems={handleReorderGroupSubItems}
          onEditMainItem={openEditMainItem}
          onEditBonusItem={openEditBonusItem}
          onEditColumn={openEditColumnSmart}
          onRequestDeleteColumn={(col) => setDeleteConfirmCol(col)}
          onRequestDeleteMainItem={(item) => setDeleteConfirmMainItem(item)}
        />
      ) : (
        <PenilaianAnalitikTab
          rows={classLedger.rows}
          columns={classLedger.columns}
          overridesByStudentId={overridesByStudentId}
          onSelectStudent={(row) => setDrawerStudentId(row.student.id)}
        />
      )}

      {/* Release History */}
      {!effectiveExpanded && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--text-ink-3)]" />
            {t('courseGrades.historyTitle')}
          </h3>
          {courseHistory.length === 0 ? (
            <p className="text-xs text-[var(--text-ink-3)]">{t('courseGrades.historyEmpty')}</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {courseHistory.map((h) => {
                const actionCls =
                  h.action === 'unrelease'
                    ? 'text-[var(--semantic-danger)]'
                    : h.action === 'post_release_edit'
                    ? 'text-[var(--semantic-warning)]'
                    : h.action === 'republish'
                    ? 'text-[var(--brand-text)]'
                    : 'text-[var(--semantic-success)]';
                return (
                  <div
                    key={h.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`font-semibold uppercase text-[10px] tracking-wider ${actionCls}`}>
                          {t(RELEASE_ACTION_KEY[h.action ?? 'publish'])}
                        </span>
                        <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>
                        <p className="text-[var(--text-ink-2)]">
                          <strong>{h.assignmentTitle}</strong> ·{' '}
                          {t('courseGrades.releasedBy', { count: h.count, by: h.releasedBy })}
                        </p>
                      </div>
                      {h.details && (
                        <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{h.details}</p>
                      )}
                    </div>
                    <span className="text-[var(--text-ink-3)] font-mono tabular-nums whitespace-nowrap">
                      {formatIsoTimestamp(h.releasedAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ========================================== */}
      {/* DRAWER & MODALS                            */}
      {/* ========================================== */}
      <StudentDetailDrawer
        open={Boolean(drawerRow)}
        course={activeCourse}
        row={drawerRow}
        columns={classLedger?.columns ?? []}
        sections={sections}
        override={drawerRow ? overridesByStudentId.get(drawerRow.student.id) ?? null : null}
        savingOverride={savingOverride}
        onClose={() => setDrawerStudentId(null)}
        onOpenAssignment={(assignmentId) => {
          setDrawerStudentId(null);
          navigate({ view: 'assignment', courseId: activeCourse.id, assignmentId });
        }}
        onOpenSubmission={(assignmentId, submissionId) => {
          setDrawerStudentId(null);
          handleOpenSubmission(assignmentId, submissionId);
        }}
        getSubmissionHref={getSubmissionHref}
        onOpenLiveAttempt={(sessionId, studentId) => {
          setDrawerStudentId(null);
          handleOpenLiveAttempt(sessionId, studentId);
        }}
        getLiveAttemptHref={getLiveAttemptHref}
        onSaveOverride={handleSaveOverride}
        onClearOverride={handleClearOverride}
      />

      <AddComponentModal
        open={addModalOpen}
        course={activeCourse}
        existingColumns={classLedger?.columns ?? []}
        mainItems={komponenModel?.mainItems ?? []}
        totalMainWeightPct={komponenModel?.totalMainWeightPct ?? 0}
        courseAssignments={courseAssignments}
        saving={savingColumn}
        editingMainItem={editingMainItem}
        editingBonusItem={editingBonusItem}
        editingColumn={editingColumn}
        onClose={closeComponentModal}
        onSave={handleComponentModalSave}
      />

      {classLedger && (
        <GradebookExportModal
          open={exportModalOpen}
          ledger={classLedger}
          classLabel={sections.length > 0 ? activeClassScopeLabel : null}
          section={selectedSection}
          sections={sections}
          overridesByStudentId={overridesByStudentId}
          exporting={exportingCsv}
          onClose={() => setExportModalOpen(false)}
          onExport={handleExportRequest}
        />
      )}

      {classLedger && (
        <GradebookImportModal
          open={importModalOpen}
          course={activeCourse}
          ledger={classLedger}
          activeSection={selectedSection}
          sections={sections}
          isGradesLocked={isGradesLocked}
          onClose={() => setImportModalOpen(false)}
          onDownloadTemplate={handleDownloadImportTemplate}
          onCommitImport={handleCommitImport}
        />
      )}

      <GradebookChangeSetsModal
        open={changeSetsOpen}
        courseId={activeCourse.id}
        onClose={() => setChangeSetsOpen(false)}
        onEntriesChanged={async () => {
          await refreshWorkspace();
        }}
      />

      {/* Publish Grades Modal (Pre-UAS Interim or Final Release) */}
      <AnimatedModal
        open={publishConfirmOpen}
        onBackdropClick={() => setPublishConfirmOpen(false)}
        ariaLabelledBy="penilaian-publish-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 id="penilaian-publish-title" className="text-sm font-bold text-[var(--text-ink)]">
            {t('penilaian.release.confirmTitle', {
              course: bookLabel,
            })}
          </h3>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
            {t('penilaian.release.confirmBody', {
              count: classLedger?.rows.length ?? 0,
              classScope: activeClassScopeLabel,
            })}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setPublishMode('pre_uas');
              if (classLedger && selectedPublishColIds.size === 0) {
                setSelectedPublishColIds(
                  new Set(classLedger.columns.filter((c) => !isUasGradebookColumn(c)).map((c) => c.id))
                );
              }
            }}
            className={`text-left p-3 rounded-xl border transition-colors ${
              publishMode === 'pre_uas'
                ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/60'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 hover:border-[var(--border-strong)]'
            }`}
          >
            <div className="text-xs font-semibold text-[var(--text-ink)]">
              {t('penilaian.release.modePreUasTitle')}
            </div>
            <p className="text-[11px] text-[var(--text-ink-2)] mt-1 leading-snug">
              {t('penilaian.release.modePreUasDesc')}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setPublishMode('final')}
            className={`text-left p-3 rounded-xl border transition-colors ${
              publishMode === 'final'
                ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/60'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 hover:border-[var(--border-strong)]'
            }`}
          >
            <div className="text-xs font-semibold text-[var(--text-ink)]">
              {t('penilaian.release.modeFinalTitle')}
            </div>
            <p className="text-[11px] text-[var(--text-ink-2)] mt-1 leading-snug">
              {t('penilaian.release.modeFinalDesc')}
            </p>
          </button>
        </div>

        {publishMode === 'pre_uas' && classLedger && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                {t('penilaian.release.selectColumnsLabel', {
                  selected: selectedPublishColIds.size,
                  total: classLedger.columns.length,
                })}
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPublishColIds(
                      new Set(
                        classLedger.columns
                          .filter((c) => !isUasGradebookColumn(c))
                          .map((c) => c.id)
                      )
                    )
                  }
                  className="font-medium text-[var(--brand-text)] hover:underline"
                >
                  {t('penilaian.release.selectNonUasBtn')}
                </button>
                <span className="text-[var(--text-ink-3)]">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPublishColIds(new Set(classLedger.columns.map((c) => c.id)))
                  }
                  className="font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:underline"
                >
                  {t('penilaian.release.selectAllBtn')}
                </button>
              </div>
            </div>
            <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--bg-canvas)]/40">
              {classLedger.columns.map((col) => {
                const checked = selectedPublishColIds.has(col.id);
                const isUas = isUasGradebookColumn(col);
                return (
                  <label
                    key={col.id}
                    className="flex items-center justify-between gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-[var(--bg-surface-2)]/60"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPublishColIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(col.id)) next.delete(col.id);
                            else next.add(col.id);
                            return next;
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[var(--border-subtle)] accent-[var(--brand-action)]"
                      />
                      <span className="truncate text-[var(--text-ink)] font-medium">
                        {col.title}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {isUas && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                          {t('penilaian.release.uasTag')}
                        </span>
                      )}
                      {col.componentCode && !isUas && (
                        <span className="text-[10px] font-mono text-[var(--text-ink-3)]">
                          {col.componentCode}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={publishing}
            onClick={() => setPublishConfirmOpen(false)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={publishing || (publishMode === 'pre_uas' && selectedPublishColIds.size === 0)}
            onClick={() => void handleConfirmPublish()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {publishing
              ? t('penilaian.release.publishing')
              : publishMode === 'pre_uas'
                ? t('penilaian.release.confirmPreUasBtn')
                : t('penilaian.release.confirmBtn')}
          </button>
        </div>
      </AnimatedModal>

      {/* Empty-cell rule change: applies only after Apply */}
      <ConfirmDialog
        open={emptyModeTarget !== null}
        title={t('penilaian.emptyMode.confirmTitle')}
        itemName={bookLabel}
        description={t('penilaian.emptyMode.confirmBody', { count: emptyModeAffectedCount })}
        confirmLabel={t('penilaian.emptyMode.confirmApply')}
        destructive={false}
        busy={emptyModeSaving}
        onCancel={() => setEmptyModeTarget(null)}
        onConfirm={handleConfirmEmptyMode}
      />

      <ConfirmDialog
        open={followRpsOpen}
        title={t('penilaian.rpsSync.followTitle')}
        itemName={bookLabel}
        description={t('penilaian.rpsSync.followBody')}
        confirmLabel={t('penilaian.rpsSync.follow')}
        destructive={false}
        busy={savingColumn}
        onCancel={() => setFollowRpsOpen(false)}
        onConfirm={handleFollowRps}
      />

      {/* Post-Release Edit Unlock Confirmation */}
      <AnimatedModal
        open={unlockModalOpen}
        onBackdropClick={() => setUnlockModalOpen(false)}
        ariaLabelledBy="penilaian-unlock-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 id="penilaian-unlock-title" className="text-sm font-bold text-[var(--text-ink)] flex items-center gap-2">
            <Unlock className="w-4 h-4 text-[var(--semantic-warning)]" />
            {t('penilaian.release.unlockModalTitle')}
          </h3>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
            {t('penilaian.release.unlockModalBody', {
              course: bookLabel,
            })}
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setUnlockModalOpen(false)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              setUnlockedPublishedEdits(true);
              setUnlockModalOpen(false);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--semantic-warning)] text-white hover:opacity-90"
          >
            <Unlock className="w-3.5 h-3.5" />
            {t('penilaian.release.unlockConfirm')}
          </button>
        </div>
      </AnimatedModal>

      {/* Clear Column Named Confirmation */}
      <AnimatedModal
        open={Boolean(clearConfirmCol)}
        onBackdropClick={() => setClearConfirmCol(null)}
        ariaLabelledBy="penilaian-clear-col-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        {clearConfirmCol && (
          <>
            <div className="space-y-1.5">
              <h3 id="penilaian-clear-col-title" className="text-sm font-bold text-[var(--text-ink)]">
                {t('penilaian.colMenu.clearConfirmTitle', { title: clearConfirmCol.title })}
              </h3>
              <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                {t('penilaian.colMenu.clearConfirmBody', {
                  title: clearConfirmCol.title,
                  count: classLedger?.rows.length ?? 0,
                })}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                disabled={savingColumn}
                onClick={() => setClearConfirmCol(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={savingColumn}
                onClick={() => void handleConfirmClearColumn()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--semantic-danger)] text-white hover:opacity-90 disabled:opacity-50"
              >
                {t('penilaian.colMenu.clearConfirmBtn')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* Delete Component Named Confirmation */}
      <AnimatedModal
        open={Boolean(deleteConfirmCol)}
        onBackdropClick={() => setDeleteConfirmCol(null)}
        ariaLabelledBy="penilaian-delete-col-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        {deleteConfirmCol && (
          <>
            <div className="space-y-1.5">
              <h3 id="penilaian-delete-col-title" className="text-sm font-bold text-[var(--text-ink)]">
                {t('penilaian.colMenu.deleteConfirmTitle', { title: deleteConfirmCol.title })}
              </h3>
              <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                {t('penilaian.colMenu.deleteConfirmBody', {
                  title: deleteConfirmCol.title,
                  course: bookLabel,
                })}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                disabled={savingColumn}
                onClick={() => setDeleteConfirmCol(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={savingColumn}
                onClick={() => void handleConfirmDeleteColumn()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--semantic-danger)] text-white hover:opacity-90 disabled:opacity-50"
              >
                {t('penilaian.colMenu.deleteConfirmBtn')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* Delete Un-columned RPS Component Confirmation */}
      <AnimatedModal
        open={Boolean(deleteConfirmMainItem)}
        onBackdropClick={() => setDeleteConfirmMainItem(null)}
        ariaLabelledBy="penilaian-delete-rps-item-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        {deleteConfirmMainItem && (
          <>
            <div className="space-y-1.5">
              <h3 id="penilaian-delete-rps-item-title" className="text-sm font-bold text-[var(--text-ink)]">
                {t('penilaian.colMenu.deleteConfirmTitle', { title: deleteConfirmMainItem.title })}
              </h3>
              <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                {t('penilaian.colMenu.deleteConfirmBody', {
                  title: deleteConfirmMainItem.title,
                  course: bookLabel,
                })}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                disabled={savingColumn}
                onClick={() => setDeleteConfirmMainItem(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={savingColumn}
                onClick={() => void handleConfirmDeleteMainItem()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--semantic-danger)] text-white hover:opacity-90 disabled:opacity-50"
              >
                {t('penilaian.colMenu.deleteConfirmBtn')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* Conflict Resolution Choice Modal (never silently overwrites) */}
      <AnimatedModal
        open={Boolean(conflictPrompt)}
        onBackdropClick={() => setConflictPrompt(null)}
        ariaLabelledBy="penilaian-conflict-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        {conflictPrompt && (
          <>
            <div className="space-y-1.5">
              <h3 id="penilaian-conflict-title" className="text-sm font-bold text-[var(--text-ink)] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)]" />
                {t('penilaian.state.conflictTitle')}
              </h3>
              <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                {t('penilaian.state.conflictBody', {
                  student: conflictPrompt.row.student.name,
                  column: conflictPrompt.column.title,
                })}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  setConflictPrompt(null);
                  void refreshWorkspace();
                  stampSaved();
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
              >
                {t('penilaian.state.conflictUseLatest')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = conflictPrompt;
                  setConflictPrompt(null);
                  void executeManualSave(target.column, target.row, target.attemptedScore, true);
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('penilaian.state.conflictKeepMine', {
                  mine:
                    conflictPrompt.attemptedScore !== null
                      ? String(conflictPrompt.attemptedScore)
                      : '-',
                })}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>
    </div>
  );
};
