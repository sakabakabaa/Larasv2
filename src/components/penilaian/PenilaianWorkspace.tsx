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
} from '../../types/lms';
import { useLMS } from '../../context/LMSContext';
import { getApi } from '../../data/api';
import { getActiveMockMode } from '../../data/api/config';
import { useI18n, useT } from '../../i18n';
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
  loadLastPenilaianCourseId,
  saveLastPenilaianCourseId,
  STANDARD_GRADEBOOK_PRESET,
  type FinalGradeOverrideRecord,
  type PenilaianTab,
} from '../../shared/penilaianWorkspace';
import { downloadGradebookExport } from '../../utils/gradebookExcelIO';
import { useCourseSections } from '../course/useCourseSections';
import { useStudentClasses } from '../course/useStudentClasses';
import {
  GradebookColumnModal,
  GradebookExportModal,
  type ColumnFormValues,
  type GradebookExportRequest,
} from '../gradebook/GradebookModals';
import { GradebookChangeSetsModal } from '../gradebook/GradebookChangeSetsModal';
import { AnimatedModal } from '../motion';
import { SaveStatus, type SaveStatusKind } from '../states';
import {
  GradebookImportModal,
  type GradebookImportApplyProgress,
  type GradebookImportApplyResult,
} from './GradebookImportModal';
import { PenilaianAnalitikTab } from './PenilaianAnalitikTab';
import { AddComponentModal, PenilaianKomponenTab } from './PenilaianKomponenTab';
import { PenilaianSpreadsheet } from './PenilaianSpreadsheet';
import { StudentDetailDrawer } from './StudentDetailDrawer';

export interface PenilaianWorkspaceProps {
  /** When set (Course > Nilai tab), locks to this course without the standalone course picker. */
  embeddedCourseId?: string;
  initialCourseId?: string;
  initialSectionId?: string;
  initialTab?: PenilaianTab;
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

  // Follow the route only when the route itself changes. selectedCourseId must not be a
  // dependency: otherwise picking another course re-applies the stale URL course before
  // the navigation lands and the picker snaps back.
  useEffect(() => {
    if (embeddedCourseId) {
      setSelectedCourseId(embeddedCourseId);
      return;
    }
    if (initialCourseId && courses.some((c) => c.id === initialCourseId)) {
      setSelectedCourseId(initialCourseId);
    }
  }, [embeddedCourseId, initialCourseId, courses]);

  // Keep the selection valid when the course list changes (e.g. after load).
  useEffect(() => {
    if (embeddedCourseId) return;
    if (!courses.some((c) => c.id === selectedCourseId)) {
      const saved = loadLastPenilaianCourseId();
      const next =
        (saved && courses.some((c) => c.id === saved) ? saved : courses[0]?.id) ?? '';
      setSelectedCourseId(next);
    }
  }, [embeddedCourseId, courses, selectedCourseId]);

  const activeCourse: Course | null = useMemo(() => {
    if (mockMode === 'empty') return null;
    return courses.find((c) => c.id === selectedCourseId) ?? courses[0] ?? null;
  }, [courses, selectedCourseId, mockMode]);

