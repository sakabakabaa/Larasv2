import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileScan,
  FileText,
  GraduationCap,
  Mic,
  List,
  RefreshCw,
  Send,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useFilePreview } from '../context/FilePreviewContext';
import type { AnnotationSeverity, BatchAiJob, StudentProfile, Submission } from '../types/lms';
import {
  ApiError,
  BatchReleaseItemResult,
  api,
  generateRequestId,
  unwrapResult,
} from '../data/api';
import {
  AssignmentParticipantRow,
  GradingEditorContextKey,
  GradingQueueFilter,
  GradingQueueSort,
  WaveProgress,
  buildAssignmentParticipants,
  buildInitialRubricScores,
  checkSubmissionPublishReadiness,
  computeWorkspaceSummary,
  countDraftFindings,
  decideGradingEditorReset,
  computeLiveSessionMaxPoints,
  rubricScoresEqual,
  runInWaves,
  validateNumericScore,
  validateRubricAndTotal,
} from '../shared/gradingRules';
import {
  buildScriptMarks,
  computeScoreStats,
  mergeAiFeedback,
} from '../shared/markedScript';
import {
  AnimatedAccordion,
  AnimatedProgressBar,
} from './motion';
import {
  PanelToggle,
  StatusPill,
  ToolbarPrimaryButton,
  ToolbarSecondaryButton,
  ToolbarSelect,
  ToolbarTitle,
  useWorkspaceMinWidth,
  useWorkspacePanelState,
  WorkspacePanel,
  WorkspaceShell,
  WorkspaceToolbar,
  WS_CONTROL_H,
  WS_CONTROL_RADIUS,
} from './workspace';
import {
  downloadTextFile,
  formatIsoTimestamp,
  isSafeHttpUrl,
  percentToLetter,
} from '../utils/formatters';
import { ConfirmDialog, EmptyState, ErrorState, ForbiddenState } from './states';
import { MarkedAnswerScript } from './grading/MarkedAnswerScript';
import { InteractiveSubmissionView } from './grading/InteractiveSubmissionView';
import { GradingInspector, GradingInspectorTab, useGradingMessage } from './grading/GradingInspector';
import { isInteractiveAssignment } from '../shared/interactiveAssignment';
import { supportsBatchPreGrade } from '../shared/batchPreGrading';
import { useT, type TKey } from '../i18n';
import {
  BulkPublishModal,
  PaperExtractModal,
  PublishConfirmModal,
  UnsavedChangesModal,
} from './grading/GradingModals';
import { BatchPreGradeModal } from './grading/BatchPreGradeModal';
import { BatchPreGradeStatusBar } from './grading/BatchPreGradeStatusBar';
import { GradingToolbarMenu, type GradingMenuGroup } from './grading/GradingToolbarMenu';
import { ParticipantRailFilters } from './grading/ParticipantRailFilters';
import { ParticipantRailRow } from './grading/ParticipantRailRow';
import { AcceptHighConfidenceModal } from './grading/AcceptHighConfidenceModal';
import { useClassSelectionLabel } from './course/ClassFilterSelect';
import { useCourseSections } from './course/useCourseSections';
import { filterBySection, type SectionSelection } from '../shared/penilaianSort';
import { countRosterBySection, effectiveSectionSelection } from '../shared/rosterView';
import { MatrixApprovalGateModal } from './grading/MatrixApprovalGateModal';
import { CriterionTracesPanel } from './grading/CriterionTracesPanel';
import { GitBranch } from 'lucide-react';
import type { CriterionAiTrace } from '../types/lms';
import { BatchAiSuggestionCard } from './grading/BatchAiSuggestionCard';
import {
  hasPendingAiSuggestion,
  isHighConfidenceSuggestion,
} from '../shared/batchPreGrading';
import { loadAiImportedSubmissionIds } from '../shared/aiGradingImport';
import { ExportForAiGradingModal } from './grading/ExportForAiGradingModal';
import { ImportGradedJsonModal } from './grading/ImportGradedJsonModal';
import { Select } from './ui/controls';
import { buildLiveGradingItems, buildStudioQueue, liveGradingItemId, type StudioQueueItem, type StudioQueueKind } from '../shared/gradingStudioQueue';
import type { LiveAttemptTarget } from '../shared/navigation';
import { LiveAttemptAnswersPane, LiveAttemptInspector, LiveAttemptQueueRow, type LiveGradeDraft } from './grading/LiveAttemptGrading';

interface GradingQueueViewProps {
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
  initialLiveAttempt?: LiveAttemptTarget;
  allAssignmentsCount?: number;
  needsGradingCount?: number;
  returnToLabel?: string;
  onReturnTo?: () => void;
  onSelectAllAssignments?: () => void;
}

const SEVERITY_LABEL_KEY: Record<AnnotationSeverity, TKey> = {
  minor: 'aiReview.severity.minor',
  major: 'aiReview.severity.major',
  positive: 'aiReview.severity.positive',
};

function severityChipClass(severity?: AnnotationSeverity): string {
  if (severity === 'major') {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30';
  }
  if (severity === 'positive') {
    return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30';
  }
  return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30';
}

