import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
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
  Assignment,
  Course,
  GradebookColumnKind,
  GradeReleaseAction,
} from '../../types/lms';
import { useLMS } from '../../context/LMSContext';
import { getApi } from '../../data/api';
import { getActiveMockMode } from '../../data/api/config';
import { useI18n, useT, type TKey } from '../../i18n';
import { formatIsoTimestamp } from '../../utils/formatters';
import { LogoLoader } from '../states';
import {
  buildCourseGradebook,
  type ResolvedGradebookColumn,
  type ResolvedStudentRow,
} from '../../shared/gradebook';
import {
  buildExportFilename,
  buildGradebookExportModel,
  type GradebookImportPlan,
} from '../../shared/gradebookSpreadsheet';
import {
  scopeGradebookLedger,
  withStudentSections,
} from '../../shared/gradebookClassView';
import {
  type SectionSelection,
} from '../../shared/penilaianSort';
import {
  computeActiveWeightSummary,
  computePenilaianKpis,
  countStudentsAffectedByEmptyMode,
  loadLastPenilaianCourseId,
  resolveInitialExpandedState,
  saveExpandedPref,
  saveLastPenilaianCourseId,
  STANDARD_GRADEBOOK_PRESET,
  type FinalGradeOverrideRecord,
  type PenilaianTab,
} from '../../shared/penilaianWorkspace';
import { downloadGradebookExport } from '../../utils/gradebookExcelIO';
import { useCourseSections } from '../course/useCourseSections';
import { useStudentClassesState } from '../course/useStudentClasses';
import { ClassScopeControl } from './ClassScopeControl';
import {
  GradebookColumnModal,
  GradebookExportModal,
  type ColumnFormValues,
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
import { AddComponentModal, PenilaianKomponenTab } from './PenilaianKomponenTab';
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

  const activeCourse: Course | null = useMemo(() => {
    if (mockMode === 'empty') return null;
    return courses.find((c) => c.id === selectedCourseId) ?? courses[0] ?? null;
  }, [courses, selectedCourseId, mockMode]);

  const courseHistory = useMemo(
    () => (activeCourse ? releaseHistory.filter((h) => h.courseId === activeCourse.id) : []),
    [releaseHistory, activeCourse]
  );

  const lecturerId = authUser?.id ?? 'lecturer';
  const [activeTab, setActiveTab] = useState<PenilaianTab>(initialTab);
  const [selectedSection, setSelectedSection] = useState<SectionSelection>(
    initialSectionId || 'all'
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
      setSelectedSection(initialSectionId);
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
      syncRoute(activeCourse?.id ?? '', selectedSection, activeTab, nextExpanded, true);
    },
    [lecturerId, syncRoute, activeCourse?.id, selectedSection, activeTab]
  );

  const handleToggleExpanded = useCallback(() => {
    setExpandedMode(!isExpanded);
  }, [isExpanded, setExpandedMode]);

  // If standalone route loaded from localStorage as expanded without URL param, reflect &expanded=1 via replace
  const didSyncInitialExpandedUrlRef = useRef(false);
  useEffect(() => {
    if (didSyncInitialExpandedUrlRef.current) return;
    didSyncInitialExpandedUrlRef.current = true;
    if (!isEmbedded && isExpanded && initialExpanded === undefined && activeTab === 'nilai' && activeCourse) {
      syncRoute(activeCourse.id, selectedSection, activeTab, true, true);
    }
  }, [isEmbedded, isExpanded, initialExpanded, activeTab, activeCourse, selectedSection, syncRoute]);

  const handleCourseChange = (nextCourseId: string) => {
    setSelectedCourseId(nextCourseId);
    setSelectedSection('all');
    setUnlockedPublishedEdits(false);
    setDrawerStudentId(null);
    syncRoute(nextCourseId, 'all', activeTab, isExpanded);
  };

  const handleSectionChange = (nextSection: SectionSelection) => {
    setSelectedSection(nextSection);
    syncRoute(activeCourse?.id ?? '', nextSection, activeTab, isExpanded);
  };

  const handleTabChange = (nextTab: PenilaianTab) => {
    const nextExpanded = nextTab === 'nilai' ? isExpanded : false;
    setActiveTab(nextTab);
    if (nextTab !== 'nilai' && isExpanded) {
      setIsExpanded(false);
    }
    syncRoute(activeCourse?.id ?? '', selectedSection, nextTab, nextExpanded);
  };

  // Class sections & student section membership
  const { sections, ready: sectionsReady } = useCourseSections(activeCourse?.id ?? '', Boolean(activeCourse));
  const { map: studentClasses, status: rosterStatus } = useStudentClassesState(
    activeCourse?.id ?? '',
    Boolean(activeCourse)
  );
  // Only the students enrolled in this course (the LMS list holds every student in the system).
  // If the roster could not be loaded, fall back to the full list instead of showing nothing.
  const rosterLoading = Boolean(activeCourse) && rosterStatus === 'loading';
  const courseStudents = useMemo(
    () => (rosterStatus === 'ok' ? students.filter((s) => studentClasses.has(s.id)) : students),
    [rosterStatus, students, studentClasses]
  );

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

  // Build gradebook ledger + class scoping
  const fullLedger = useMemo(() => {
    if (!activeCourse || rosterLoading) return null;
    const studentsWithSections =
      studentClasses.size > 0
        ? courseStudents.map((s) => {
            const found = studentClasses.get(s.id);
            return found
              ? { ...s, sectionId: found.sectionId, sectionName: found.sectionName }
              : s;
          })
        : courseStudents;
    const raw = buildCourseGradebook({
      course: activeCourse,
      students: studentsWithSections,
      assignments,
      submissions,
      liveSessions,
      attendance,
      persistedColumns: gradebookColumns,
      persistedEntries: gradebookEntries,
      viewerRole: role === 'mahasiswa' ? 'mahasiswa' : 'dosen',
    });
    return withStudentSections(raw, studentClasses);
  }, [
    activeCourse,
    rosterLoading,
    courseStudents,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    role,
    studentClasses,
  ]);

  const scopedLedger = useMemo(() => {
    if (!fullLedger) return null;
    return scopeGradebookLedger(fullLedger, selectedSection);
  }, [fullLedger, selectedSection]);

  // Full course (not class-scoped): the confirm dialog counts every student who would change.
  const emptyModeAffectedCount = useMemo(
    () => (fullLedger ? countStudentsAffectedByEmptyMode(fullLedger.rows, overridesByStudentId) : 0),
    [fullLedger, overridesByStudentId]
  );

  const handleEmptyCellModeChange = (next: 'skip' | 'zero') => {
    if (next === emptyCellMode) return;
    setEmptyModeTarget(next);
  };

  const handleConfirmEmptyMode = async () => {
    if (!activeCourse || !emptyModeTarget) return;
    setEmptyModeSaving(true);
    const res = await setEmptyCellMode(activeCourse.id, emptyModeTarget);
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

  const sectionCounts = useMemo(() => {
    const bySectionId: Record<string, number> = {};
    for (const sec of sections) bySectionId[sec.id] = 0;
    if (!fullLedger) {
      return { total: 0, unassigned: 0, bySectionId };
    }
    let unassigned = 0;
    for (const r of fullLedger.rows) {
      const sid = r.student.sectionId;
      if (sid && sid in bySectionId) {
        bySectionId[sid] += 1;
      } else if (!sid) {
        unassigned += 1;
      }
    }
    return {
      total: fullLedger.rows.length,
      unassigned,
      bySectionId,
    };
  }, [fullLedger, sections]);

  const kpis = useMemo(() => {
    if (!scopedLedger) return null;
    return computePenilaianKpis(scopedLedger.rows, scopedLedger.columns, overridesByStudentId);
  }, [scopedLedger, overridesByStudentId]);

  const weightSummary = useMemo(() => {
    if (!fullLedger) return null;
    return computeActiveWeightSummary(fullLedger);
  }, [fullLedger]);

  // Published status & post-release edit lock
  const isCoursePublished = useMemo(() => {
    if (!fullLedger || fullLedger.columns.length === 0) return false;
    return fullLedger.columns.some((c) => c.published);
  }, [fullLedger]);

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
  const [editColumnTarget, setEditColumnTarget] = useState<ResolvedGradebookColumn | null>(null);
  const [changeSetsOpen, setChangeSetsOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  // Empty-cell rule: the target mode waits in the confirm dialog until Apply.
  const [emptyModeTarget, setEmptyModeTarget] = useState<'skip' | 'zero' | null>(null);
  const [emptyModeSaving, setEmptyModeSaving] = useState(false);
  const emptyCellMode: 'skip' | 'zero' = activeCourse?.emptyCellMode ?? 'skip';
  const [publishing, setPublishing] = useState(false);
  const [clearConfirmCol, setClearConfirmCol] = useState<ResolvedGradebookColumn | null>(null);
  const [deleteConfirmCol, setDeleteConfirmCol] = useState<ResolvedGradebookColumn | null>(null);
  const [savingColumn, setSavingColumn] = useState(false);
  const [applyingPreset, setApplyingPreset] = useState(false);
  const [syncingRps, setSyncingRps] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [focusMoreMenuOpen, setFocusMoreMenuOpen] = useState(false);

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
    if (!drawerStudentId || !fullLedger) return null;
    return fullLedger.rows.find((r) => r.student.id === drawerStudentId) ?? null;
  }, [drawerStudentId, fullLedger]);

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

  // Column operations
  const handleCreateManualComponent = async (input: {
    title: string;
    kind: GradebookColumnKind;
    maxPoints: number;
    weight: number | null;
  }) => {
    if (!activeCourse) return;
    setSavingColumn(true);
    const res = await createOrUpsertGradebookColumn(activeCourse.id, {
      title: input.title,
      kind: input.kind,
      sourceType: 'manual',
      componentCode: null,
      maxPoints: input.maxPoints,
      weight: input.weight,
      includeInTotal: true,
      published: false,
    });
    setSavingColumn(false);
    if (res.ok) {
      setAddModalOpen(false);
      pushToast(t('penilaian.addModal.addedToast', { title: input.title }), 'success');
      stampSaved();
    } else {
      pushToast(res.error.message, 'error');
    }
  };

  const handleLinkAssignmentComponent = async (input: {
    assignment: Assignment;
    weight: number | null;
  }) => {
    if (!activeCourse) return;
    setSavingColumn(true);
    const res = await createOrUpsertGradebookColumn(activeCourse.id, {
      title: input.assignment.title,
      kind: 'assignment',
      sourceType: 'assignment',
      sourceId: input.assignment.id,
      componentCode: null,
      maxPoints: input.assignment.points,
      weight: input.weight,
      dueDate: input.assignment.dueDate ?? null,
      includeInTotal: true,
      published: false,
    });
    setSavingColumn(false);
    if (res.ok) {
      setAddModalOpen(false);
      pushToast(t('penilaian.addModal.addedToast', { title: input.assignment.title }), 'success');
      stampSaved();
    } else {
      pushToast(res.error.message, 'error');
    }
  };

  const handleEditColumnSubmit = async (values: ColumnFormValues) => {
    if (!activeCourse || !editColumnTarget) return;
    setSavingColumn(true);
    let colId = editColumnTarget.persistedId ?? editColumnTarget.id;
    if (!editColumnTarget.persistedId) {
      const ensured = await ensurePersistedGradebookColumn(activeCourse.id, editColumnTarget);
      if (!ensured.ok) {
        setSavingColumn(false);
        pushToast(ensured.error.message, 'error');
        return;
      }
      colId = ensured.data.column.id;
    }
    const res = await updateGradebookColumn(activeCourse.id, colId, {
      title: values.title,
      kind: values.kind,
      componentCode: values.componentCode,
      maxPoints: values.maxPoints,
      weight: values.weight,
      bonusMax: values.bonusMax,
      attendanceCredit: values.attendanceCredit,
      dueDate: values.dueDate,
      published: values.published,
      includeInTotal: values.includeInTotal,
    });
    setSavingColumn(false);
    if (res.ok) {
      setEditColumnTarget(null);
      stampSaved();
    } else {
      pushToast(res.error.message, 'error');
    }
  };

  const handleApplyStandardPreset = async () => {
    if (!activeCourse) return;
    setApplyingPreset(true);
    for (const item of STANDARD_GRADEBOOK_PRESET) {
      await createOrUpsertGradebookColumn(activeCourse.id, {
        title: item.title,
        kind: item.kind,
        sourceType: item.sourceType,
        componentCode: null,
        maxPoints: item.maxPoints,
        weight: item.weight,
        bonusMax: item.bonusMax ?? null,
        includeInTotal: true,
        published: false,
      });
    }
    setApplyingPreset(false);
    pushToast(t('penilaian.komponen.presetApplied'), 'success');
    stampSaved();
  };

  const handleSyncRps = async () => {
    if (!activeCourse) return;
    setSyncingRps(true);
    const res = await syncGradebookWithRps(activeCourse.id);
    setSyncingRps(false);
    if (res.ok) {
      pushToast(t('gradebook.toast.rpsSynced', { count: res.data.syncedCount }), 'success');
      stampSaved();
    } else {
      pushToast(res.error.message, 'error');
    }
  };

  const handleConfirmClearColumn = async () => {
    if (!activeCourse || !clearConfirmCol || !fullLedger) return;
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
    for (const row of fullLedger.rows) {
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
    setSavingColumn(false);
    setDeleteConfirmCol(null);
    if (res.ok) {
      stampSaved();
    } else {
      pushToast(res.error.message, 'error');
    }
  };

  // Publish all course columns
  const handleConfirmPublish = async () => {
    if (!activeCourse || !fullLedger || !scopedLedger) return;
    const wasPublishedBefore = fullLedger.columns.some((c) => c.published);
    setPublishing(true);
    for (const col of fullLedger.columns) {
      let colId = col.persistedId ?? col.id;
      if (!col.persistedId) {
        const ensured = await ensurePersistedGradebookColumn(activeCourse.id, col);
        if (!ensured.ok) continue;
        colId = ensured.data.column.id;
      }
      await updateGradebookColumn(activeCourse.id, colId, { published: true });
    }
    setPublishing(false);
    setPublishConfirmOpen(false);
    setUnlockedPublishedEdits(false);
    const studentCount = scopedLedger.rows.length;
    pushToast(
      wasPublishedBefore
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
    if (!activeCourse || !fullLedger) return;
    setExportingCsv(true);
    try {
      const model = buildGradebookExportModel(fullLedger, {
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
    if (!activeCourse || !fullLedger) return;
    const model = buildGradebookExportModel(fullLedger, {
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
    if (!activeCourse || !fullLedger) {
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
    const ledgerColById = new Map(fullLedger.columns.map((c) => [c.id, c]));

    for (const mapping of plan.activeMappings) {
      if (mapping.action === 'create') {
        options.onProgress({ completed, total: totalOps, phase: 'columns' });
        const created = await createOrUpsertGradebookColumn(activeCourse.id, {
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
        fullLedger?.rows.find((r) => r.student.id === studentId)?.student.name ?? '';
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
        fullLedger?.rows.find((r) => r.student.id === studentId)?.student.name ?? '';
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

  const showSkeleton = (loadingOverrides || rosterLoading) && !scopedLedger;

  const hasWorkspaceOverlayOpen = Boolean(
    drawerStudentId ||
      exportModalOpen ||
      importModalOpen ||
      addModalOpen ||
      editColumnTarget ||
      changeSetsOpen ||
      publishConfirmOpen ||
      unlockModalOpen ||
      clearConfirmCol ||
      deleteConfirmCol ||
      conflictPrompt
  );

  const canShowSpreadsheet = Boolean(
    activeCourse &&
      mockMode !== 'error' &&
      !loadError &&
      !showSkeleton &&
      scopedLedger &&
      activeTab === 'nilai' &&
      scopedLedger.rows.length > 0 &&
      scopedLedger.columns.length > 0
  );
  const effectiveExpanded = isExpanded && canShowSpreadsheet;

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

        {/* Right Header Controls: Course Picker, Import, Export, Add Grade, More (class scope lives next to the tabs and in expanded mode's top bar) */}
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
                  {c.code} - {c.title}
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
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)]"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('penilaian.action.addGrade')}
          </button>

          {/* Compact More menu (Change sets & RPS sync) */}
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
            {moreMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 py-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setChangeSetsOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                >
                  <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                  <span>{t('penilaian.action.changeSets')}</span>
                </button>
                <button
                  type="button"
                  disabled={syncingRps}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void handleSyncRps();
                  }}
                  className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[var(--text-ink-3)] ${syncingRps ? 'animate-spin' : ''}`} />
                  <span>{t('penilaian.action.syncRps')}</span>
                </button>
              </div>
            )}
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

      {/* 3. WEIGHT WARNING BAR (only when active component weights != 100%) */}
      {weightSummary &&
        weightSummary.activeColumnCount > 0 &&
        !weightSummary.isBalanced && (
          <div
            role="status"
            className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-start gap-2.5 text-[var(--text-ink)]">
              <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-medium">
                  {t('penilaian.weightWarning.message', {
                    total: weightSummary.totalWeightPct,
                  })}
                </p>
                <p className="text-[11px] text-[var(--text-ink-2)]">
                  {t('penilaian.weightWarning.weightHint')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleTabChange('komponen')}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--brand-text)] hover:border-[var(--brand-action)]"
              >
                {t('penilaian.weightWarning.manageLink')}
              </button>
              <button
                type="button"
                disabled={syncingRps}
                onClick={() => void handleSyncRps()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingRps ? 'animate-spin' : ''}`} />
                {syncingRps ? t('penilaian.action.syncingRps') : t('penilaian.action.syncRps')}
              </button>
            </div>
          </div>
        )}

      {/* 4. TABS + 5. RELEASE STATUS LINE */}
      <div className="space-y-2.5">
        <div className="border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <nav aria-label={t('penilaian.title')} className="flex items-center gap-1">
            {(['nilai', 'komponen', 'analitik'] as PenilaianTab[]).map((tabId) => {
              const active = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => handleTabChange(tabId)}
                  aria-current={active ? 'page' : undefined}
                  className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                    active
                      ? 'border-[var(--brand-action)] text-[var(--brand-text)]'
                      : 'border-transparent text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {t(`penilaian.tab.${tabId}`)}
                </button>
              );
            })}
          </nav>

          <div className="pb-2 flex flex-wrap items-center gap-3">
            <ClassScopeControl
              sections={sections}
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
            disabled={!scopedLedger || scopedLedger.rows.length === 0 || publishing}
            onClick={() => setPublishConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {isCoursePublished
              ? t('penilaian.release.republishBtn')
              : t('penilaian.release.publishBtn')}
          </button>
        </div>
      </div>

      {/* TAB BODY */}
      {showSkeleton ? (
        <LogoLoader embedded label={t('states.loading.penilaian')} minHeightClass="min-h-[320px]" />
      ) : !scopedLedger ? null : activeTab === 'nilai' ? (
        scopedLedger.rows.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center space-y-2.5">
            <Users className="w-7 h-7 text-[var(--text-ink-3)] mx-auto" />
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('penilaian.state.noStudentsTitle')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] max-w-md mx-auto">
              {t('penilaian.state.noStudentsBody')}
            </p>
          </div>
        ) : scopedLedger.columns.length === 0 ? (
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
                onClick={() => setAddModalOpen(true)}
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
                    course: `${activeCourse.code} ${activeCourse.title}`,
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
                    sections={sections}
                    counts={sectionCounts}
                    value={selectedSection}
                    onChange={handleSectionChange}
                    ready={sectionsReady}
                  />

                  {isCoursePublished && (
                    <span className="shrink-0 hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 text-[11px] font-semibold text-[var(--semantic-success)]">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      {t('penilaian.release.publishedBadge')}
                    </span>
                  )}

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
                    {focusMoreMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-50 py-1 text-xs">
                        <button
                          type="button"
                          disabled={!scopedLedger || scopedLedger.rows.length === 0 || publishing}
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            setPublishConfirmOpen(true);
                          }}
                          className="w-full px-3 py-2 text-left text-[var(--brand-text)] font-semibold hover:bg-[var(--bg-surface-2)] flex items-center gap-2 disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {isCoursePublished
                              ? t('penilaian.release.republishBtn')
                              : t('penilaian.release.publishBtn')}
                          </span>
                        </button>
                        <div className="my-1 border-t border-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            setAddModalOpen(true);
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
                        <button
                          type="button"
                          disabled={syncingRps}
                          onClick={() => {
                            setFocusMoreMenuOpen(false);
                            void handleSyncRps();
                          }}
                          className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2 disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 text-[var(--text-ink-3)] ${syncingRps ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{t('penilaian.action.syncRps')}</span>
                        </button>
                      </div>
                    )}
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
              rows={scopedLedger.rows}
              columns={scopedLedger.columns}
              sections={sections}
              overridesByStudentId={overridesByStudentId}
              isGradesLocked={isGradesLocked}
              isExpanded={effectiveExpanded}
              onToggleExpanded={handleToggleExpanded}
              expandButtonRef={expandButtonRef}
              onRequestUnlock={() => setUnlockModalOpen(true)}
              onCommitManualScore={(col, row, score) => executeManualSave(col, row, score)}
              onSelectStudentRow={(row) => setDrawerStudentId(row.student.id)}
              onEditColumn={(col) => setEditColumnTarget(col)}
              onFillFromAssignment={(col) => {
                if (col.sourceType === 'assignment' && col.sourceId) {
                  navigate({
                    view: 'assignment',
                    courseId: activeCourse.id,
                    assignmentId: col.sourceId,
                  });
                } else {
                  setAddModalOpen(true);
                }
              }}
              onRequestClearColumn={(col) => setClearConfirmCol(col)}
              onRequestDeleteColumn={(col) => setDeleteConfirmCol(col)}
              sectionSelection={selectedSection}
              onSectionChange={handleSectionChange}
              sectionCounts={sectionCounts}
              emptyCellMode={emptyCellMode}
              onEmptyCellModeChange={handleEmptyCellModeChange}
              zeroFillColumnIds={scopedLedger.zeroFillColumnIds}
              onOpenAssignment={(assignmentId) =>
                navigate({ view: 'assignment', courseId: activeCourse.id, assignmentId })
              }
            />
          </div>
        )
      ) : activeTab === 'komponen' ? (
        <PenilaianKomponenTab
          course={activeCourse}
          ledger={scopedLedger}
          applyingPreset={applyingPreset}
          syncingRps={syncingRps}
          onOpenAddModal={() => setAddModalOpen(true)}
          onApplyStandardPreset={handleApplyStandardPreset}
          onSyncRps={handleSyncRps}
          onEditColumn={(col) => setEditColumnTarget(col)}
          onRequestDeleteColumn={(col) => setDeleteConfirmCol(col)}
        />
      ) : (
        <PenilaianAnalitikTab
          rows={scopedLedger.rows}
          columns={scopedLedger.columns}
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
        columns={fullLedger?.columns ?? []}
        sections={sections}
        override={drawerRow ? overridesByStudentId.get(drawerRow.student.id) ?? null : null}
        savingOverride={savingOverride}
        onClose={() => setDrawerStudentId(null)}
        onOpenAssignment={(assignmentId) => {
          setDrawerStudentId(null);
          navigate({ view: 'assignment', courseId: activeCourse.id, assignmentId });
        }}
        onSaveOverride={handleSaveOverride}
        onClearOverride={handleClearOverride}
      />

      <AddComponentModal
        open={addModalOpen}
        course={activeCourse}
        existingColumns={fullLedger?.columns ?? []}
        courseAssignments={courseAssignments}
        saving={savingColumn}
        onClose={() => setAddModalOpen(false)}
        onCreateManual={handleCreateManualComponent}
        onLinkAssignment={handleLinkAssignmentComponent}
      />

      <GradebookColumnModal
        open={Boolean(editColumnTarget)}
        mode="edit"
        initialColumn={editColumnTarget}
        components={activeCourse.assessmentComponents ?? []}
        saving={savingColumn}
        onClose={() => setEditColumnTarget(null)}
        onSubmit={handleEditColumnSubmit}
      />

      {fullLedger && (
        <GradebookExportModal
          open={exportModalOpen}
          ledger={fullLedger}
          classLabel={sections.length > 0 ? activeClassScopeLabel : null}
          section={selectedSection}
          sections={sections}
          overridesByStudentId={overridesByStudentId}
          exporting={exportingCsv}
          onClose={() => setExportModalOpen(false)}
          onExport={handleExportRequest}
        />
      )}

      {fullLedger && (
        <GradebookImportModal
          open={importModalOpen}
          course={activeCourse}
          ledger={fullLedger}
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

      {/* Publish Grades Confirmation */}
      <AnimatedModal
        open={publishConfirmOpen}
        onBackdropClick={() => setPublishConfirmOpen(false)}
        ariaLabelledBy="penilaian-publish-title"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 id="penilaian-publish-title" className="text-sm font-bold text-[var(--text-ink)]">
            {t('penilaian.release.confirmTitle', {
              course: `${activeCourse.code} ${activeCourse.title}`,
            })}
          </h3>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
            {t('penilaian.release.confirmBody', {
              count: scopedLedger?.rows.length ?? 0,
              classScope: activeClassScopeLabel,
            })}
          </p>
        </div>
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
            disabled={publishing}
            onClick={() => void handleConfirmPublish()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {publishing
              ? t('penilaian.release.publishing')
              : t('penilaian.release.confirmBtn')}
          </button>
        </div>
      </AnimatedModal>

      {/* Empty-cell rule change: applies only after Apply */}
      <ConfirmDialog
        open={emptyModeTarget !== null}
        title={t('penilaian.emptyMode.confirmTitle')}
        itemName={`${activeCourse.code} ${activeCourse.title}`}
        description={t('penilaian.emptyMode.confirmBody', { count: emptyModeAffectedCount })}
        confirmLabel={t('penilaian.emptyMode.confirmApply')}
        destructive={false}
        busy={emptyModeSaving}
        onCancel={() => setEmptyModeTarget(null)}
        onConfirm={handleConfirmEmptyMode}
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
              course: `${activeCourse.code} ${activeCourse.title}`,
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
                  count: fullLedger?.rows.length ?? 0,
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
                  course: `${activeCourse.code} ${activeCourse.title}`,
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