  const [activeTab, setActiveTab] = useState<PenilaianTab>(initialTab);
  const [selectedSection, setSelectedSection] = useState<SectionSelection>(
    initialSectionId || 'all'
  );

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialSectionId) {
      setSelectedSection(initialSectionId);
    }
  }, [initialSectionId]);

  // Sync standalone URL query parameters & remember last course
  const syncRoute = useCallback(
    (nextCourseId: string, nextSection: SectionSelection, nextTab: PenilaianTab) => {
      if (nextCourseId) saveLastPenilaianCourseId(nextCourseId);
      if (isEmbedded) return;
      navigate({
        view: 'penilaian',
        ...(nextCourseId ? { courseId: nextCourseId } : {}),
        ...(nextSection !== 'all' ? { sectionId: nextSection } : {}),
        tab: nextTab,
      });
    },
    [isEmbedded, navigate]
  );

  const handleCourseChange = (nextCourseId: string) => {
    setSelectedCourseId(nextCourseId);
    setSelectedSection('all');
    setUnlockedPublishedEdits(false);
    setDrawerStudentId(null);
    syncRoute(nextCourseId, 'all', activeTab);
  };

  const handleSectionChange = (nextSection: SectionSelection) => {
    setSelectedSection(nextSection);
    syncRoute(activeCourse?.id ?? '', nextSection, activeTab);
  };

  const handleTabChange = (nextTab: PenilaianTab) => {
    setActiveTab(nextTab);
    syncRoute(activeCourse?.id ?? '', selectedSection, nextTab);
  };

  // Class sections & student section membership
  const { sections, ready: sectionsReady } = useCourseSections(activeCourse?.id ?? '', Boolean(activeCourse));
  const studentClasses = useStudentClasses(activeCourse?.id ?? '', Boolean(activeCourse));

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
    if (!activeCourse) return null;
    const raw = buildCourseGradebook({
      course: activeCourse,
      students,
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
    students,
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
  const [publishing, setPublishing] = useState(false);
  const [clearConfirmCol, setClearConfirmCol] = useState<ResolvedGradebookColumn | null>(null);
  const [deleteConfirmCol, setDeleteConfirmCol] = useState<ResolvedGradebookColumn | null>(null);
  const [savingColumn, setSavingColumn] = useState(false);
  const [applyingPreset, setApplyingPreset] = useState(false);
  const [syncingRps, setSyncingRps] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const moreMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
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
    pushToast(
      t('penilaian.release.publishedToast', {
        count: scopedLedger.rows.length,
        course: `${activeCourse.code} ${activeCourse.title}`,
      }),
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

  const showSkeleton = loadingOverrides && !scopedLedger;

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

        {/* Right Header Controls: Course Picker, Class Segmented Control, Export, Add Grade, More */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!isEmbedded && (
            <select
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
            </select>
          )}

          {/* Placeholder keeps the header from jumping while the new course's classes load */}
          {!sectionsReady && (
            <div
              aria-hidden="true"
              className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-pulse"
            >
              {[56, 44, 44, 84].map((w) => (
                <span
                  key={w}
                  style={{ width: w }}
                  className="h-6 rounded-lg bg-[var(--bg-surface-2)]"
                />
              ))}
            </div>
          )}

          {/* Class Segmented Control */}
          {sectionsReady && sections.length > 0 && (
            <div
              role="group"
              aria-label={t('penilaian.classAll')}
              className="inline-flex items-center p-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <button
                type="button"
                onClick={() => handleSectionChange('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  selectedSection === 'all'
                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('penilaian.classAll')} ({sectionCounts.total})
              </button>
              {sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleSectionChange(sec.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    selectedSection === sec.id
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {sec.name} ({sectionCounts.bySectionId[sec.id] ?? 0})
                </button>
              ))}
              {sectionCounts.unassigned > 0 && (
                <button
                  type="button"
                  onClick={() => handleSectionChange('unassigned')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    selectedSection === 'unassigned'
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {t('penilaian.classUnassigned')} ({sectionCounts.unassigned})
                </button>
              )}
            </div>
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

          <div className="pb-2">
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
        <div
          aria-busy="true"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3 animate-pulse"
        >
          <div className="h-9 rounded-lg bg-[var(--bg-surface-2)]" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 rounded-lg bg-[var(--bg-surface-2)]/70" />
          ))}
        </div>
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
          <PenilaianSpreadsheet
            course={activeCourse}
            lecturerId={authUser?.id ?? 'lecturer'}
            rows={scopedLedger.rows}
            columns={scopedLedger.columns}
            sections={sections}
            overridesByStudentId={overridesByStudentId}
            isGradesLocked={isGradesLocked}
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
            onOpenAssignment={(assignmentId) =>
              navigate({ view: 'assignment', courseId: activeCourse.id, assignmentId })
            }
          />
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