export const GradingQueueView: React.FC<GradingQueueViewProps> = ({
  initialCourseId,
  initialAssignmentId,
  initialSubmissionId,
  initialLiveAttempt,
  allAssignmentsCount,
  returnToLabel,
  onReturnTo,
  onSelectAllAssignments,
}) => {
  const {
    role,
    courses,
    assignments,
    submissions,
    students,
    liveSessions,
    courseSectionsByCourse,
    studentSectionsByCourse,
    gradeLiveAttempt,
    releaseLiveSessionResults,
    applyUpdatedSubmission,
    submitAssignment,
    gradeSubmission,
    releaseSubmission,
    republishSubmission,
    unreleaseSubmission,
    releaseBatchForCourseOrAssignment,
    overrideSubmissionGrade,
    addSubmissionAnnotation,
    updateSubmissionAnnotation,
    deleteSubmissionAnnotation,
    reviewSubmissionAiDraft,
    flagAIMissedError,
    sendReminder,
    remindedKeys,
    navigate,
    pushToast,
    refreshWorkspace,
    exportGradebookCsv,
  } = useLMS();
  const { openPreview } = useFilePreview();
  const t = useT();
  const localizeMessage = useGradingMessage();

  // Resolve initial course & assignment
  const initialSubObj = initialSubmissionId
    ? submissions.find((s) => s.id === initialSubmissionId)
    : undefined;
  const resolvedInitialAssignmentId =
    initialAssignmentId ??
    initialSubObj?.assignmentId ??
    assignments.find((a) => !initialCourseId || a.courseId === initialCourseId)?.id ??
    assignments[0]?.id ??
    '';
  const resolvedInitialCourseId =
    initialCourseId ??
    initialSubObj?.courseId ??
    assignments.find((a) => a.id === initialAssignmentId)?.courseId ??
    'all';

  const [courseFilter, setCourseFilter] = useState<string>(resolvedInitialCourseId);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    resolvedInitialAssignmentId
  );

  const appliedInitialSubmissionIdRef = useRef<string | undefined>(
    initialSubObj?.studentId ? initialSubmissionId : undefined
  );

  // Sync route-level initial filters when navigating directly to a course/assignment/submission
  useEffect(() => {
    setCourseFilter(resolvedInitialCourseId);
    if (initialAssignmentId) {
      setSelectedAssignmentId(initialAssignmentId);
    }
    if (initialSubmissionId && initialSubObj?.studentId) {
      appliedInitialSubmissionIdRef.current = initialSubmissionId;
      setSelectedStudentId(initialSubObj.studentId);
    } else if (!initialSubmissionId) {
      appliedInitialSubmissionIdRef.current = undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCourseId, initialAssignmentId, initialSubmissionId, initialLiveAttempt?.sessionId, initialLiveAttempt?.studentId]);

  // If submissions arrive after mount (e.g. direct deep link / new tab), select the target student once.
  useEffect(() => {
    if (!initialSubmissionId) return;
    if (appliedInitialSubmissionIdRef.current === initialSubmissionId) return;
    const match = submissions.find((s) => s.id === initialSubmissionId);
    if (match?.studentId) {
      appliedInitialSubmissionIdRef.current = initialSubmissionId;
      setSelectedStudentId(match.studentId);
    }
  }, [initialSubmissionId, submissions]);

  // Unified 3-pane workspace state (persisted desktop inline + mobile drawers)
  const leftPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:grading:left',
    defaultOpen: true,
  });
  const rightPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:grading:right',
    defaultOpen: true,
  });

  // Compact desktop (1024-1179px): narrower panes, one side pane at a time, inspector
  // collapsed by default so the essay keeps a readable width. Toolbar drops the center switch.
  const isWideStudio = useWorkspaceMinWidth(1180);
  const compactStudio = leftPanel.isDesktop && !isWideStudio;
  const wasCompactStudioRef = useRef(false);
  const prevPanelsOpenRef = useRef({ left: leftPanel.isOpen, right: rightPanel.isOpen });
  useEffect(() => {
    const prev = prevPanelsOpenRef.current;
    prevPanelsOpenRef.current = { left: leftPanel.isOpen, right: rightPanel.isOpen };
    if (!compactStudio) {
      wasCompactStudioRef.current = false;
      return;
    }
    if (!wasCompactStudioRef.current) {
      wasCompactStudioRef.current = true;
      if (rightPanel.isOpen) rightPanel.close();
      return;
    }
    if (leftPanel.isOpen && rightPanel.isOpen) {
      if (!prev.right) leftPanel.close();
      else rightPanel.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compactStudio, leftPanel.isOpen, rightPanel.isOpen]);

  const [showInstructions, setShowInstructions] = useState(false);
  const [exportingGrades, setExportingGrades] = useState(false);

  // Filter / search / sort state
  const [queueFilter, setQueueFilter] = useState<GradingQueueFilter>('all');
  const [queueKind, setQueueKind] = useState<StudioQueueKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<GradingQueueSort>('name-asc');
  const [classFilter, setClassFilter] = useState<SectionSelection>('all');
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<GradingInspectorTab>('grade');
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // External AI Export / Import modals & local "Impor AI" markers
  const [aiExportModalOpen, setAiExportModalOpen] = useState(false);
  const [aiImportModalOpen, setAiImportModalOpen] = useState(false);
  const [aiImportedIds, setAiImportedIds] = useState<Set<string>>(() => new Set());
  const [importedFilterIds, setImportedFilterIds] = useState<Set<string> | null>(null);
  const routeLiveId = initialLiveAttempt ? liveGradingItemId(initialLiveAttempt) : undefined;
  const [selectedLiveId, setSelectedLiveId] = useState(routeLiveId);
  const [liveDraft, setLiveDraft] = useState<LiveGradeDraft | null>(null);
  const [savingLive, setSavingLive] = useState(false);
  const [releaseLiveOpen, setReleaseLiveOpen] = useState(false);
  const [releasingLive, setReleasingLive] = useState(false);

  useEffect(() => {
    setSelectedLiveId(routeLiveId);
    setLiveDraft(null);
    setReleaseLiveOpen(false);
    if (!routeLiveId && !initialSubmissionId && !initialAssignmentId) return;
    setQueueKind('all');
    setQueueFilter('all');
    setSearchQuery('');
    setClassFilter('all');
    setImportedFilterIds(null);
  }, [routeLiveId, initialAssignmentId, initialSubmissionId]);

  // Findings & inline mark focus sync
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const [findingsTrayOpen, setFindingsTrayOpen] = useState(true);
  const [rejectedOpen, setRejectedOpen] = useState(false);
  const [manualFormOpen, setManualFormOpen] = useState(false);
  const [feedbackFocusSignal, setFeedbackFocusSignal] = useState(0);

  // Enrolled participants fetched from server for the active assignment
  const [enrolledStudents, setEnrolledStudents] = useState<StudentProfile[]>(students);
  const [participantsLoading, setParticipantsLoading] = useState(false);

  const visibleAssignments = useMemo(
    () =>
      courseFilter === 'all'
        ? assignments
        : assignments.filter((a) => a.courseId === courseFilter),
    [assignments, courseFilter]
  );

  const activeAssignment = useMemo(
    () =>
      visibleAssignments.find((a) => a.id === selectedAssignmentId) ??
      visibleAssignments[0] ??
      null,
    [visibleAssignments, selectedAssignmentId]
  );

  // Keep selectedAssignmentId synchronized when course filter changes
  useEffect(() => {
    if (activeAssignment && activeAssignment.id !== selectedAssignmentId) {
      setSelectedAssignmentId(activeAssignment.id);
    }
  }, [activeAssignment, selectedAssignmentId]);

  // Load local "Impor AI" markers whenever active assignment changes
  useEffect(() => {
    if (!activeAssignment) {
      setAiImportedIds(new Set());
      setImportedFilterIds(null);
      return;
    }
    setAiImportedIds(new Set(loadAiImportedSubmissionIds(activeAssignment.id)));
    setImportedFilterIds(null);
  }, [activeAssignment?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch enrolled participants for active assignment
  useEffect(() => {
    if (!activeAssignment || role !== 'dosen') {
      setEnrolledStudents([]);
      return;
    }
    let cancelled = false;
    setParticipantsLoading(true);
    void api.assignments.getParticipants(activeAssignment.id).then((res) => {
      if (cancelled) return;
      setParticipantsLoading(false);
      if (res.ok) {
        setEnrolledStudents(res.data.participants.map((p) => p.student));
        for (const p of res.data.participants) {
          if (p.submission) applyUpdatedSubmission(p.submission);
        }
      } else {
        setEnrolledStudents(students);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAssignment?.id, role]); // eslint-disable-line react-hooks/exhaustive-deps

  const participantRows = useMemo<AssignmentParticipantRow[]>(() => {
    if (!activeAssignment) return [];
    const roster = enrolledStudents.length > 0 ? enrolledStudents : students;
    return buildAssignmentParticipants({
      assignment: activeAssignment,
      students: roster,
      submissions,
    });
  }, [activeAssignment, enrolledStudents, students, submissions]);

  // Class (A/B) view: lecturers only. Students never get class data.
  const classEnabled = role === 'dosen';
  const classCourseId = courseFilter === 'all' ? activeAssignment?.courseId ?? '' : courseFilter;
  const { sections: courseClasses } = useCourseSections(classCourseId, classEnabled && Boolean(classCourseId));
  const liveItems = useMemo(() => buildLiveGradingItems({
    sessions: liveSessions,
    students,
    courses,
    courseId: courseFilter === 'all' ? undefined : courseFilter,
    courseSections: courseSectionsByCourse,
    studentSections: studentSectionsByCourse,
  }), [liveSessions, students, courses, courseFilter, courseSectionsByCourse, studentSectionsByCourse]);
  const hasClasses = classEnabled && courseClasses.length > 0;
  const activeClass: SectionSelection = hasClasses
    ? effectiveSectionSelection(
        classFilter,
        courseClasses.map((sec) => sec.id)
      )
    : 'all';
  const classLabelOf = useClassSelectionLabel(courseClasses);
  const classCounts = useMemo(
    () => countRosterBySection([
      ...(queueKind === 'live_attempt' ? [] : participantRows.map((row) => ({ sectionId: row.student.sectionId ?? null }))),
      ...(queueKind === 'submission' ? [] : liveItems.filter((item) => item.session.courseId === classCourseId)),
    ]),
    [participantRows, queueKind, liveItems, classCourseId]
  );
  // Rows in the chosen class. Progress, average and batch counts follow this list.
  const classRows = useMemo(
    () => (activeClass === 'all' ? participantRows : filterBySection(
      participantRows.map((r) => ({ r, sectionId: r.student.sectionId ?? null })),
      activeClass
    ).map((x) => x.r)),
    [participantRows, activeClass]
  );
  const showClassLabels = hasClasses && activeClass === 'all';
  const scopeLabelText = activeClass === 'all' ? t('batchPreGrade.scopeAllClasses') : classLabelOf(activeClass);

  const summaryCounts = useMemo(
    () => computeWorkspaceSummary(classRows),
    [classRows]
  );

  const scoreStats = useMemo(
    () => computeScoreStats(classRows),
    [classRows]
  );

  const queueItems = useMemo(() => buildStudioQueue(
    participantRows,
    activeClass === 'all' ? liveItems : liveItems.filter((item) => item.session.courseId === classCourseId),
    { kind: queueKind, filter: queueFilter, search: searchQuery, sort: sortBy, section: activeClass, importedIds: importedFilterIds },
  ), [participantRows, liveItems, queueKind, queueFilter, searchQuery, sortBy, activeClass, classCourseId, importedFilterIds]);
  const filteredRows = useMemo(() => queueItems.flatMap((item) => item.kind === 'submission' ? [item.row] : []), [queueItems]);

  // Selected student ID in the participant list
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    initialSubObj?.studentId ?? ''
  );

  const selectedRow = useMemo(() => {
    if (!selectedStudentId) {
      const firstNeedsGrading = filteredRows.find(
        (r) =>
          r.submission &&
          (r.submission.status === 'submitted' ||
            (r.submission.status === 'graded' && !r.submission.released))
      );
      const firstWithSubmission = filteredRows.find(
        (r) =>
          r.submission &&
          r.submission.status !== 'not_started' &&
          r.submission.status !== 'missing'
      );
      return (
        firstNeedsGrading ??
        firstWithSubmission ??
        filteredRows[0] ??
        (activeClass === 'all' ? participantRows[0] : null) ??
        null
      );
    }
    return (
      filteredRows.find((r) => r.student.id === selectedStudentId) ??
      participantRows.find((r) => r.student.id === selectedStudentId) ??
      filteredRows[0] ??
      null
    );
  }, [filteredRows, participantRows, selectedStudentId, activeClass]);

  useEffect(() => {
    if (selectedRow && selectedRow.student.id !== selectedStudentId) {
      setSelectedStudentId(selectedRow.student.id);
    }
  }, [selectedRow, selectedStudentId]);

  const selectedSub = selectedRow?.submission ?? null;
  const selectedStudent = selectedRow?.student ?? null;
  const selectedLive = selectedLiveId
    ? liveItems.find((item) => item.id === selectedLiveId)
    : !selectedRow || queueKind === 'live_attempt'
      ? queueItems.find((item) => item.kind === 'live_attempt')
      : undefined;
  const isLiveWorkspace = Boolean(selectedLiveId || selectedLive || queueKind === 'live_attempt');
  const storedLiveScore = selectedLive?.attempt.score?.toString() ?? '';
  const storedLiveFeedback = selectedLive?.attempt.feedback ?? '';
  const liveGrade = liveDraft ?? { score: storedLiveScore, feedback: storedLiveFeedback };
  const liveMaxPoints = selectedLive ? computeLiveSessionMaxPoints(selectedLive.session.elements) : 0;
  const liveScoreError = liveGrade.score.trim() && !validateNumericScore(Number(liveGrade.score), liveMaxPoints).ok
    ? t('gradingStudio.live.scoreRange', { max: liveMaxPoints }) : undefined;
  const isLiveDirty = Boolean(selectedLive && (liveGrade.score !== storedLiveScore || liveGrade.feedback !== storedLiveFeedback));
  const selectedCourse = activeAssignment
    ? courses.find((c) => c.id === activeAssignment.courseId) ?? null
    : null;

  // Local grading editor state
  const [rubricScores, setRubricScores] = useState<Record<string, number>>({});
  const [score, setScore] = useState<number>(0);
  const [feedback, setFeedback] = useState<string>('');
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');

  // Fallback manual annotation CRUD state
  const [annQuote, setAnnQuote] = useState('');
  const [annComment, setAnnComment] = useState('');
  const [annSeverity, setAnnSeverity] = useState<AnnotationSeverity>('minor');
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [editingAnnQuote, setEditingAnnQuote] = useState('');
  const [editingAnnComment, setEditingAnnComment] = useState('');
  const [editingAnnSeverity, setEditingAnnSeverity] = useState<AnnotationSeverity>('minor');

  // Override & unrelease state
  const [overrideScore, setOverrideScore] = useState<number>(0);
  const [overrideReason, setOverrideReason] = useState('');
  const [unreleaseBusy, setUnreleaseBusy] = useState(false);

  // Operation state
  const [aiBusy, setAiBusy] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<ApiError | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);

  // Modals state
  const [publishConfirmMode, setPublishConfirmMode] = useState<'publish' | 'republish' | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  // Batch AI Pre-Grading state
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [matrixGateOpen, setMatrixGateOpen] = useState(false);
  const [criterionTraces, setCriterionTraces] = useState<CriterionAiTrace[]>([]);
  const [acceptHighConfOpen, setAcceptHighConfOpen] = useState(false);
  const [assignmentBatches, setAssignmentBatches] = useState<BatchAiJob[]>([]);
  const [batchActionBusy, setBatchActionBusy] = useState(false);
  const [suggestionBusy, setSuggestionBusy] = useState(false);
  const prevBatchStatusRef = useRef<string | null>(null);

  const latestBatch = assignmentBatches[0] ?? null;

  const loadAssignmentBatches = useCallback(async () => {
    if (!activeAssignment || (role !== 'dosen' && role !== 'admin')) {
      setAssignmentBatches([]);
      return;
    }
    const res = await api.batchPreGrade.listForAssignment(
      activeAssignment.courseId,
      activeAssignment.id
    );
    if (res.ok) {
      setAssignmentBatches(res.data.batches);
    }
  }, [activeAssignment, role]);

  useEffect(() => {
    prevBatchStatusRef.current = null;
    void loadAssignmentBatches();
  }, [loadAssignmentBatches]);

  // Poll active batch status in background and sync submissions upon completion
  useEffect(() => {
    if (!latestBatch || !activeAssignment) return;
    const prevStatus = prevBatchStatusRef.current;
    prevBatchStatusRef.current = latestBatch.status;

    const wasActive = prevStatus === 'queued' || prevStatus === 'running';
    const isNowDone =
      latestBatch.status === 'completed' || latestBatch.status === 'partly_failed';

    if (wasActive && isNowDone) {
      void api.assignments.getParticipants(activeAssignment.id).then((res) => {
        if (res.ok) {
          for (const p of res.data.participants) {
            if (p.submission) applyUpdatedSubmission(p.submission);
          }
        }
      });
      void refreshWorkspace();
      pushToast(t('batchPreGrade.toast.completed'), 'success');
      return;
    }

    if (latestBatch.status !== 'queued' && latestBatch.status !== 'running') {
      return;
    }

    const timer = window.setInterval(() => {
      void api.batchPreGrade.getBatch(latestBatch.id).then((res) => {
        if (!res.ok) return;
        setAssignmentBatches((prev) => {
          const updated = res.data.batch;
          const idx = prev.findIndex((b) => b.id === updated.id);
          if (idx === -1) return [updated, ...prev];
          const next = [...prev];
          next[idx] = updated;
          return next;
        });
      });
    }, 6000);

    return () => window.clearInterval(timer);
  }, [latestBatch, activeAssignment, applyUpdatedSubmission, refreshWorkspace, pushToast, t]);

  const { highConfCount, otherPendingAiCount } = useMemo(() => {
    let high = 0;
    let other = 0;
    for (const row of classRows) {
      const sub = row.submission;
      if (!sub || !hasPendingAiSuggestion(sub)) continue;
      if (isHighConfidenceSuggestion(sub.aiDraft)) {
        high += 1;
      } else {
        other += 1;
      }
    }
    return { highConfCount: high, otherPendingAiCount: other };
  }, [classRows]);

  const handleCancelBatch = useCallback(
    async (batchId: string) => {
      setBatchActionBusy(true);
      const res = await api.batchPreGrade.cancelBatch(batchId, generateRequestId());
      setBatchActionBusy(false);
      if (!res.ok) {
        pushToast(res.error.message || t('batchPreGrade.slowOrFailedHint'), 'error');
        return;
      }
      setAssignmentBatches((prev) =>
        prev.map((b) => (b.id === res.data.batch.id ? res.data.batch : b))
      );
      pushToast(t('batchPreGrade.toast.cancelled'), 'info');
    },
    [pushToast, t]
  );

  const handleRetryBatch = useCallback(
    async (batchId: string, itemIds?: string[]) => {
      setBatchActionBusy(true);
      const res = await api.batchPreGrade.retryFailed(
        batchId,
        { itemIds },
        generateRequestId()
      );
      setBatchActionBusy(false);
      if (!res.ok) {
        pushToast(res.error.message || t('batchPreGrade.slowOrFailedHint'), 'error');
        return;
      }
      const { batch, deduplicated } = res.data;
      setAssignmentBatches((prev) => [batch, ...prev.filter((b) => b.id !== batch.id)]);
      if (deduplicated) {
        pushToast(t('batchPreGrade.toast.deduplicated'), 'info');
      } else {
        pushToast(t('batchPreGrade.toast.retried', { count: batch.totalItems }), 'success');
      }
    },
    [pushToast, t]
  );

  const handleAcceptBatchSuggestion = useCallback(async () => {
    if (!selectedSub || !activeAssignment) return;
    setSuggestionBusy(true);
    const res = await api.batchPreGrade.acceptSuggestion(
      selectedSub.id,
      generateRequestId()
    );
    setSuggestionBusy(false);
    if (!res.ok) {
      pushToast(res.error.message || t('batchPreGrade.slowOrFailedHint'), 'error');
      return;
    }
    const updated = res.data.submission;
    applyUpdatedSubmission(updated);
    const nextRubric = buildInitialRubricScores(activeAssignment, updated);
    const nextScore = updated.score ?? 0;
    const nextFeedback = updated.feedback ?? '';
    setRubricScores(nextRubric);
    setScore(nextScore);
    setFeedback(nextFeedback);
    setSavedSnapshot(
      JSON.stringify({ score: nextScore, rubricScores: nextRubric, feedback: nextFeedback })
    );
    pushToast(t('batchPreGrade.toast.accepted'), 'success');
  }, [selectedSub, activeAssignment, applyUpdatedSubmission, pushToast, t]);

  const handleEditBatchSuggestion = useCallback(() => {
    if (!selectedSub || !activeAssignment || !selectedSub.aiDraft) return;
    const draft = selectedSub.aiDraft;
    const nextRubric: Record<string, number> = { ...rubricScores };
    if (draft.rubricSuggestions && draft.rubricSuggestions.length > 0) {
      for (const item of draft.rubricSuggestions) {
        nextRubric[item.criterionId] = item.suggestedPoints;
      }
      setRubricScores(nextRubric);
    }
    if (typeof draft.suggestedScore === 'number') {
      setScore(draft.suggestedScore);
    }
    if (draft.summaryFeedback) {
      setFeedback(draft.summaryFeedback);
    }
    rightPanel.open();
    setInspectorTab('grade');
  }, [selectedSub, activeAssignment, rubricScores, rightPanel]);

  const handleDiscardBatchSuggestion = useCallback(async () => {
    if (!selectedSub) return;
    setSuggestionBusy(true);
    const res = await api.batchPreGrade.discardSuggestion(
      selectedSub.id,
      generateRequestId()
    );
    setSuggestionBusy(false);
    if (!res.ok) {
      pushToast(res.error.message || t('batchPreGrade.slowOrFailedHint'), 'error');
      return;
    }
    applyUpdatedSubmission(res.data.submission);
    pushToast(t('batchPreGrade.toast.discarded'), 'info');
  }, [selectedSub, applyUpdatedSubmission, pushToast, t]);

  const handleConfirmAcceptAllHighConf = useCallback(async () => {
    if (!activeAssignment) return;
    setBatchActionBusy(true);
    const res = await api.batchPreGrade.acceptAllHighConfidence(
      activeAssignment.courseId,
      activeAssignment.id,
      generateRequestId(),
      activeClass === 'all' ? null : activeClass
    );
    setBatchActionBusy(false);
    if (!res.ok) {
      pushToast(res.error.message || t('batchPreGrade.slowOrFailedHint'), 'error');
      return;
    }
    for (const sub of res.data.updatedSubmissions) {
      applyUpdatedSubmission(sub);
    }
    setAcceptHighConfOpen(false);
    pushToast(
      t('batchPreGrade.toast.bulkAccepted', { count: res.data.acceptedCount }),
      'success'
    );
  }, [activeAssignment, activeClass, applyUpdatedSubmission, pushToast, t]);

  const [bulkResult, setBulkResult] = useState<{
    count: number;
    skippedCount: number;
    failedCount: number;
    capped: boolean;
    results: BatchReleaseItemResult[];
  } | null>(null);
  const [paperModalOpen, setPaperModalOpen] = useState(false);

  // Unsaved-changes guard
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  // Wave-of-3 AI draft runner
  const [waveProgress, setWaveProgress] = useState<WaveProgress | null>(null);
  const [waveLabel, setWaveLabel] = useState<string>('');
  const waveAbortRef = useRef<AbortController | null>(null);
  const prevContextRef = useRef<GradingEditorContextKey | null>(null);
  const [resubmittedNotice, setResubmittedNotice] = useState(false);

  // Reset editor when switching submission/student/assignment OR when a student resubmits
  useEffect(() => {
    if (!activeAssignment) return;
    const nextContext: GradingEditorContextKey = {
      submissionId: selectedSub?.id,
      studentId: selectedStudent?.id,
      assignmentId: activeAssignment.id,
      revisionCount: selectedSub?.revisions.length ?? 0,
      submittedAt: selectedSub?.submittedAt,
    };
    const decision = decideGradingEditorReset(prevContextRef.current, nextContext);
    prevContextRef.current = nextContext;
    if (!decision.shouldReset) return;

    const initRubric = buildInitialRubricScores(activeAssignment, selectedSub);
    const sum = Object.values(initRubric).reduce((a, b) => a + b, 0);
    const initScore = selectedSub?.score ?? sum;
    const initFeedback = selectedSub?.feedback ?? '';
    setRubricScores(initRubric);
    setScore(initScore);
    setFeedback(initFeedback);
    setOverrideScore(selectedSub?.overrideScore ?? initScore);
    setOverrideReason(selectedSub?.overrideReason ?? '');
    setPublishError(null);
    setEditingAnnId(null);
    setActiveMarkId(null);
    setManualFormOpen(false);
    setSavedSnapshot(
      JSON.stringify({ score: initScore, rubricScores: initRubric, feedback: initFeedback })
    );
    if (decision.resubmitted) {
      setResubmittedNotice(true);
      pushToast(
        t('gradingQueue.toast.resubmitted'),
        'info'
      );
    } else {
      setResubmittedNotice(false);
    }
  }, [
    selectedSub?.id,
    selectedStudent?.id,
    activeAssignment?.id,
    selectedSub?.revisions.length,
    selectedSub?.submittedAt,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  const currentSnapshot = useMemo(
    () => JSON.stringify({ score, rubricScores, feedback }),
    [score, rubricScores, feedback]
  );

  const isDirty = isLiveWorkspace ? isLiveDirty : Boolean(selectedSub && savedSnapshot && currentSnapshot !== savedSnapshot);

  // Warn browser tab close when unsaved changes exist
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const guardUnsaved = useCallback(
    (action: () => void) => {
      if (savingLive || releasingLive || releaseLiveOpen) return;
      if (isDirty) {
        setPendingNavAction(() => action);
        return;
      }
      action();
    },
    [isDirty, savingLive, releasingLive, releaseLiveOpen]
  );

  // Score validations
  const draftScoreValidation = useMemo(() => {
    if (!activeAssignment) return { ok: true };
    return validateRubricAndTotal({
      score,
      rubric: activeAssignment.rubric,
      rubricScores,
      maxPoints: activeAssignment.points,
      requireAllCriteria: false,
    });
  }, [activeAssignment, score, rubricScores]);

  const publishScoreValidation = useMemo(() => {
    if (!activeAssignment) return { ok: true };
    return validateRubricAndTotal({
      score,
      rubric: activeAssignment.rubric,
      rubricScores,
      maxPoints: activeAssignment.points,
      requireAllCriteria: activeAssignment.rubric.length > 0,
    });
  }, [activeAssignment, score, rubricScores]);

  const missingCriteriaCount = useMemo(() => {
    if (!activeAssignment) return 0;
    return activeAssignment.rubric.filter((c) => rubricScores[c.id] === undefined).length;
  }, [activeAssignment, rubricScores]);

  const selectedReadiness = useMemo(() => {
    if (!selectedSub || !activeAssignment) return null;
    return checkSubmissionPublishReadiness({
      submission: {
        ...selectedSub,
        score,
        rubricScores,
      },
      assignment: activeAssignment,
    });
  }, [selectedSub, activeAssignment, score, rubricScores]);

  const isReleasedScoreOrRubricChanged = useMemo(() => {
    if (!selectedSub?.released) return false;
    return (
      selectedSub.score !== score ||
      !rubricScoresEqual(selectedSub.rubricScores ?? null, rubricScores)
    );
  }, [selectedSub, score, rubricScores]);

  const releasedDraftBlocked = useMemo(() => {
    if (!selectedSub?.released) return false;
    if (!publishScoreValidation.ok) return true;
    if (isReleasedScoreOrRubricChanged && !selectedReadiness?.ready) return true;
    return false;
  }, [
    selectedSub?.released,
    publishScoreValidation.ok,
    isReleasedScoreOrRubricChanged,
    selectedReadiness,
  ]);

  const publishDisabledReason = useMemo(() => {
    if (!draftScoreValidation.ok) {
      return draftScoreValidation.error;
    }
    if (missingCriteriaCount > 0 && activeAssignment) {
      return t('gradingQueue.completeRubric', { count: activeAssignment.rubric.length });
    }
    if (!publishScoreValidation.ok) {
      return publishScoreValidation.error;
    }
    if (selectedReadiness && !selectedReadiness.ready) {
      return selectedReadiness.reasons[0];
    }
    return undefined;
  }, [
    activeAssignment,
    draftScoreValidation,
    missingCriteriaCount,
    publishScoreValidation,
    selectedReadiness,
    t,
  ]);

  const currentFilteredIndex = queueItems.findIndex((item) => item.kind === 'live_attempt'
    ? item.id === selectedLive?.id
    : !isLiveWorkspace && item.row.student.id === selectedRow?.student.id);

  const selectQueueItem = useCallback((item: StudioQueueItem) => {
    setLiveDraft(null);
    setSelectedLiveId(item.kind === 'live_attempt' ? item.id : undefined);
    if (item.kind === 'submission') setSelectedStudentId(item.row.student.id);
  }, []);

  // Switching class keeps the open student only if they belong to the new class.
  const handleClassChange = useCallback(
    (next: SectionSelection) => {
      guardUnsaved(() => {
        setClassFilter(next);
        if (next !== 'all' && selectedLive && (
          selectedLive.session.courseId !== classCourseId || !filterBySection([selectedLive], next).length
        )) setSelectedLiveId(undefined);
        const stays =
          next === 'all' ||
          filterBySection(
            participantRows.map((r) => ({ r, sectionId: r.student.sectionId ?? null })),
            next
          ).some((x) => x.r.student.id === selectedRow?.student.id);
        if (!stays) setSelectedStudentId('');
      });
    },
    [guardUnsaved, participantRows, selectedRow?.student.id, selectedLive, classCourseId]
  );

  const goToRelative = useCallback(
    (delta: number) => {
      const nextIdx = currentFilteredIndex + delta;
      const target = queueItems[nextIdx];
      if (target) guardUnsaved(() => selectQueueItem(target));
    },
    [currentFilteredIndex, queueItems, guardUnsaved, selectQueueItem]
  );

  // Smart auto-advance (Laras v1 parity): jump to next ungraded/unreleased student, wrapping around, else next row
  const advanceIfEnabled = useCallback(() => {
    if (!autoAdvance || queueItems.length <= 1) return;
    const ordered = [
      ...queueItems.slice(currentFilteredIndex + 1),
      ...queueItems.slice(0, Math.max(0, currentFilteredIndex)),
    ];
    const nextUngraded = ordered.find((item) => item.kind === 'live_attempt'
      ? item.status !== 'published'
      : item.row.submission?.status === 'submitted' ||
        (item.row.submission?.status === 'graded' && !item.row.submission.released));
    const target = nextUngraded ?? queueItems[currentFilteredIndex + 1];
    if (target) selectQueueItem(target);
  }, [autoAdvance, currentFilteredIndex, queueItems, selectQueueItem]);

  const handleSaveDraft = useCallback(async (): Promise<boolean> => {
    if (!selectedSub || !activeAssignment || savingDraft || publishing) return false;
    if (!draftScoreValidation.ok) {
      pushToast(
        draftScoreValidation.error ? localizeMessage(draftScoreValidation.error) : t('gradingQueue.checkScoreRubric'),
        'error'
      );
      return false;
    }
    if (releasedDraftBlocked) {
      pushToast(
        publishDisabledReason
          ? localizeMessage(publishDisabledReason)
          : t('gradingQueue.completeBeforeEdit'),
        'error'
      );
      return false;
    }
    setSavingDraft(true);
    setPublishError(null);
    const res = await gradeSubmission(selectedSub.id, score, rubricScores, feedback, false);
    setSavingDraft(false);
    if (res.ok) {
      setSavedSnapshot(JSON.stringify({ score, rubricScores, feedback }));
      setHistoryRefreshKey((k) => k + 1);
      return true;
    }
    setPublishError(res.error);
    return false;
  }, [
    activeAssignment,
    draftScoreValidation,
    feedback,
    gradeSubmission,
    publishDisabledReason,
    publishing,
    localizeMessage,
    pushToast,
    releasedDraftBlocked,
    t,
    rubricScores,
    savingDraft,
    score,
    selectedSub,
  ]);

  const handleSaveLive = useCallback(async (): Promise<boolean> => {
    if (!selectedLive || savingLive || releasingLive || releaseLiveOpen) return false;
    if (!isLiveDirty) return true;
    if (!liveGrade.score.trim() || liveScoreError) {
      pushToast(t('gradingStudio.live.scoreRange', { max: liveMaxPoints }), 'error');
      return false;
    }
    setSavingLive(true);
    try {
      const saved = await gradeLiveAttempt(selectedLive.session.id, selectedLive.attempt.studentId, Number(liveGrade.score), liveGrade.feedback);
      if (saved) setLiveDraft(null);
      return saved;
    } finally {
      setSavingLive(false);
    }
  }, [selectedLive, savingLive, releasingLive, releaseLiveOpen, isLiveDirty, liveGrade.score, liveGrade.feedback, liveScoreError, gradeLiveAttempt, liveMaxPoints, pushToast, t]);

  const handleSaveSelected = isLiveWorkspace ? handleSaveLive : handleSaveDraft;

  const handleReleaseLive = async () => {
    if (!selectedLive || selectedLive.session.status !== 'completed' || selectedLive.session.resultsReleasedAt || isLiveDirty || savingLive || releasingLive) return;
    setReleasingLive(true);
    try {
      if (await releaseLiveSessionResults(selectedLive.session.id)) setReleaseLiveOpen(false);
    } finally {
      setReleasingLive(false);
    }
  };

  // Keyboard shortcuts: J/K, [/], Alt+Up/Down for prev/next, G for final score, Cmd/Ctrl+S for save draft
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (isLiveWorkspace ? selectedLive : selectedSub) {
          e.preventDefault();
          void handleSaveSelected();
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditingField =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        goToRelative(-1);
        return;
      }
      if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        goToRelative(1);
        return;
      }
      if (isEditingField || e.metaKey || e.ctrlKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      if (lower === '[' || lower === 'k') {
        e.preventDefault();
        goToRelative(-1);
      } else if (lower === ']' || lower === 'j') {
        e.preventDefault();
        goToRelative(1);
      } else if (lower === 'g') {
        rightPanel.open();
        setInspectorTab('grade');
        const el = document.getElementById('grading-final-score-input');
        if (el instanceof HTMLInputElement) {
          e.preventDefault();
          el.focus();
          el.select();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToRelative, handleSaveSelected, isLiveWorkspace, rightPanel, selectedLive, selectedSub]);

  const handleSelectRubricLevel = (critId: string, pts: number | undefined) => {
    const next = { ...rubricScores };
    if (pts === undefined) {
      delete next[critId];
    } else {
      next[critId] = pts;
    }
    setRubricScores(next);
    setScore(Object.values(next).reduce((a, b) => a + b, 0));
  };

  // Non-destructive AI feedback merge (v1 parity)
  const handleMergeAiFeedback = useCallback(
    (aiText: string) => {
      if (!aiText.trim()) return;
      setFeedback((prev) => mergeAiFeedback(prev, aiText));
      setInspectorTab('grade');
      rightPanel.open();
      setFeedbackFocusSignal((n) => n + 1);
      pushToast(t('gradingQueue.toast.aiMerged'), 'info');
    },
    [pushToast, rightPanel, t]
  );

  // Load per-criterion AI traces whenever the selected submission changes
  useEffect(() => {
    if (!selectedSub || !selectedSub.aiDraft) {
      setCriterionTraces([]);
      return;
    }
    if (Array.isArray(selectedSub.aiDraft.criterionTraces) && selectedSub.aiDraft.criterionTraces.length > 0) {
      setCriterionTraces(selectedSub.aiDraft.criterionTraces);
    }
    let cancelled = false;
    api.gradingContextMatrix.getSubmissionTraces(selectedSub.id).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data.traces.length > 0) {
        setCriterionTraces(res.data.traces);
      } else if (!selectedSub.aiDraft?.criterionTraces?.length) {
        setCriterionTraces([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedSub?.id, selectedSub?.aiDraft?.generatedAt]);

  // Bound AI draft generation (enforces Grading Context Matrix approval gate)
  const handleGenerateAiDraft = async () => {
    if (!selectedSub || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await api.ai.draftEvaluation({ submissionId: selectedSub.id }, generateRequestId());
      if (!res.ok) {
        if (res.error.status === 409 || res.error.code === 'MATRIX_APPROVAL_REQUIRED') {
          setMatrixGateOpen(true);
          return;
        }
        throw res.error;
      }
      const data = res.data;
      if (data.submission) {
        applyUpdatedSubmission(data.submission);
      }
      pushToast(t('gradingQueue.toast.aiDraftCreated'), 'success');
      setInspectorTab('ai_draft');
      rightPanel.open();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('gradingQueue.toast.aiDraftFailed'), 'error');
    } finally {
      setAiBusy(false);
    }
  };

  // Wave-of-3 bulk AI drafting
  const runBulkAiDraftWave = async (targets: Submission[], label: string) => {
    if (targets.length === 0) {
      pushToast(t('gradingQueue.toast.noAiTargets'), 'info');
      return;
    }
    const controller = new AbortController();
    waveAbortRef.current = controller;
    setWaveLabel(label);

    const summary = await runInWaves(
      targets,
      3,
      async (sub, signal) => {
        const res = await api.ai.draftEvaluation(
          { submissionId: sub.id },
          generateRequestId(),
          signal
        );
        if (!res.ok) throw res.error;
        if (res.data.submission) applyUpdatedSubmission(res.data.submission);
      },
      {
        signal: controller.signal,
        onProgress: (p) => setWaveProgress(p),
      }
    );

    waveAbortRef.current = null;
    if (summary.cancelled) {
      pushToast(
        t('gradingQueue.toast.aiWaveCancelled', { done: summary.succeeded, failed: summary.failed }),
        'info'
      );
    } else if (summary.failed > 0) {
      pushToast(
        t('gradingQueue.toast.aiWaveDone', { succeeded: summary.succeeded, failed: summary.failed }),
        'error'
      );
    } else {
      pushToast(t('gradingQueue.toast.aiWaveSuccess', { count: summary.succeeded }), 'success');
    }
  };

  const cancelWave = () => {
    waveAbortRef.current?.abort();
  };

  const submittedWithoutOrPendingAi = useMemo(
    () =>
      participantRows
        .filter(
          (r) =>
            r.submission &&
            (r.submission.status === 'submitted' || r.submission.status === 'graded') &&
            !r.submission.released
        )
        .map((r) => r.submission!),
    [participantRows]
  );

  const staleDraftSubmissions = useMemo(
    () =>
      participantRows
        .filter((r) => r.submission && r.readiness?.isStale)
        .map((r) => r.submission!),
    [participantRows]
  );

  // Batch publish stats for BulkPublishModal
  const bulkStats = useMemo(() => {
    let readyCount = 0;
    let pendingSubs = 0;
    let totalPendingFindings = 0;
    for (const row of participantRows) {
      const sub = row.submission;
      if (!sub || sub.status !== 'graded' || sub.released) continue;
      if (row.readiness?.ready) {
        readyCount++;
      } else if (
        row.readiness &&
        !row.readiness.isStale &&
        row.readiness.pendingFindingsCount > 0 &&
        activeAssignment
      ) {
        const readyIfApproved = checkSubmissionPublishReadiness({
          submission: sub,
          assignment: activeAssignment,
          approvePendingFindings: true,
        });
        if (readyIfApproved.ready) {
          pendingSubs++;
          totalPendingFindings += row.readiness.pendingFindingsCount;
        }
      }
    }
    return { readyCount, pendingSubs, totalPendingFindings };
  }, [participantRows, activeAssignment]);

  const studentNameById = useMemo(
    () => new Map(participantRows.map((r) => [r.student.id, `${r.student.name} (${r.student.nim})`])),
    [participantRows]
  );

  // Confirm single publish / republish
  const executeSinglePublish = async () => {
    if (!selectedSub || !publishConfirmMode || publishing) return;
    setPublishing(true);
    setPublishError(null);
    const reqId = generateRequestId();

    if (publishConfirmMode === 'republish') {
      if (isDirty) {
        const saved = await gradeSubmission(selectedSub.id, score, rubricScores, feedback, false);
        if (!saved.ok) {
          setPublishing(false);
          setPublishError(saved.error);
          return;
        }
      }
      const res = await republishSubmission(selectedSub.id, reqId);
      setPublishing(false);
      if (res.ok) {
        setSavedSnapshot(JSON.stringify({ score, rubricScores, feedback }));
        setPublishConfirmMode(null);
        setHistoryRefreshKey((k) => k + 1);
        advanceIfEnabled();
      } else {
        setPublishError(res.error);
      }
      return;
    }

    const res =
      isDirty || selectedSub.status !== 'graded'
        ? await gradeSubmission(selectedSub.id, score, rubricScores, feedback, true, reqId)
        : await releaseSubmission(selectedSub.id, reqId);
    setPublishing(false);
    if (res.ok) {
      setSavedSnapshot(JSON.stringify({ score, rubricScores, feedback }));
      setPublishConfirmMode(null);
      setHistoryRefreshKey((k) => k + 1);
      advanceIfEnabled();
    } else {
      setPublishError(res.error);
    }
  };

  const handleUnrelease = async () => {
    if (!selectedSub || unreleaseBusy) return;
    setUnreleaseBusy(true);
    const res = await unreleaseSubmission(
      selectedSub.id,
      'Dibatalkan oleh dosen untuk revisi nilai'
    );
    setUnreleaseBusy(false);
    if (res.ok) {
      setHistoryRefreshKey((k) => k + 1);
    }
  };

  const handleBulkPublishConfirm = async (approvePendingFindings: boolean) => {
    if (!activeAssignment || publishing) return;
    setPublishing(true);
    setPublishError(null);
    const res = await releaseBatchForCourseOrAssignment(
      activeAssignment.courseId,
      activeAssignment.id,
      generateRequestId(),
      {
        approvePendingFindings,
        continueOnError: true,
      }
    );
    setPublishing(false);
    if (res.ok) {
      setBulkResult(res.data);
      setHistoryRefreshKey((k) => k + 1);
    } else {
      setPublishError(res.error);
    }
  };

  const handleDownloadAttachment = async () => {
    if (!selectedSub || downloadBusy) return;
    setDownloadBusy(true);
    const res = await api.grading.getAttachmentDownload(selectedSub.id);
    setDownloadBusy(false);
    if (!res.ok) {
      pushToast(res.error.message || t('gradingQueue.toast.downloadFailed'), 'error');
      return;
    }
    if (res.data.signedUrl) {
      const a = document.createElement('a');
      a.href = res.data.signedUrl;
      a.download = res.data.fileName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else if (typeof res.data.inlineContent === 'string') {
      downloadTextFile(res.data.fileName, res.data.inlineContent);
    }
  };

  const handleAddAnnotationManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSub || !annQuote.trim() || !annComment.trim()) return;
    await addSubmissionAnnotation(selectedSub.id, annQuote.trim(), annComment.trim(), annSeverity);
    setAnnQuote('');
    setAnnComment('');
    setAnnSeverity('minor');
    setManualFormOpen(false);
  };

  const handleCommitAnnotationEdit = async (annotationId: string) => {
    if (!selectedSub || !editingAnnComment.trim()) return;
    await updateSubmissionAnnotation(selectedSub.id, annotationId, {
      quote: editingAnnQuote.trim(),
      comment: editingAnnComment.trim(),
      severity: editingAnnSeverity,
    });
    setEditingAnnId(null);
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSub || !activeAssignment || !overrideReason.trim()) return;
    const check = validateNumericScore(overrideScore, activeAssignment.points, 'Override score');
    if (!check.ok) {
      pushToast(check.error ? localizeMessage(check.error) : t('gradingQueue.toast.overrideInvalid'), 'error');
      return;
    }
    const res = await overrideSubmissionGrade(selectedSub.id, overrideScore, overrideReason.trim());
    if (res.ok) {
      setHistoryRefreshKey((k) => k + 1);
    }
  };

  const handleReviewAiFinding = async (payload: {
    action: 'approve' | 'edit' | 'reject' | 'approve_all';
    findingId?: string;
    editedComment?: string;
  }) => {
    if (!selectedSub) return;
    setReviewBusy(true);
    await reviewSubmissionAiDraft(selectedSub.id, payload);
    setReviewBusy(false);
  };

  // Unified inline script marks (active AI findings + lecturer annotations)
  const scriptMarks = useMemo(() => {
    if (!selectedSub) return [];
    return buildScriptMarks(selectedSub, {
      isAiStale: Boolean(selectedReadiness?.isStale),
      includeRejected: false,
    });
  }, [selectedSub, selectedReadiness?.isStale]);

  const rejectedAiFindings = useMemo(
    () => (selectedSub?.aiDraft?.findings ?? []).filter((f) => f.status === 'rejected'),
    [selectedSub?.aiDraft?.findings]
  );

  const pendingFindingsForSelected = countDraftFindings(selectedSub?.aiDraft).pending;

  const avgPct =
    scoreStats.averageScore !== null && activeAssignment && activeAssignment.points > 0
      ? Math.round((scoreStats.averageScore / activeAssignment.points) * 100)
      : null;

  if (role !== 'dosen') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const courseSelectTitle =
    courseFilter === 'all'
      ? t('gradingQueue.allCourses')
      : (() => {
          const c = courses.find((x) => x.id === courseFilter);
          return c ? `${c.code} · ${c.title}` : t('gradingQueue.allCourses');
        })();
  const assignmentSelectTitle = activeAssignment
    ? t('gradingQueue.assignmentOption', {
        title: activeAssignment.title,
        points: activeAssignment.points,
      })
    : '';
  const batchNeedsAttention = Boolean(
    latestBatch &&
      (latestBatch.status === 'queued' ||
        latestBatch.status === 'running' ||
        latestBatch.status === 'failed' ||
        latestBatch.status === 'partly_failed')
  );

  const handleExportGrades = async () => {
    if (!activeAssignment || exportingGrades) return;
    setExportingGrades(true);
    try {
      const res = await exportGradebookCsv(activeAssignment.courseId, {
        scope: 'summary',
        delimiter: ',',
        ...(hasClasses && activeClass !== 'all' ? { sectionId: activeClass } : {}),
      });
      if (res.ok) {
        const blob = new Blob([res.data.csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.data.filename;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        pushToast(t('gradebook.toast.exportSuccess'), 'success');
      }
    } finally {
      setExportingGrades(false);
    }
  };

  const toolbarMenuGroups: GradingMenuGroup[] = activeAssignment
    ? [
        {
          id: 'ai',
          label: t('gradingStudio.menu.groupAi'),
          items: [
            {
              id: 'batch-pre-grade',
              label: t('gradingStudio.menu.batchPreGrade'),
              icon: <Sparkles aria-hidden="true" />,
              hidden: !supportsBatchPreGrade(activeAssignment),
              onSelect: () => setBatchModalOpen(true),
            },
            {
              id: 'context-matrix',
              label: t('gradingStudio.menu.contextMatrix'),
              icon: <GitBranch aria-hidden="true" />,
              onSelect: () =>
                navigate({
                  view: 'assignment',
                  courseId: activeAssignment.courseId,
                  assignmentId: activeAssignment.id,
                  tab: 'context_matrix',
                }),
            },
            {
              id: 'accept-high-confidence',
              label: t('gradingStudio.menu.acceptHighConf'),
              icon: <CheckCheck aria-hidden="true" />,
              disabled: highConfCount === 0,
              hint: highConfCount,
              onSelect: () => setAcceptHighConfOpen(true),
            },
            {
              id: 'update-stale',
              label: t('gradingQueue.updateStaleCount', { count: staleDraftSubmissions.length }),
              icon: <RefreshCw aria-hidden="true" />,
              hidden: staleDraftSubmissions.length === 0,
              disabled: Boolean(waveAbortRef.current),
              onSelect: () =>
                void runBulkAiDraftWave(staleDraftSubmissions, t('gradingQueue.wave.updateStale')),
            },
          ],
        },
        {
          id: 'tools',
          label: t('gradingStudio.menu.groupTools'),
          items: [
            {
              id: 'all-assignments',
              label: t('gradingStudio.menu.allAssignments'),
              icon: <List aria-hidden="true" />,
              hidden: !(compactStudio && onSelectAllAssignments),
              hint: typeof allAssignmentsCount === 'number' ? allAssignmentsCount : undefined,
              onSelect: () => guardUnsaved(() => onSelectAllAssignments?.()),
            },
            {
              id: 'brief',
              label: t('gradingStudio.menu.brief'),
              icon: <BookOpen aria-hidden="true" />,
              checked: showInstructions,
              onSelect: () => setShowInstructions((v) => !v),
            },
            {
              id: 'paper-scan',
              label: t('gradingStudio.menu.paperScan'),
              icon: <FileScan aria-hidden="true" />,
              title: t('gradingQueue.paperInputTitle'),
              onSelect: () => setPaperModalOpen(true),
            },
            {
              id: 'auto-advance',
              label: t('gradingQueue.autoAdvance'),
              icon: <SkipForward aria-hidden="true" />,
              checked: autoAdvance,
              onSelect: () => setAutoAdvance((v) => !v),
            },
            {
              id: 'export',
              label: t('gradingStudio.menu.export'),
              icon: <Download aria-hidden="true" />,
              disabled: exportingGrades,
              onSelect: () => void handleExportGrades(),
            },
            {
              id: 'gradebook',
              label: t('gradingQueue.gradeBook'),
              icon: <GraduationCap aria-hidden="true" />,
              onSelect: () =>
                navigate({ view: 'course', courseId: activeAssignment.courseId, tab: 'nilai' }),
            },
            {
              id: 'assignment-detail',
              label: t('gradingQueue.assignmentDetail'),
              icon: <ExternalLink aria-hidden="true" />,
              onSelect: () =>
                navigate({
                  view: 'assignment',
                  courseId: activeAssignment.courseId,
                  assignmentId: activeAssignment.id,
                }),
            },
          ],
        },
      ]
    : [];

  const gradingBanners = (
    <>
      {/* Collapsible Task Instructions Drawer */}
      <AnimatedAccordion open={Boolean(showInstructions && activeAssignment)}>
        {activeAssignment && (
          <div className="px-4 py-3 bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] text-xs space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" />
                <span className="font-bold text-[var(--text-ink)] truncate">
                  {t('gradingQueue.instructionsLabel')} {activeAssignment.title}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10.5px] font-mono text-[var(--text-ink-3)]">
                  {t('gradingQueue.dueMax', {
                    date: activeAssignment.dueDate,
                    time: activeAssignment.dueTime,
                    points: activeAssignment.points,
                  })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                aria-label={t('gradingQueue.closeInstructionsAria')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {activeAssignment.brief && (
              <p className="text-[var(--text-ink-2)] leading-relaxed">{activeAssignment.brief}</p>
            )}
            {activeAssignment.instructions.length > 0 && (
              <ol className="list-decimal list-inside text-[var(--text-ink-2)] space-y-0.5">
                {activeAssignment.instructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            )}
          </div>
        )}
      </AnimatedAccordion>

      {/* Batch AI Pre-Grading Status Bar */}
      {latestBatch && (
        <div className="px-3 sm:px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] shrink-0">
          <BatchPreGradeStatusBar
            batch={latestBatch}
            busy={batchActionBusy}
            onRefresh={() => void loadAssignmentBatches()}
            onCancel={(id) => void handleCancelBatch(id)}
            onRetry={(id, itemIds) => void handleRetryBatch(id, itemIds)}
          />
        </div>
      )}

      {/* Wave Progress Banner */}
      <AnimatedAccordion open={Boolean(waveProgress)}>
        {waveProgress && (
          <div className="px-4 py-2.5 bg-[var(--brand-tint-soft)] border-b border-[var(--brand-action)]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shrink-0">
            <div className="space-y-1 flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-ink)]">{waveLabel}</span>
                <span className="font-mono text-[var(--text-ink-2)] tabular-nums">
                  {waveProgress.completed}/{waveProgress.total} · {t('gradingQueue.succeeded')}{' '}
                  {waveProgress.succeeded}
                  {waveProgress.failed > 0
                    ? ` · ${t('gradingQueue.failed')} ${waveProgress.failed}`
                    : ''}
                </span>
              </div>
              <AnimatedProgressBar
                percent={
                  waveProgress.total > 0
                    ? Math.round((waveProgress.completed / waveProgress.total) * 100)
                    : 0
                }
                glow
                className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                barClassName="bg-[var(--brand-action)]"
              />
            </div>
            {waveAbortRef.current ? (
              <button
                type="button"
                onClick={cancelWave}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3" aria-hidden="true" />
                {t('gradingQueue.stop')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setWaveProgress(null)}
                aria-label={t('gradingQueue.closeBatchAria')}
                className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </AnimatedAccordion>

      {/* Operation Error Strip */}
      {publishError && (
        <div className="px-4 py-2.5 border-b border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] shrink-0">
          <ErrorState
            error={publishError}
            title={t('gradingQueue.processFailed')}
            onRetry={() => setPublishError(null)}
          />
        </div>
      )}
    </>
  );

  const gradingLeftPanel = activeAssignment || liveItems.length > 0
    ? ({ isDrawer, close }: { isDrawer: boolean; close: () => void }) => (
        <WorkspacePanel surface="muted">
          {/* Minimal Progress + Search & Filter */}
          <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5 shrink-0">
            {activeAssignment && !isLiveWorkspace && <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="font-semibold text-[var(--text-ink-2)]">
                  {scoreStats.collectedCount}/{scoreStats.totalParticipants}{' '}
                  {t('gradingQueue.collected')}
                </span>
                <span className="font-mono text-[var(--text-ink-3)]">
                  {scoreStats.averageScore !== null
                    ? t('gradingQueue.avg', { value: scoreStats.averageScore })
                    : `${scoreStats.collectionPct}%`}
                </span>
              </div>
              <AnimatedProgressBar
                percent={scoreStats.collectionPct}
                className="h-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                barClassName="bg-[var(--brand-action)]"
              />
            </div>}

            <div role="group" aria-label={t('gradingStudio.live.typeFilter')} className="flex flex-wrap gap-1">
              {([
                ['all', 'gradingQueue.filter.all'],
                ['submission', 'nav.item.tugas'],
                ['live_attempt', 'tugas.liveQueue'],
              ] as const).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={queueKind === kind}
                  onClick={() => guardUnsaved(() => {
                    setQueueKind(kind);
                    if (kind === 'live_attempt') setImportedFilterIds(null);
                    if (kind === 'submission') setSelectedLiveId(undefined);
                  })}
                  className={`rounded-lg border px-2 py-1 text-xs ${queueKind === kind
                    ? 'border-[var(--brand-action)]/35 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'}`}
                >
                  {t(label)}
                </button>
              ))}
            </div>

            <ParticipantRailFilters
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              hasClasses={hasClasses}
              classValue={activeClass}
              onClassChange={handleClassChange}
              sections={courseClasses}
              classCounts={classCounts}
              statusValue={queueFilter}
              onStatusChange={setQueueFilter}
              sortValue={sortBy}
              onSortChange={setSortBy}
            />
            {importedFilterIds && (
              <div className="mt-2 rounded-xl border border-[var(--brand-action)]/30 bg-[var(--brand-tint)]/60 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[var(--brand-text)] truncate">
                  {t('aiGrading.queue.filteredBanner', { count: filteredRows.length })}
                </span>
                <button
                  type="button"
                  onClick={() => setImportedFilterIds(null)}
                  className="shrink-0 px-2 py-0.5 rounded-lg bg-[var(--bg-surface)] text-[10.5px] font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                >
                  {t('aiGrading.queue.clearImportedFilter')}
                </button>
              </div>
            )}
          </div>

          {/* Clean Airy Participant List */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
            {participantsLoading && queueKind !== 'live_attempt' && queueItems.length === 0 ? (
              <p className="p-4 text-center text-xs text-[var(--text-ink-3)]">
                {t('common.loading')}
              </p>
            ) : queueItems.length === 0 ? (
              <p className="p-6 text-center text-xs text-[var(--text-ink-3)]">
                {t('gradingQueue.noParticipants')}
              </p>
            ) : (
              queueItems.map((item) => {
                const onSelect = () => guardUnsaved(() => {
                  selectQueueItem(item);
                  if (isDrawer) close();
                });
                if (item.kind === 'live_attempt') return (
                  <LiveAttemptQueueRow key={item.id} item={item} selected={selectedLive?.id === item.id} onSelect={onSelect} />
                );
                const { row } = item;
                return (
                  <ParticipantRailRow
                    key={item.id}
                    row={row}
                    selected={!isLiveWorkspace && selectedRow?.student.id === row.student.id}
                    showClass={showClassLabels}
                    isAiImported={Boolean(row.submission && row.submission.gradedByAi !== false && aiImportedIds.has(row.submission.id))}
                    onSelect={onSelect}
                  />
                );
              })
            )}
          </div>
        </WorkspacePanel>
      )
    : undefined;

  const gradingRightPanel = selectedLive
    ? ({ close }: { isDrawer: boolean; close: () => void }) => (
        <LiveAttemptInspector
          item={selectedLive}
          draft={liveGrade}
          maxPoints={liveMaxPoints}
          scoreError={liveScoreError}
          dirty={isLiveDirty}
          busy={savingLive || releasingLive || releaseLiveOpen}
          onChange={(draft) => {
            setSelectedLiveId(selectedLive.id);
            setLiveDraft(draft);
          }}
          onSave={() => void handleSaveLive()}
          onRelease={() => setReleaseLiveOpen(true)}
          onClose={close}
        />
      )
    : activeAssignment && !isLiveWorkspace
    ? ({ close }: { isDrawer: boolean; close: () => void }) =>
        selectedSub &&
        selectedSub.status !== 'not_started' &&
        selectedSub.status !== 'missing' ? (
          <GradingInspector
            assignment={activeAssignment}
            submission={selectedSub}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
            onCloseMobileOrRail={close}
            rubricScores={rubricScores}
            score={score}
            feedback={feedback}
            isDirty={isDirty}
            onSelectRubricLevel={handleSelectRubricLevel}
            onScoreChange={setScore}
            onFeedbackChange={setFeedback}
            onMergeAiFeedback={handleMergeAiFeedback}
            feedbackFocusSignal={feedbackFocusSignal}
            draftScoreValidation={draftScoreValidation}
            publishScoreValidation={publishScoreValidation}
            missingCriteriaCount={missingCriteriaCount}
            readiness={selectedReadiness}
            releasedDraftBlocked={releasedDraftBlocked}
            publishDisabledReason={publishDisabledReason}
            overrideScore={overrideScore}
            overrideReason={overrideReason}
            onOverrideScoreChange={setOverrideScore}
            onOverrideReasonChange={setOverrideReason}
            onSaveOverride={(e) => void handleSaveOverride(e)}
            aiBusy={aiBusy}
            reviewBusy={reviewBusy}
            savingDraft={savingDraft}
            publishing={publishing}
            unreleaseBusy={unreleaseBusy}
            autoAdvance={autoAdvance}
            onGenerateAiDraft={() => void handleGenerateAiDraft()}
            onReviewAiFinding={handleReviewAiFinding}
            onFlagMissedError={async (note) => {
              await flagAIMissedError(selectedSub.id, note);
            }}
            onSaveDraft={() => void handleSaveDraft()}
            onRequestPublish={(mode) => setPublishConfirmMode(mode)}
            onUnrelease={() => void handleUnrelease()}
            activeMarkId={activeMarkId}
            onSelectMark={setActiveMarkId}
            historyRefreshKey={historyRefreshKey}
          />
        ) : (
          <WorkspacePanel>
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2.5 bg-[var(--bg-surface)]">
              <div className="w-10 h-10 rounded-2xl bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-[var(--text-ink)]">
                {t('gradingQueue.inactiveTitle')}
              </p>
              <p className="text-[11.5px] text-[var(--text-ink-3)] max-w-[240px] leading-relaxed">
                {t('gradingQueue.inactiveDescription')}
              </p>
            </div>
          </WorkspacePanel>
        )
    : undefined;

  const gradingFooter = activeAssignment && !isLiveWorkspace ? (
    <footer className="hidden lg:flex h-7 px-3.5 bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)] items-center justify-between gap-4 text-[11px] text-[var(--text-ink-3)] shrink-0 tabular-nums">
      <div className="flex items-center gap-3 min-w-0 truncate">
        <span>
          <strong className="text-[var(--text-ink-2)]">{summaryCounts.graded}</strong>/
          {scoreStats.collectedCount} {t('gradingQueue.gradedLower')}
        </span>
        <span>·</span>
        <span>
          <strong className="text-[var(--semantic-success)]">{scoreStats.releasedCount}</strong>{' '}
          {t('gradingQueue.publishedLower')}
        </span>
        {scoreStats.averageScore !== null && (
          <>
            <span>·</span>
            <span>
              {t('gradingQueue.averageLabel')}{' '}
              <strong className="font-mono text-[var(--text-ink-2)]">
                {scoreStats.averageScore}/{activeAssignment.points}
                {avgPct !== null ? ` (${percentToLetter(avgPct)})` : ''}
              </strong>
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span>
          <kbd className="px-1 py-0.2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
            J
          </kbd>
          /
          <kbd className="px-1 py-0.2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
            K
          </kbd>{' '}
          {t('gradingQueue.shortcutMove')} ·{' '}
          <kbd className="px-1 py-0.2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
            G
          </kbd>{' '}
          {t('gradingQueue.shortcutScore')} ·{' '}
          <kbd className="px-1 py-0.2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
            ⌘S
          </kbd>{' '}
          {t('gradingQueue.shortcutDraft')}
        </span>
      </div>
    </footer>
  ) : undefined;

  return (
    <div className="w-full">
      <WorkspaceShell
        workspaceId="grading"
        variant="framed"
        className="lg:h-[calc(100vh-118px)] lg:min-h-[560px]"
        closePanelLabel={t('workspace.closePanel')}
        toolbar={
          <WorkspaceToolbar
            density="dense"
            fluid
            leading={
              <>
                <PanelToggle
                  side="left"
                  open={leftPanel.isOpen}
                  onToggle={leftPanel.toggle}
                  label={
                    leftPanel.isOpen
                      ? t('gradingQueue.hideParticipants')
                      : t('gradingQueue.showParticipants')
                  }
                />

                <ToolbarTitle as="h1" className="hidden 2xl:block shrink-0 max-w-[172px]">
                  {t('tugas.gradingStudioTitle')}
                </ToolbarTitle>

                <div className="min-w-[100px] max-w-[132px] xl:max-w-[176px] shrink">
                  <ToolbarSelect
                    ariaLabel={t('gradingQueue.filterCourseAria')}
                    title={courseSelectTitle}
                    value={courseFilter}
                    onChange={(e) => {
                      const nextCourse = e.target.value;
                      guardUnsaved(() => {
                        setCourseFilter(nextCourse);
                        setClassFilter('all');
                        setSelectedLiveId(undefined);
                        setImportedFilterIds(null);
                        setSelectedStudentId('');
                        const firstAsg =
                          nextCourse === 'all'
                            ? assignments[0]
                            : assignments.find((a) => a.courseId === nextCourse);
                        if (firstAsg) setSelectedAssignmentId(firstAsg.id);
                      });
                    }}
                    className="w-full"
                  >
                    <option value="all">{t('gradingQueue.allCourses')}</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.title}
                      </option>
                    ))}
                  </ToolbarSelect>
                </div>

                {visibleAssignments.length > 0 && queueKind !== 'live_attempt' && (
                  <div className="min-w-[120px] max-w-[160px] xl:max-w-[240px] shrink">
                    <ToolbarSelect
                      ariaLabel={t('gradingQueue.selectAssignmentAria')}
                      title={assignmentSelectTitle}
                      value={activeAssignment?.id ?? ''}
                      onChange={(e) => {
                        const nextAsgId = e.target.value;
                        guardUnsaved(() => {
                          setSelectedAssignmentId(nextAsgId);
                          setSelectedLiveId(undefined);
                          setSelectedStudentId('');
                        });
                      }}
                      className="w-full"
                    >
                      {visibleAssignments.map((a) => (
                        <option key={a.id} value={a.id}>
                          {t('gradingQueue.assignmentOption', { title: a.title, points: a.points })}
                        </option>
                      ))}
                    </ToolbarSelect>
                  </div>
                )}

                {/* Prev / Next Participant Stepper */}
                {queueItems.length > 0 && (
                  <div
                    className={`inline-flex items-center ${WS_CONTROL_H} ${WS_CONTROL_RADIUS} border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shrink-0`}
                  >
                    <button
                      type="button"
                      disabled={currentFilteredIndex <= 0}
                      onClick={() => goToRelative(-1)}
                      title={t('gradingQueue.prevParticipant')}
                      aria-label={t('gradingQueue.prevParticipantAria')}
                      className="px-1.5 h-full text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30 transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 text-[11px] font-mono font-semibold text-[var(--text-ink-2)] tabular-nums border-x border-[var(--border-subtle)] h-full flex items-center">
                      {currentFilteredIndex >= 0 ? currentFilteredIndex + 1 : 0}/
                      {queueItems.length}
                    </span>
                    <button
                      type="button"
                      disabled={currentFilteredIndex >= queueItems.length - 1}
                      onClick={() => goToRelative(1)}
                      title={t('gradingQueue.nextParticipant')}
                      aria-label={t('gradingQueue.nextParticipantAria')}
                      className="px-1.5 h-full text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30 transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </>
            }
            center={
              onReturnTo && returnToLabel ? (
                <ToolbarSecondaryButton
                  onClick={() => guardUnsaved(() => onReturnTo())}
                  icon={<ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  label={returnToLabel}
                  collapseLabelBelow="sm"
                >
                  {returnToLabel}
                </ToolbarSecondaryButton>
              ) : onSelectAllAssignments && !compactStudio ? (
                <ToolbarSecondaryButton
                  onClick={() => guardUnsaved(() => onSelectAllAssignments())}
                  icon={<ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  badge={
                    typeof allAssignmentsCount === 'number' ? (
                      <span className="font-mono-tabular text-[10px] text-[var(--text-ink-3)]">
                        {allAssignmentsCount}
                      </span>
                    ) : undefined
                  }
                >
                  {t('tugas.backToAssignments')}
                </ToolbarSecondaryButton>
              ) : undefined
            }
            trailing={
              <>
                {(isDirty || savingDraft || savingLive) && (
                  <StatusPill
                    tone={savingDraft || savingLive ? 'info' : 'warning'}
                    dot
                    pulse={savingDraft}
                    role="status"
                    ariaLive="polite"
                    className="hidden xl:inline-flex"
                  >
                    {savingDraft || savingLive ? t('common.saving') : t('gradingQueue.unsaved')}
                  </StatusPill>
                )}

                {activeAssignment && !isLiveWorkspace && (
                  <>
                    {role === 'dosen' && (
                      <GradingToolbarMenu
                        label={t('aiGrading.menu.label')}
                        ariaLabel={t('aiGrading.menu.ariaLabel')}
                        icon={<Sparkles className="w-3.5 h-3.5 shrink-0 text-[var(--brand-action)]" aria-hidden="true" />}
                        groups={[
                          {
                            id: 'external-ai-grading',
                            label: t('aiGrading.menu.groupLabel'),
                            items: [
                              {
                                id: 'export-for-ai',
                                label: t('aiGrading.menu.export'),
                                icon: <Download aria-hidden="true" />,
                                onSelect: () => setAiExportModalOpen(true),
                              },
                              {
                                id: 'import-graded-json',
                                label: t('aiGrading.menu.import'),
                                icon: <Upload aria-hidden="true" />,
                                onSelect: () => setAiImportModalOpen(true),
                              },
                            ],
                          },
                        ]}
                      />
                    )}

                    <GradingToolbarMenu
                      label={t('gradingStudio.menu.more')}
                      ariaLabel={t('gradingQueue.moreActions')}
                      showIndicator={highConfCount > 0 || batchNeedsAttention}
                      indicatorLabel={t('gradingStudio.menu.attention')}
                      groups={toolbarMenuGroups}
                    />

                    <ToolbarPrimaryButton
                      disabled={
                        publishing || (bulkStats.readyCount === 0 && bulkStats.pendingSubs === 0)
                      }
                      onClick={() => {
                        setBulkResult(null);
                        setBulkModalOpen(true);
                      }}
                      icon={<Send className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      label={t('gradingInspector.publish')}
                      title={t('gradingQueue.publishReadyTitle', { count: bulkStats.readyCount })}
                      collapseLabelBelow="sm"
                      badge={
                        bulkStats.readyCount > 0 ? (
                          <span className="font-mono text-[10.5px] tabular-nums opacity-90">
                            {bulkStats.readyCount}
                          </span>
                        ) : undefined
                      }
                    >
                      {t('gradingInspector.publish')}
                    </ToolbarPrimaryButton>
                  </>
                )}

                {gradingRightPanel && <PanelToggle
                  side="right"
                  open={rightPanel.isOpen}
                  onToggle={rightPanel.toggle}
                  label={
                    rightPanel.isOpen
                      ? t('gradingQueue.hideInspector')
                      : t('gradingQueue.showInspector')
                  }
                />}
              </>
            }
          />
        }
        banners={isLiveWorkspace ? undefined : gradingBanners}
        leftPanel={gradingLeftPanel}
        leftPanelOpen={leftPanel.isOpen}
        onLeftPanelClose={leftPanel.close}
        leftPanelTitle={t('gradingQueue.participantsTitle')}
        leftPanelAriaLabel={t('gradingQueue.participantsTitle')}
        leftPanelWidthClass={compactStudio ? 'w-[232px]' : 'w-[272px]'}
        leftPanelClassName="border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70"
        rightPanel={gradingRightPanel}
        rightPanelOpen={rightPanel.isOpen}
        onRightPanelClose={rightPanel.close}
        rightPanelTitle={t('gradingQueue.inspector')}
        rightPanelAriaLabel={t('gradingQueue.inspector')}
        rightPanelWidthClass={compactStudio ? 'w-[340px]' : 'w-[356px]'}
        mainClassName="lg:min-w-[360px]!"
        hideRightDrawerHeader
        footer={gradingFooter}
      >
        {!activeAssignment && !isLiveWorkspace ? (
          <div className="flex-1 flex items-center justify-center p-8 bg-[var(--bg-canvas)]">
            <EmptyState
              title={t('gradingQueue.noAssignmentsTitle')}
              description={t('gradingQueue.noAssignmentsDescription')}
              icon={CheckCircle2}
            />
          </div>
        ) : (
          <main className="flex flex-1 min-w-0 bg-[var(--bg-canvas)] flex-col overflow-y-auto">
              {/* Mobile-first 3-tab switcher (Queue / Answer / Grade & AI) */}
              <div className="lg:hidden sticky top-0 z-20 px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    rightPanel.close();
                    leftPanel.open();
                  }}
                  className="min-h-[44px] px-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-semibold text-[var(--text-ink)] flex items-center justify-center gap-1.5"
                >
                  <span>{t('batchPreGrade.mobileTab.queue')}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-ink-3)]">
                    {queueItems.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    leftPanel.close();
                    rightPanel.close();
                  }}
                  className="min-h-[44px] px-2 rounded-[var(--radius-sm)] border border-[var(--brand-action)]/40 bg-[var(--brand-tint-soft)] text-[12px] font-semibold text-[var(--brand-action)] flex items-center justify-center"
                >
                  {t('batchPreGrade.mobileTab.answer')}
                </button>
                <button
                  type="button"
                  disabled={!gradingRightPanel}
                  onClick={() => {
                    leftPanel.close();
                    rightPanel.open();
                  }}
                  className="min-h-[44px] px-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-semibold text-[var(--text-ink)] flex items-center justify-center"
                >
                  {t(isLiveWorkspace ? 'gradingQueue.inspector' : 'batchPreGrade.mobileTab.grade')}
                </button>
              </div>

              {selectedLive ? <LiveAttemptAnswersPane key={selectedLive.id} item={selectedLive} /> : isLiveWorkspace || !activeAssignment ? (
                <EmptyState
                  title={t(selectedLiveId ? 'gradingStudio.live.attemptUnavailable' : 'gradingQueue.selectParticipantTitle')}
                  description={t('gradingQueue.selectParticipantDescription')}
                  icon={CheckCircle2}
                />
              ) : <div className="w-full max-w-[780px] mx-auto px-3 sm:px-7 py-4 sm:py-6 space-y-4">
                {selectedRow && selectedStudent ? (
                  <>
                    {/* Non-submitter View */}
                    {!selectedSub ||
                    selectedSub.status === 'not_started' ||
                    selectedSub.status === 'missing' ? (
                      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-10 text-center space-y-4">
                        <div className="w-11 h-11 rounded-2xl bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] mx-auto flex items-center justify-center">
                          <UserX className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="space-y-1">
                          <h2 className="text-sm font-bold text-[var(--text-ink)]">
                            {selectedStudent.name} · {t('gradingQueue.notSubmittedYet')}
                          </h2>
                          <p className="text-xs text-[var(--text-ink-3)] font-mono">
                            NIM {selectedStudent.nim}
                          </p>
                        </div>
                        <div className="flex flex-wrap justify-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={Boolean(
                              remindedKeys[`${activeAssignment.id}:${selectedStudent.id}`]
                            )}
                            onClick={() =>
                              void sendReminder(activeAssignment.id, selectedStudent.id)
                            }
                            className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-45"
                          >
                            {remindedKeys[`${activeAssignment.id}:${selectedStudent.id}`]
                              ? t('gradingQueue.reminderSent')
                              : t('gradingQueue.remind')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaperModalOpen(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                          >
                            <FileScan className="w-3.5 h-3.5" aria-hidden="true" />
                            {t('gradingQueue.paperInputShort')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Resubmission Reset Banner */}
                        {resubmittedNotice && (
                          <div
                            role="status"
                            className="px-4 py-2.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-[var(--text-ink)] font-medium">
                              {t('gradingQueue.revisionNotice')}
                            </span>
                            <button
                              type="button"
                              onClick={() => setResubmittedNotice(false)}
                              aria-label={t('gradingQueue.closeRevisionAria')}
                              className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {/* Prior Grade Snapshot Banner */}
                        {selectedSub.previousGradeSnapshot && (
                          <div
                            role="status"
                            className="px-4 py-2.5 rounded-xl bg-[var(--semantic-info-tint)] border border-[var(--semantic-info)]/25 text-xs text-[var(--text-ink-2)]"
                          >
                            {t('gradingQueue.priorGradeReset', { score: selectedSub.previousGradeSnapshot.score ?? '-' })}
                          </div>
                        )}

                        {/* Quiet Stale AI Banner */}
                        {selectedReadiness?.isStale && (
                          <div
                            role="alert"
                            className="px-4 py-2.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 flex items-center justify-between gap-3 text-xs"
                          >
                            <span className="inline-flex items-center gap-2 text-[var(--semantic-warning)] font-medium">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              {t('gradingQueue.staleDraftNotice')}
                            </span>
                            <button
                              type="button"
                              disabled={aiBusy}
                              onClick={() => void handleGenerateAiDraft()}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] hover:bg-[var(--semantic-warning-solid-hover)] disabled:opacity-50 whitespace-nowrap"
                            >
                              {aiBusy ? '...' : t('gradingQueue.update')}
                            </button>
                          </div>
                        )}

                        {/* Batch AI Pre-Grading Suggestion Card (Lecturer/Admin only, unreleased) */}
                        <BatchAiSuggestionCard
                          submission={selectedSub}
                          assignment={activeAssignment}
                          busy={suggestionBusy}
                          onAccept={() => void handleAcceptBatchSuggestion()}
                          onEdit={handleEditBatchSuggestion}
                          onDiscard={() => void handleDiscardBatchSuggestion()}
                        />

                        {/* Unified Paper Sheet: Student Identity + Marked Answer Script */}
                        <article className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden shadow-[0_6px_24px_rgba(15,23,42,0.04)]">
                          <div className="px-5 py-4 border-b border-[var(--border-subtle)]/80 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-9 h-9 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-ink)] font-bold text-xs flex items-center justify-center shrink-0">
                                {selectedStudent.initials ||
                                  selectedStudent.name.charAt(0).toUpperCase()}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <h2 className="text-sm font-bold text-[var(--text-ink)] truncate">
                                    {selectedStudent.name}
                                  </h2>
                                  {selectedSub.isLate && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] text-[10px] font-semibold">
                                      {t('gradingQueue.filter.late')}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[var(--text-ink-3)] tabular-nums truncate mt-0.5">
                                  <span className="font-mono">{selectedStudent.nim}</span>
                                  {selectedCourse && ` · ${selectedCourse.code}`}
                                  {' · '}Rev #{selectedSub.revisions.length || 1}
                                  {' · '}
                                  {formatIsoTimestamp(selectedSub.submittedAt)}
                                </p>
                              </div>
                            </div>

                            {selectedSub.attachmentName && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreview({
                                      kind: 'submission',
                                      submissionId: selectedSub.id,
                                      fileName: selectedSub.attachmentName!,
                                      subtitle: `${selectedStudent.name} · Rev #${selectedSub.revisions.length || 1}`,
                                      fallbackText: selectedSub.attachmentText || selectedSub.textResponse,
                                      onDownload: () => void handleDownloadAttachment(),
                                    })
                                  }
                                  title={t('preview.action.previewNamed', { name: selectedSub.attachmentName })}
                                  aria-label={t('preview.action.previewNamed', { name: selectedSub.attachmentName })}
                                  className="h-8 px-2.5 rounded-xl border border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint)]/80 inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0"
                                >
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span className="hidden sm:inline">{t('preview.action.preview')}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={downloadBusy}
                                  onClick={() => void handleDownloadAttachment()}
                                  title={t('gradingQueue.downloadNamed', { name: selectedSub.attachmentName })}
                                  aria-label={t('gradingQueue.downloadAttachmentAria')}
                                  className="w-8 h-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] disabled:opacity-45 flex items-center justify-center shrink-0"
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Answer Script inside the same sheet */}
                          {isInteractiveAssignment(activeAssignment) &&
                          (selectedSub.elementAnswers ||
                            selectedSub.revisions.some((r) => Boolean(r.elementAnswers))) ? (
                            <InteractiveSubmissionView
                              assignment={activeAssignment}
                              submission={selectedSub}
                              scriptMarks={scriptMarks}
                              activeMarkId={activeMarkId}
                              onSelectMark={setActiveMarkId}
                              onAddAnnotation={async (quote, comment, severity) => {
                                await addSubmissionAnnotation(
                                  selectedSub.id,
                                  quote,
                                  comment,
                                  severity
                                );
                              }}
                              onUpdateAnnotation={async (annId, payload) => {
                                await updateSubmissionAnnotation(selectedSub.id, annId, payload);
                              }}
                              onDeleteAnnotation={async (annId) => {
                                await deleteSubmissionAnnotation(selectedSub.id, annId);
                              }}
                              onReviewAiFinding={handleReviewAiFinding}
                              onFocusFeedback={() => {
                                rightPanel.open();
                                setFeedbackFocusSignal((n) => n + 1);
                              }}
                              onOpenManualNote={() => {
                                setFindingsTrayOpen(true);
                                setManualFormOpen(true);
                              }}
                              reviewBusy={reviewBusy}
                              onApplyAutoScore={(autoScaled) => {
                                setScore(autoScaled);
                                rightPanel.open();
                                setInspectorTab('grade');
                              }}
                            />
                          ) : selectedSub.textResponse ? (
                            <MarkedAnswerScript
                              embedded
                              text={selectedSub.textResponse}
                              marks={scriptMarks}
                              activeMarkId={activeMarkId}
                              onSelectMark={setActiveMarkId}
                              onAddAnnotation={async (quote, comment, severity) => {
                                await addSubmissionAnnotation(
                                  selectedSub.id,
                                  quote,
                                  comment,
                                  severity
                                );
                              }}
                              onUpdateAnnotation={async (annId, payload) => {
                                await updateSubmissionAnnotation(selectedSub.id, annId, payload);
                              }}
                              onDeleteAnnotation={async (annId) => {
                                await deleteSubmissionAnnotation(selectedSub.id, annId);
                              }}
                              onReviewAiFinding={handleReviewAiFinding}
                              onFocusFeedback={() => {
                                rightPanel.open();
                                setFeedbackFocusSignal((n) => n + 1);
                              }}
                              onOpenManualNote={() => {
                                setFindingsTrayOpen(true);
                                setManualFormOpen(true);
                              }}
                              reviewBusy={reviewBusy}
                            />
                          ) : !selectedSub.attachmentName && !selectedSub.linkUrl ? (
                            <p className="px-5 py-8 text-center text-xs text-[var(--text-ink-3)]">
                              {t('gradingQueue.noAnswerText')}
                            </p>
                          ) : null}
                        </article>

                        {/* Attachment Card (clean, compact) */}
                        {selectedSub.attachmentName && (
                          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
                            <div className="px-4 py-3 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  openPreview({
                                    kind: 'submission',
                                    submissionId: selectedSub.id,
                                    fileName: selectedSub.attachmentName!,
                                    subtitle: `${selectedStudent.name} · Rev #${selectedSub.revisions.length || 1}`,
                                    fallbackText: selectedSub.attachmentText || selectedSub.textResponse,
                                    onDownload: () => void handleDownloadAttachment(),
                                  })
                                }
                                className="flex items-center gap-2.5 min-w-0 text-left hover:text-[var(--brand-text)] transition-colors group"
                              >
                                <FileText
                                  className="w-4 h-4 text-[var(--brand-text)] shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="text-xs font-medium text-[var(--text-ink)] group-hover:text-[var(--brand-text)] truncate">
                                  {selectedSub.attachmentName}
                                </span>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreview({
                                      kind: 'submission',
                                      submissionId: selectedSub.id,
                                      fileName: selectedSub.attachmentName!,
                                      subtitle: `${selectedStudent.name} · Rev #${selectedSub.revisions.length || 1}`,
                                      fallbackText: selectedSub.attachmentText || selectedSub.textResponse,
                                      onDownload: () => void handleDownloadAttachment(),
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint)]/80 whitespace-nowrap"
                                >
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  {t('preview.action.preview')}
                                </button>
                                <button
                                  type="button"
                                  disabled={downloadBusy}
                                  onClick={() => void handleDownloadAttachment()}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                  {t('gradingQueue.download')}
                                </button>
                              </div>
                            </div>

                            {selectedSub.attachmentText &&
                              (!selectedSub.textResponse ? (
                                <div className="border-t border-[var(--border-subtle)]">
                                  <MarkedAnswerScript
                                    embedded
                                    text={selectedSub.attachmentText}
                                    marks={scriptMarks}
                                    activeMarkId={activeMarkId}
                                    onSelectMark={setActiveMarkId}
                                    onAddAnnotation={async (quote, comment, severity) => {
                                      await addSubmissionAnnotation(
                                        selectedSub.id,
                                        quote,
                                        comment,
                                        severity
                                      );
                                    }}
                                    onUpdateAnnotation={async (annId, payload) => {
                                      await updateSubmissionAnnotation(
                                        selectedSub.id,
                                        annId,
                                        payload
                                      );
                                    }}
                                    onDeleteAnnotation={async (annId) => {
                                      await deleteSubmissionAnnotation(selectedSub.id, annId);
                                    }}
                                    onReviewAiFinding={handleReviewAiFinding}
                                    onFocusFeedback={() => {
                                      rightPanel.open();
                                      setFeedbackFocusSignal((n) => n + 1);
                                    }}
                                    onOpenManualNote={() => {
                                      setFindingsTrayOpen(true);
                                      setManualFormOpen(true);
                                    }}
                                    reviewBusy={reviewBusy}
                                    label={t('gradingQueue.attachmentText')}
                                  />
                                </div>
                              ) : (
                                <div className="px-4 pb-4">
                                  <div className="p-3 rounded-xl bg-[var(--bg-surface-2)]/70 text-xs font-mono text-[var(--text-ink-2)] whitespace-pre-wrap max-h-40 overflow-y-auto">
                                    {selectedSub.attachmentText}
                                  </div>
                                </div>
                              ))}
                          </div>
                        )}

                        {/* Safe Link Card */}
                        {selectedSub.linkUrl && isSafeHttpUrl(selectedSub.linkUrl) && (
                          <a
                            href={selectedSub.linkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--brand-text)] hover:border-[var(--brand-action)]/40 transition-colors"
                          >
                            <span className="truncate font-mono">{selectedSub.linkUrl}</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          </a>
                        )}

                        {/* Audio Metadata */}
                        {selectedSub.audioDurationSec !== undefined && (
                          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] tabular-nums">
                            <Mic className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                            {t('gradingQueue.audioDuration', { seconds: selectedSub.audioDurationSec })}
                          </div>
                        )}

                        {/* Explainable Per-Criterion AI Traces */}
                        {criterionTraces.length > 0 && activeAssignment && (
                          <CriterionTracesPanel
                            submission={selectedSub}
                            assignment={activeAssignment}
                            traces={criterionTraces}
                            onHighlightQuote={(quote) => {
                              const needle = quote.trim().toLowerCase();
                              const match = scriptMarks.find(
                                (m) => m.quote.trim().toLowerCase() === needle
                              );
                              if (match) {
                                setActiveMarkId(match.id);
                              }
                            }}
                            onTraceReviewed={(updatedTrace, updatedSubmission) => {
                              setCriterionTraces((prev) =>
                                prev.map((tr) =>
                                  tr.criterionId === updatedTrace.criterionId ? updatedTrace : tr
                                )
                              );
                              if (updatedSubmission) {
                                applyUpdatedSubmission(updatedSubmission);
                              }
                            }}
                          />
                        )}

                        {/* Findings & Inline Notes Tray — ONLY shown when marks/rejected exist or manual composer opened */}
                        {(scriptMarks.length > 0 ||
                          rejectedAiFindings.length > 0 ||
                          manualFormOpen) && (
                          <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
                            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)]/80 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                aria-expanded={findingsTrayOpen}
                                onClick={() => setFindingsTrayOpen((v) => !v)}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink)]"
                              >
                                <ChevronDown
                                  className={`w-3.5 h-3.5 text-[var(--text-ink-3)] transition-transform ${
                                    findingsTrayOpen ? '' : '-rotate-90'
                                  }`}
                                />
                                <span>{t('gradingQueue.findingsNotes')}</span>
                                <span className="font-mono text-[11px] font-normal text-[var(--text-ink-3)] tabular-nums">
                                  ({scriptMarks.length})
                                </span>
                              </button>

                              {pendingFindingsForSelected > 0 && (
                                <button
                                  type="button"
                                  disabled={reviewBusy}
                                  onClick={() =>
                                    void handleReviewAiFinding({ action: 'approve_all' })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)] disabled:opacity-45"
                                >
                                  <CheckCheck className="w-3.5 h-3.5" />
                                  {t('aiReview.approveAll', { count: pendingFindingsForSelected })}
                                </button>
                              )}
                            </div>

                            <AnimatedAccordion open={findingsTrayOpen}>
                              <div className="p-3.5 space-y-2">
                                <AnimatedAccordion open={manualFormOpen}>
                                  <form
                                    onSubmit={(e) => void handleAddAnnotationManual(e)}
                                    className="p-3 rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-12 gap-2"
                                  >
                                    <input
                                      value={annQuote}
                                      onChange={(e) => setAnnQuote(e.target.value)}
                                      placeholder={t('gradingQueue.quotePlaceholder')}
                                      className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                                    />
                                    <input
                                      value={annComment}
                                      onChange={(e) => setAnnComment(e.target.value)}
                                      placeholder={t('gradingQueue.notePlaceholder')}
                                      className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                                    />
                                    <Select
                                      aria-label={t('gradingQueue.noteLevelAria')}
                                      value={annSeverity}
                                      onChange={(e) =>
                                        setAnnSeverity(e.target.value as AnnotationSeverity)
                                      }
                                      className="sm:col-span-2 px-2 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)]"
                                    >
                                      <option value="minor">{t('aiReview.severity.minor')}</option>
                                      <option value="major">{t('aiReview.severity.major')}</option>
                                      <option value="positive">{t('aiReview.severity.positive')}</option>
                                    </Select>
                                    <div className="sm:col-span-2 flex gap-1">
                                      <button
                                        type="submit"
                                        className="flex-1 px-2 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                                      >
                                        {t('common.save')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setManualFormOpen(false)}
                                        aria-label={t('common.cancel')}
                                        className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </form>
                                </AnimatedAccordion>

                                {scriptMarks.map((mark) => {
                                  const isSelected = activeMarkId === mark.id;
                                  const isEditing =
                                    mark.source === 'lecturer' && editingAnnId === mark.id;

                                  return (
                                    <div
                                      key={`${mark.source}-${mark.id}`}
                                      onClick={() => {
                                        if (!isEditing) {
                                          setActiveMarkId(isSelected ? null : mark.id);
                                        }
                                      }}
                                      className={`p-3 rounded-xl border text-xs space-y-1 cursor-pointer transition-colors ${
                                        isSelected
                                          ? 'border-[var(--brand-action)]/50 bg-[var(--brand-tint-soft)]/50'
                                          : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                                      }`}
                                    >
                                      {isEditing ? (
                                        <div
                                          className="space-y-2"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                            <input
                                              value={editingAnnQuote}
                                              onChange={(e) => setEditingAnnQuote(e.target.value)}
                                              className="sm:col-span-8 px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                                            />
                                            <Select
                                              value={editingAnnSeverity}
                                              onChange={(e) =>
                                                setEditingAnnSeverity(
                                                  e.target.value as AnnotationSeverity
                                                )
                                              }
                                              className="sm:col-span-4 px-2 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                                            >
                                              <option value="minor">{t('aiReview.severity.minor')}</option>
                                              <option value="major">{t('aiReview.severity.major')}</option>
                                              <option value="positive">{t('aiReview.severity.positive')}</option>
                                            </Select>
                                          </div>
                                          <textarea
                                            rows={2}
                                            value={editingAnnComment}
                                            onChange={(e) => setEditingAnnComment(e.target.value)}
                                            className="w-full px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                                          />
                                          <div className="flex justify-end gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setEditingAnnId(null)}
                                              className="px-2.5 py-1 rounded-lg text-[11px] text-[var(--text-ink-3)]"
                                            >
                                              {t('common.cancel')}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void handleCommitAnnotationEdit(mark.id)
                                              }
                                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--brand-action)] text-white"
                                            >
                                              {t('common.save')}
                                            </button>
                                          </div>
                                        </div>
                                      ) : (
                                        <>
                                          <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span
                                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${severityChipClass(
                                                  mark.severity
                                                )}`}
                                              >
                                                {t(SEVERITY_LABEL_KEY[mark.severity])}
                                              </span>
                                              <span className="text-[10.5px] font-medium text-[var(--text-ink-3)]">
                                                {mark.source === 'ai' || mark.authoredByAi
                                                  ? t('markedScript.source.ai')
                                                  : t('markedScript.source.lecturer')}
                                              </span>
                                              {mark.quote && (
                                                <span className="font-mono text-[11px] text-[var(--brand-text)] truncate">
                                                  &ldquo;{mark.quote}&rdquo;
                                                </span>
                                              )}
                                            </div>

                                            <div
                                              className="flex items-center gap-0.5 shrink-0"
                                              onClick={(e) => e.stopPropagation()}
                                            >
                                              {mark.source === 'ai' ? (
                                                <>
                                                  {mark.status !== 'approved' && (
                                                    <button
                                                      type="button"
                                                      disabled={reviewBusy}
                                                      aria-label={t('aiReview.approveFinding')}
                                                      onClick={() =>
                                                        void handleReviewAiFinding({
                                                          action: 'approve',
                                                          findingId: mark.id,
                                                        })
                                                      }
                                                      className="p-1 rounded-md text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)] disabled:opacity-45"
                                                    >
                                                      <Check className="w-3.5 h-3.5" />
                                                    </button>
                                                  )}
                                                  <button
                                                    type="button"
                                                    disabled={reviewBusy}
                                                    aria-label={t('aiReview.rejectFinding')}
                                                    onClick={() =>
                                                      void handleReviewAiFinding({
                                                        action: 'reject',
                                                        findingId: mark.id,
                                                      })
                                                    }
                                                    className="p-1 rounded-md text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-45"
                                                  >
                                                    <X className="w-3.5 h-3.5" />
                                                  </button>
                                                </>
                                              ) : (
                                                <>
                                                  <button
                                                    type="button"
                                                    aria-label={t('gradingQueue.editNoteAria')}
                                                    onClick={() => {
                                                      setEditingAnnId(mark.id);
                                                      setEditingAnnQuote(mark.quote);
                                                      setEditingAnnComment(mark.comment);
                                                      setEditingAnnSeverity(mark.severity);
                                                    }}
                                                    className="p-1 rounded-md text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                                                  >
                                                    <Edit3 className="w-3.5 h-3.5" />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    aria-label={t('gradingQueue.deleteNoteAria')}
                                                    onClick={() =>
                                                      void deleteSubmissionAnnotation(
                                                        selectedSub.id,
                                                        mark.id
                                                      )
                                                    }
                                                    className="p-1 rounded-md text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
                                                  >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                  </button>
                                                </>
                                              )}
                                            </div>
                                          </div>
                                          <p className="text-[var(--text-ink-2)] leading-relaxed">
                                            {mark.comment}
                                          </p>
                                        </>
                                      )}
                                    </div>
                                  );
                                })}

                                {rejectedAiFindings.length > 0 && (
                                  <div className="pt-1.5 border-t border-[var(--border-subtle)]/70">
                                    <button
                                      type="button"
                                      onClick={() => setRejectedOpen((v) => !v)}
                                      className="inline-flex items-center gap-1 text-[11px] text-[var(--text-ink-3)] hover:text-[var(--text-ink-2)]"
                                    >
                                      <ChevronDown
                                        className={`w-3 h-3 transition-transform ${
                                          rejectedOpen ? '' : '-rotate-90'
                                        }`}
                                      />
                                      {t('gradingQueue.rejectedCount', { count: rejectedAiFindings.length })}
                                    </button>
                                    <AnimatedAccordion open={rejectedOpen}>
                                      <div className="mt-2 space-y-1.5">
                                        {rejectedAiFindings.map((f) => (
                                          <div
                                            key={f.id}
                                            className="px-3 py-2 rounded-xl bg-[var(--bg-surface-2)]/50 flex items-center justify-between gap-2 text-[11px]"
                                          >
                                            <span className="text-[var(--text-ink-3)] line-through truncate">
                                              {f.comment}
                                            </span>
                                            <button
                                              type="button"
                                              disabled={reviewBusy}
                                              onClick={() =>
                                                void handleReviewAiFinding({
                                                  action: 'approve',
                                                  findingId: f.id,
                                                })
                                              }
                                              className="text-[10.5px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0"
                                            >
                                              {t('gradingQueue.restore')}
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    </AnimatedAccordion>
                                  </div>
                                )}
                              </div>
                            </AnimatedAccordion>
                          </section>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <EmptyState
                    title={t('gradingQueue.selectParticipantTitle')}
                    description={t('gradingQueue.selectParticipantDescription')}
                    icon={CheckCircle2}
                  />
                )}
              </div>}
            </main>
        )}
      </WorkspaceShell>

      {/* MODALS */}
      {selectedLive && <ConfirmDialog
        open={releaseLiveOpen}
        title={t('liveClass.lecturer.releaseConfirmTitle')}
        itemName={selectedLive.session.title}
        description={t('liveClass.lecturer.releaseConfirmDesc')}
        confirmLabel={t('gradingStudio.live.releaseSession')}
        destructive={false}
        busy={releasingLive}
        onCancel={() => setReleaseLiveOpen(false)}
        onConfirm={handleReleaseLive}
      />}
      {!isLiveWorkspace && selectedSub && selectedStudent && activeAssignment && publishConfirmMode && (
        <PublishConfirmModal
          open={Boolean(publishConfirmMode)}
          mode={publishConfirmMode}
          student={selectedStudent}
          assignment={activeAssignment}
          submission={selectedSub}
          finalScore={selectedSub.overrideScore ?? score}
          feedbackPreview={feedback}
          busy={publishing}
          onConfirm={() => void executeSinglePublish()}
          onClose={() => setPublishConfirmMode(null)}
        />
      )}

      <BulkPublishModal
        open={bulkModalOpen}
        readyCount={bulkStats.readyCount}
        pendingFindingsSubmissionsCount={bulkStats.pendingSubs}
        totalPendingFindings={bulkStats.totalPendingFindings}
        busy={publishing}
        studentNameById={studentNameById}
        lastResult={bulkResult}
        onConfirm={(approvePending) => void handleBulkPublishConfirm(approvePending)}
        onClose={() => {
          setBulkModalOpen(false);
          setBulkResult(null);
        }}
      />

      <UnsavedChangesModal
        open={Boolean(pendingNavAction)}
        saving={savingDraft || savingLive}
        onCancel={() => setPendingNavAction(null)}
        onDiscard={() => {
          const fn = pendingNavAction;
          setPendingNavAction(null);
          if (isLiveWorkspace) setLiveDraft(null);
          else setSavedSnapshot(currentSnapshot);
          fn?.();
        }}
        onSaveAndSwitch={async () => {
          const ok = await handleSaveSelected();
          if (ok) {
            const fn = pendingNavAction;
            setPendingNavAction(null);
            fn?.();
          }
        }}
      />

      <PaperExtractModal
        open={paperModalOpen}
        assignment={activeAssignment}
        enrolledStudents={enrolledStudents.length > 0 ? enrolledStudents : students}
        onSubmitPaper={async (payload) => {
          const created = await submitAssignment(payload.assignmentId, {
            mode: 'paper_scan',
            textResponse: payload.textResponse,
            attachmentName: payload.attachmentName,
            attachmentContentBase64: payload.attachmentContentBase64,
            attachmentMimeType: payload.attachmentMimeType,
            onBehalfOfStudentId: payload.studentId,
          });
          if (created) {
            setSelectedStudentId(payload.studentId);
          }
        }}
        onClose={() => setPaperModalOpen(false)}
      />

      {activeAssignment && (
        <BatchPreGradeModal
          open={batchModalOpen}
          courseId={activeAssignment.courseId}
          assignmentId={activeAssignment.id}
          assignmentTitle={activeAssignment.title}
          sectionId={activeClass === 'all' ? null : activeClass}
          scopeLabel={hasClasses ? scopeLabelText : null}
          onClose={() => setBatchModalOpen(false)}
          onStarted={(batch) => {
            setAssignmentBatches((prev) => [batch, ...prev.filter((b) => b.id !== batch.id)]);
          }}
        />
      )}

      {activeAssignment && (
        <MatrixApprovalGateModal
          open={matrixGateOpen}
          courseId={activeAssignment.courseId}
          assignmentId={activeAssignment.id}
          assignmentTitle={activeAssignment.title}
          onClose={() => setMatrixGateOpen(false)}
          onApproved={() => {
            setMatrixGateOpen(false);
            void handleGenerateAiDraft();
          }}
          onOpenFullEditor={() =>
            navigate({
              view: 'assignment',
              courseId: activeAssignment.courseId,
              assignmentId: activeAssignment.id,
              tab: 'context_matrix',
            })
          }
        />
      )}

      <AcceptHighConfidenceModal
        open={acceptHighConfOpen}
        qualifyingCount={highConfCount}
        excludedCount={otherPendingAiCount}
        scopeLabel={hasClasses ? scopeLabelText : null}
        busy={batchActionBusy}
        onConfirm={() => void handleConfirmAcceptAllHighConf()}
        onClose={() => setAcceptHighConfOpen(false)}
      />

      {activeAssignment && role === 'dosen' && (
        <>
          <ExportForAiGradingModal
            open={aiExportModalOpen}
            assignment={activeAssignment}
            courseCode={courses.find((c) => c.id === activeAssignment.courseId)?.code ?? ''}
            submissions={submissions}
            students={enrolledStudents.length > 0 ? enrolledStudents : students}
            activeClass={activeClass}
            activeClassLabel={activeClass !== 'all' ? classLabelOf(activeClass) : undefined}
            onClose={() => setAiExportModalOpen(false)}
            onExportSuccess={(msg) => pushToast(msg, 'success')}
          />

          <ImportGradedJsonModal
            open={aiImportModalOpen}
            assignment={activeAssignment}
            courseCode={courses.find((c) => c.id === activeAssignment.courseId)?.code ?? ''}
            submissions={submissions}
            students={enrolledStudents.length > 0 ? enrolledStudents : students}
            onClose={() => setAiImportModalOpen(false)}
            onSubmissionUpdated={applyUpdatedSubmission}
            onImportedIdsRecorded={(ids) => {
              setAiImportedIds((prev) => new Set([...prev, ...ids]));
            }}
            onOpenQueueFiltered={(savedIds) => {
              const idSet = new Set(savedIds);
              setQueueFilter('all');
              setSearchQuery('');
              setImportedFilterIds(idSet);
              const firstSavedSub = submissions.find((s) => idSet.has(s.id));
              if (firstSavedSub) {
                setSelectedStudentId(firstSavedSub.studentId);
              }
            }}
          />
        </>
      )}
    </div>
  );
};

