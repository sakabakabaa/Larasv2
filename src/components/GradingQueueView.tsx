import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
  FileScan,
  FileText,
  GraduationCap,
  Mic,
  MoreHorizontal,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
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
  filterAndSortParticipants,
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
  AnimatedPopover,
  AnimatedProgressBar,
} from './motion';
import {
  PanelToggle,
  SegmentedControl,
  StatusPill,
  ToolbarIconButton,
  ToolbarPrimaryButton,
  ToolbarSelect,
  ToolbarTitle,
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
import { EmptyState, ErrorState, ForbiddenState } from './states';
import { MarkedAnswerScript } from './grading/MarkedAnswerScript';
import { InteractiveSubmissionView } from './grading/InteractiveSubmissionView';
import { GradingInspector, GradingInspectorTab, useGradingMessage } from './grading/GradingInspector';
import { isInteractiveAssignment } from '../shared/interactiveAssignment';
import { useT, type TKey } from '../i18n';
import {
  BulkPublishModal,
  PaperExtractModal,
  PublishConfirmModal,
  UnsavedChangesModal,
} from './grading/GradingModals';
import { BatchPreGradeModal } from './grading/BatchPreGradeModal';
import { BatchPreGradeStatusBar } from './grading/BatchPreGradeStatusBar';
import { AcceptHighConfidenceModal } from './grading/AcceptHighConfidenceModal';
import { MatrixApprovalGateModal } from './grading/MatrixApprovalGateModal';
import { CriterionTracesPanel } from './grading/CriterionTracesPanel';
import { GitBranch } from 'lucide-react';
import type { CriterionAiTrace } from '../types/lms';
import { BatchAiSuggestionCard } from './grading/BatchAiSuggestionCard';
import {
  hasPendingAiSuggestion,
  isHighConfidenceSuggestion,
} from '../shared/batchPreGrading';

interface GradingQueueViewProps {
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
  allAssignmentsCount?: number;
  needsGradingCount?: number;
  onSelectAllAssignments?: () => void;
}

const FILTER_OPTIONS: Array<{ value: GradingQueueFilter; labelKey: TKey }> = [
  { value: 'all', labelKey: 'gradingQueue.filter.all' },
  { value: 'pending_ai', labelKey: 'gradingQueue.filter.pendingAi' },
  { value: 'ready_to_approve', labelKey: 'gradingQueue.filter.readyToApprove' },
  { value: 'graded', labelKey: 'gradingQueue.filter.graded' },
  { value: 'late', labelKey: 'gradingQueue.filter.late' },
  { value: 'not_submitted', labelKey: 'gradingQueue.filter.notSubmitted' },
];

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
  allAssignmentsCount,
  needsGradingCount,
  onSelectAllAssignments,
}) => {
  const {
    role,
    courses,
    assignments,
    submissions,
    students,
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
  } = useLMS();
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
    assignments.find((a) => a.id === resolvedInitialAssignmentId)?.courseId ??
    'all';

  const [courseFilter, setCourseFilter] = useState<string>(resolvedInitialCourseId);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    resolvedInitialAssignmentId
  );

  // Sync route-level initial filters when navigating directly to a course/assignment/submission
  useEffect(() => {
    if (initialCourseId !== undefined) {
      setCourseFilter(initialCourseId);
    }
    if (initialAssignmentId) {
      setSelectedAssignmentId(initialAssignmentId);
    }
    if (initialSubObj?.studentId) {
      setSelectedStudentId(initialSubObj.studentId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCourseId, initialAssignmentId, initialSubmissionId]);

  // Unified 3-pane workspace state (persisted desktop inline + mobile drawers)
  const leftPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:grading:left',
    defaultOpen: true,
  });
  const rightPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:grading:right',
    defaultOpen: true,
  });
  const [showInstructions, setShowInstructions] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [overflowPos, setOverflowPos] = useState<{ top: number; right: number } | null>(null);
  const overflowBtnRef = useRef<HTMLButtonElement | null>(null);
  const overflowMenuRef = useRef<HTMLDivElement | null>(null);

  const handleToggleOverflow = useCallback(() => {
    setOverflowOpen((prev) => {
      if (prev) return false;
      const rect = overflowBtnRef.current?.getBoundingClientRect();
      if (rect) {
        setOverflowPos({
          top: rect.bottom + 6,
          right: Math.max(8, window.innerWidth - rect.right),
        });
      }
      return true;
    });
  }, []);

  // Filter / search / sort state
  const [queueFilter, setQueueFilter] = useState<GradingQueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<GradingQueueSort>('name');
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<GradingInspectorTab>('grade');
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // Findings & inline mark focus sync
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const [findingsTrayOpen, setFindingsTrayOpen] = useState(true);
  const [rejectedOpen, setRejectedOpen] = useState(false);
  const [manualFormOpen, setManualFormOpen] = useState(false);
  const [feedbackFocusSignal, setFeedbackFocusSignal] = useState(0);

  // Close overflow menu on outside click, Escape, or viewport resize
  useEffect(() => {
    if (!overflowOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        overflowMenuRef.current?.contains(target) ||
        overflowBtnRef.current?.contains(target)
      ) {
        return;
      }
      setOverflowOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverflowOpen(false);
    };
    const onResize = () => setOverflowOpen(false);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [overflowOpen]);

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

  const summaryCounts = useMemo(
    () => computeWorkspaceSummary(participantRows),
    [participantRows]
  );

  const scoreStats = useMemo(
    () => computeScoreStats(participantRows),
    [participantRows]
  );

  const filteredRows = useMemo(
    () =>
      filterAndSortParticipants(participantRows, {
        filter: queueFilter,
        search: searchQuery,
        sort: sortBy,
      }),
    [participantRows, queueFilter, searchQuery, sortBy]
  );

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
      return firstNeedsGrading ?? firstWithSubmission ?? filteredRows[0] ?? participantRows[0] ?? null;
    }
    return (
      filteredRows.find((r) => r.student.id === selectedStudentId) ??
      participantRows.find((r) => r.student.id === selectedStudentId) ??
      filteredRows[0] ??
      null
    );
  }, [filteredRows, participantRows, selectedStudentId]);

  useEffect(() => {
    if (selectedRow && selectedRow.student.id !== selectedStudentId) {
      setSelectedStudentId(selectedRow.student.id);
    }
  }, [selectedRow, selectedStudentId]);

  const selectedSub = selectedRow?.submission ?? null;
  const selectedStudent = selectedRow?.student ?? null;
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
    for (const row of participantRows) {
      const sub = row.submission;
      if (!sub || !hasPendingAiSuggestion(sub)) continue;
      if (isHighConfidenceSuggestion(sub.aiDraft)) {
        high += 1;
      } else {
        other += 1;
      }
    }
    return { highConfCount: high, otherPendingAiCount: other };
  }, [participantRows]);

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
      generateRequestId()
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
  }, [activeAssignment, applyUpdatedSubmission, pushToast, t]);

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

  const isDirty = Boolean(selectedSub && savedSnapshot && currentSnapshot !== savedSnapshot);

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
      if (isDirty) {
        setPendingNavAction(() => action);
        return;
      }
      action();
    },
    [isDirty]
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

  const currentFilteredIndex = useMemo(
    () => filteredRows.findIndex((r) => r.student.id === selectedRow?.student.id),
    [filteredRows, selectedRow?.student.id]
  );

  const goToRelative = useCallback(
    (delta: number) => {
      if (filteredRows.length === 0) return;
      const nextIdx = currentFilteredIndex + delta;
      if (nextIdx < 0 || nextIdx >= filteredRows.length) return;
      const targetId = filteredRows[nextIdx].student.id;
      guardUnsaved(() => setSelectedStudentId(targetId));
    },
    [currentFilteredIndex, filteredRows, guardUnsaved]
  );

  // Smart auto-advance (Laras v1 parity): jump to next ungraded/unreleased student, wrapping around, else next row
  const advanceIfEnabled = useCallback(() => {
    if (!autoAdvance || filteredRows.length <= 1) return;
    const ordered = [
      ...filteredRows.slice(currentFilteredIndex + 1),
      ...filteredRows.slice(0, Math.max(0, currentFilteredIndex)),
    ];
    const nextUngraded = ordered.find(
      (r) =>
        r.submission &&
        (r.submission.status === 'submitted' ||
          (r.submission.status === 'graded' && !r.submission.released))
    );
    const target = nextUngraded ?? filteredRows[currentFilteredIndex + 1];
    if (target) {
      setSelectedStudentId(target.student.id);
    }
  }, [autoAdvance, currentFilteredIndex, filteredRows]);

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

  // Keyboard shortcuts: J/K, [/], Alt+Up/Down for prev/next, G for final score, Cmd/Ctrl+S for save draft
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (selectedSub) {
          e.preventDefault();
          void handleSaveDraft();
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
  }, [goToRelative, handleSaveDraft, rightPanel, selectedSub]);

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

  const gradingLeftPanel = activeAssignment
    ? ({ isDrawer, close }: { isDrawer: boolean; close: () => void }) => (
        <WorkspacePanel surface="muted">
          {/* Minimal Progress + Search & Filter */}
          <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5 shrink-0">
            <div className="space-y-1.5">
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
            </div>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('gradingQueue.searchPlaceholder')}
                className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/30"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('gradingQueue.clearSearch')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <select
                aria-label={t('gradingQueue.filterStatusAria')}
                value={queueFilter}
                onChange={(e) => setQueueFilter(e.target.value as GradingQueueFilter)}
                className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)]"
              >
                {FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>

              <select
                aria-label={t('gradingQueue.sortAria')}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as GradingQueueSort)}
                className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)]"
              >
                <option value="name">{t('gradingQueue.sort.name')}</option>
                <option value="grade">{t('gradingQueue.sort.grade')}</option>
                <option value="newest">{t('gradingQueue.sort.newest')}</option>
              </select>
            </div>
          </div>

          {/* Clean Airy Participant List */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
            {participantsLoading && filteredRows.length === 0 ? (
              <p className="p-4 text-center text-xs text-[var(--text-ink-3)]">
                {t('common.loading')}
              </p>
            ) : filteredRows.length === 0 ? (
              <p className="p-6 text-center text-xs text-[var(--text-ink-3)]">
                {t('gradingQueue.noParticipants')}
              </p>
            ) : (
              filteredRows.map((row) => {
                const sub = row.submission;
                const isSelected = selectedRow?.student.id === row.student.id;
                const isMissing =
                  !sub || sub.status === 'not_started' || sub.status === 'missing';
                const stale = Boolean(row.readiness?.isStale);
                const pendingAiCount = row.readiness?.pendingFindingsCount ?? 0;
                const hasBatchSuggestion = Boolean(sub && hasPendingAiSuggestion(sub));
                const hasBatchFlags = Boolean(
                  hasBatchSuggestion && (sub?.aiDraft?.flags?.length ?? 0) > 0
                );

                const avatarCls = isSelected
                  ? 'bg-[var(--brand-action)] text-white'
                  : isMissing
                  ? 'bg-[var(--bg-surface-3)] text-[var(--text-ink-3)]'
                  : sub.released
                  ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                  : sub.status === 'graded'
                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : hasBatchSuggestion
                  ? 'bg-[var(--brand-tint-soft)] text-[var(--brand-action)]'
                  : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]';

                const subtitle = isMissing
                  ? t('gradingQueue.filter.notSubmitted')
                  : sub.released
                  ? t('gradingInspector.status.published')
                  : sub.status === 'graded'
                  ? t('gradingInspector.status.draft')
                  : hasBatchSuggestion
                  ? t('batchPreGrade.badgeAiSuggested')
                  : t('tugas.group.needsGrading');

                return (
                  <button
                    key={row.student.id}
                    type="button"
                    onClick={() =>
                      guardUnsaved(() => {
                        setSelectedStudentId(row.student.id);
                        if (isDrawer) close();
                      })
                    }
                    className={`w-full text-left px-2.5 py-2 rounded-xl transition-colors flex items-center gap-2.5 ${
                      isSelected
                        ? 'bg-[var(--bg-surface)] shadow-2xs ring-1 ring-[var(--border-strong)]/60'
                        : 'hover:bg-[var(--bg-surface)]/65'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg text-[10.5px] font-bold flex items-center justify-center shrink-0 ${avatarCls}`}
                    >
                      {row.student.initials || row.student.name.charAt(0).toUpperCase()}
                    </span>

                    <div className="flex-1 min-w-0">
                      <p
                        className={`text-xs truncate ${
                          isSelected
                            ? 'font-semibold text-[var(--text-ink)]'
                            : isMissing
                            ? 'font-medium text-[var(--text-ink-3)]'
                            : 'font-medium text-[var(--text-ink)]'
                        }`}
                      >
                        {row.student.name}
                      </p>
                      <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-ink-3)] tabular-nums">
                        <span
                          className={`truncate ${
                            hasBatchSuggestion && sub?.status !== 'graded'
                              ? 'font-medium text-[var(--brand-action)]'
                              : ''
                          }`}
                        >
                          {subtitle}
                        </span>
                        {hasBatchFlags && (
                          <AlertTriangle
                            className="w-3 h-3 text-[var(--semantic-warning)] shrink-0"
                            aria-label={t('batchPreGrade.badgeNeedsReview')}
                          />
                        )}
                        {row.isLate && (
                          <span
                            title={t('gradingQueue.filter.late')}
                            className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-danger)] shrink-0"
                          />
                        )}
                        {(stale || pendingAiCount > 0) && (
                          <span
                            title={
                              stale
                                ? t('gradingQueue.staleDraftTitle')
                                : t('gradingInspector.pendingAi', { count: pendingAiCount })
                            }
                            className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)] shrink-0"
                          />
                        )}
                      </div>
                    </div>

                    {isMissing ? (
                      <span className="text-[11px] font-mono text-[var(--text-ink-3)]/50">—</span>
                    ) : sub.released ? (
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] tabular-nums">
                        {row.effectiveScore}
                      </span>
                    ) : sub.status === 'graded' ? (
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[var(--bg-surface-3)] text-[var(--text-ink)] tabular-nums">
                        {row.effectiveScore}
                      </span>
                    ) : hasBatchSuggestion && typeof sub.aiDraft?.suggestedScore === 'number' ? (
                      <span
                        title={t('batchPreGrade.badgeAiSuggested')}
                        className="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[var(--brand-tint-soft)] text-[var(--brand-action)] tabular-nums"
                      >
                        ~{sub.aiDraft.suggestedScore}
                      </span>
                    ) : (
                      <span
                        title={t('tugas.group.needsGrading')}
                        className="w-2 h-2 rounded-full bg-[var(--semantic-warning)] shrink-0"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </WorkspacePanel>
      )
    : undefined;

  const gradingRightPanel = activeAssignment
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

  const gradingFooter = activeAssignment ? (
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

                <ToolbarSelect
                  ariaLabel={t('gradingQueue.filterCourseAria')}
                  value={courseFilter}
                  onChange={(e) => {
                    const nextCourse = e.target.value;
                    guardUnsaved(() => {
                      setCourseFilter(nextCourse);
                      setSelectedStudentId('');
                      const firstAsg =
                        nextCourse === 'all'
                          ? assignments[0]
                          : assignments.find((a) => a.courseId === nextCourse);
                      if (firstAsg) setSelectedAssignmentId(firstAsg.id);
                    });
                  }}
                  className="max-w-[118px] xl:max-w-[136px]"
                >
                  <option value="all">{t('gradingQueue.allCourses')}</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
                </ToolbarSelect>

                {visibleAssignments.length > 0 && (
                  <ToolbarSelect
                    ariaLabel={t('gradingQueue.selectAssignmentAria')}
                    value={activeAssignment?.id ?? ''}
                    onChange={(e) => {
                      const nextAsgId = e.target.value;
                      guardUnsaved(() => {
                        setSelectedAssignmentId(nextAsgId);
                        setSelectedStudentId('');
                      });
                    }}
                    className="max-w-[148px] xl:max-w-[208px]"
                  >
                    {visibleAssignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {t('gradingQueue.assignmentOption', { title: a.title, points: a.points })}
                      </option>
                    ))}
                  </ToolbarSelect>
                )}

                {/* Prev / Next Participant Stepper */}
                {activeAssignment && (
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
                      {filteredRows.length}
                    </span>
                    <button
                      type="button"
                      disabled={
                        currentFilteredIndex < 0 ||
                        currentFilteredIndex >= filteredRows.length - 1
                      }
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
              onSelectAllAssignments ? (
                <SegmentedControl<'semua' | 'perlu_dinilai'>
                  ariaLabel={t('tugas.viewAria')}
                  value="perlu_dinilai"
                  onChange={(next) => {
                    if (next === 'semua') {
                      guardUnsaved(() => onSelectAllAssignments());
                    }
                  }}
                  options={[
                    {
                      id: 'semua',
                      label: t('tugas.tabAllShort'),
                      badge:
                        typeof allAssignmentsCount === 'number' ? (
                          <span className="font-mono-tabular text-[10px] text-[var(--text-ink-3)]">
                            {allAssignmentsCount}
                          </span>
                        ) : undefined,
                    },
                    {
                      id: 'perlu_dinilai',
                      label: t('tugas.group.needsGrading'),
                      badge:
                        typeof needsGradingCount === 'number' && needsGradingCount > 0 ? (
                          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono-tabular font-bold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                            {needsGradingCount}
                          </span>
                        ) : undefined,
                    },
                  ]}
                />
              ) : undefined
            }
            trailing={
              <>
                {selectedSub && (isDirty || savingDraft) && (
                  <StatusPill
                    tone={savingDraft ? 'info' : 'warning'}
                    dot
                    pulse={savingDraft}
                    role="status"
                    ariaLive="polite"
                    className="hidden xl:inline-flex"
                  >
                    {savingDraft ? t('common.saving') : t('gradingQueue.unsaved')}
                  </StatusPill>
                )}

                {activeAssignment && (
                  <>
                    <ToolbarIconButton
                      bordered
                      active={showInstructions}
                      onClick={() => setShowInstructions((v) => !v)}
                      label={t('gradingQueue.instructionsAria')}
                      icon={<BookOpen className="w-3.5 h-3.5" aria-hidden="true" />}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        navigate({
                          view: 'assignment',
                          courseId: activeAssignment.courseId,
                          assignmentId: activeAssignment.id,
                          tab: 'context_matrix',
                        })
                      }
                      title={t('contextMatrix.title')}
                      className={`${WS_CONTROL_H} ${WS_CONTROL_RADIUS} px-2.5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap`}
                    >
                      <GitBranch className="w-3.5 h-3.5 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
                      <span className="hidden lg:inline">{t('contextMatrix.shortcutButton')}</span>
                    </button>

                    {!isInteractiveAssignment(activeAssignment) && (
                      <button
                        type="button"
                        onClick={() => setBatchModalOpen(true)}
                        title={t('batchPreGrade.action')}
                        className={`${WS_CONTROL_H} ${WS_CONTROL_RADIUS} px-2.5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap`}
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
                        <span className="hidden md:inline">{t('batchPreGrade.action')}</span>
                      </button>
                    )}

                    {highConfCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setAcceptHighConfOpen(true)}
                        className={`${WS_CONTROL_H} ${WS_CONTROL_RADIUS} px-2.5 border border-[var(--semantic-success)]/40 bg-[var(--semantic-success-tint)] text-xs font-semibold text-[var(--semantic-success)] hover:opacity-90 transition-opacity inline-flex items-center gap-1.5 whitespace-nowrap`}
                      >
                        <CheckCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="hidden xl:inline">
                          {t('batchPreGrade.acceptHighConfBtn', { count: highConfCount })}
                        </span>
                        <span className="xl:hidden font-mono tabular-nums">{highConfCount}</span>
                      </button>
                    )}

                    <ToolbarIconButton
                      bordered
                      onClick={() => setPaperModalOpen(true)}
                      label={t('gradingQueue.paperInputAria')}
                      title={t('gradingQueue.paperInputTitle')}
                      icon={<FileScan className="w-3.5 h-3.5" aria-hidden="true" />}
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

                    <ToolbarIconButton
                      ref={overflowBtnRef}
                      bordered
                      active={overflowOpen}
                      aria-expanded={overflowOpen}
                      onClick={handleToggleOverflow}
                      label={t('gradingQueue.moreActions')}
                      icon={<MoreHorizontal className="w-4 h-4" />}
                    />
                  </>
                )}

                <PanelToggle
                  side="right"
                  open={rightPanel.isOpen}
                  onToggle={rightPanel.toggle}
                  label={
                    rightPanel.isOpen
                      ? t('gradingQueue.hideInspector')
                      : t('gradingQueue.showInspector')
                  }
                />
              </>
            }
          />
        }
        banners={gradingBanners}
        leftPanel={gradingLeftPanel}
        leftPanelOpen={leftPanel.isOpen}
        onLeftPanelClose={leftPanel.close}
        leftPanelTitle={t('gradingQueue.participantsTitle')}
        leftPanelAriaLabel={t('gradingQueue.participantsTitle')}
        leftPanelWidthClass="w-[256px]"
        leftPanelClassName="border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70"
        rightPanel={gradingRightPanel}
        rightPanelOpen={rightPanel.isOpen}
        onRightPanelClose={rightPanel.close}
        rightPanelTitle={t('gradingQueue.inspector')}
        rightPanelAriaLabel={t('gradingQueue.inspector')}
        rightPanelWidthClass="w-[356px]"
        hideRightDrawerHeader
        footer={gradingFooter}
      >
        {!activeAssignment ? (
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
                    {filteredRows.length}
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
                  onClick={() => {
                    leftPanel.close();
                    rightPanel.open();
                  }}
                  className="min-h-[44px] px-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-semibold text-[var(--text-ink)] flex items-center justify-center"
                >
                  {t('batchPreGrade.mobileTab.grade')}
                </button>
              </div>

              <div className="w-full max-w-[780px] mx-auto px-3 sm:px-7 py-4 sm:py-6 space-y-4">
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
                              <div className="flex items-center gap-2.5 min-w-0">
                                <FileText
                                  className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="text-xs font-medium text-[var(--text-ink)] truncate">
                                  {selectedSub.attachmentName}
                                </span>
                              </div>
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
                                    <select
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
                                    </select>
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
                                            <select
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
                                            </select>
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
                                                {mark.source === 'ai' ? t('markedScript.source.ai') : t('markedScript.source.lecturer')}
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
              </div>
            </main>
        )}
      </WorkspaceShell>

      {/* Fixed-position Overflow Actions Menu (escapes WorkspaceToolbar overflow-x-auto) */}
      {activeAssignment && overflowPos && (
        <div
          ref={overflowMenuRef}
          style={{ top: overflowPos.top, right: overflowPos.right }}
          className="fixed z-50"
        >
          <AnimatedPopover
            open={overflowOpen}
            placement="bottom-right"
            role="menu"
            className="w-56 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-1.5 text-xs space-y-0.5"
          >
            {staleDraftSubmissions.length > 0 && (
              <button
                type="button"
                role="menuitem"
                disabled={Boolean(waveAbortRef.current)}
                onClick={() => {
                  setOverflowOpen(false);
                  void runBulkAiDraftWave(
                    staleDraftSubmissions,
                    t('gradingQueue.wave.updateStale')
                  );
                }}
                className="w-full px-3 py-2 rounded-xl flex items-center gap-2 text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning-tint)] text-left font-medium"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('gradingQueue.updateStaleCount', { count: staleDraftSubmissions.length })}
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOverflowOpen(false);
                setPaperModalOpen(true);
              }}
              className="w-full px-3 py-2 rounded-xl flex items-center gap-2 text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] text-left font-medium"
            >
              <FileScan className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
              {t('gradingQueue.paperInputMenu')}
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOverflowOpen(false);
                navigate({
                  view: 'course',
                  courseId: activeAssignment.courseId,
                  tab: 'nilai',
                });
              }}
              className="w-full px-3 py-2 rounded-xl flex items-center gap-2 text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] text-left font-medium"
            >
              <GraduationCap className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
              {t('gradingQueue.gradeBook')}
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOverflowOpen(false);
                navigate({
                  view: 'assignment',
                  courseId: activeAssignment.courseId,
                  assignmentId: activeAssignment.id,
                });
              }}
              className="w-full px-3 py-2 rounded-xl flex items-center gap-2 text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] text-left font-medium"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
              {t('gradingQueue.assignmentDetail')}
            </button>

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <label className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] cursor-pointer">
              <span className="font-medium">{t('gradingQueue.autoAdvance')}</span>
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
              />
            </label>
          </AnimatedPopover>
        </div>
      )}

      {/* MODALS */}
      {selectedSub && selectedStudent && activeAssignment && publishConfirmMode && (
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
        saving={savingDraft}
        onCancel={() => setPendingNavAction(null)}
        onDiscard={() => {
          const fn = pendingNavAction;
          setPendingNavAction(null);
          setSavedSnapshot(currentSnapshot);
          fn?.();
        }}
        onSaveAndSwitch={async () => {
          const ok = await handleSaveDraft();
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
        busy={batchActionBusy}
        onConfirm={() => void handleConfirmAcceptAllHighConf()}
        onClose={() => setAcceptHighConfOpen(false)}
      />
    </div>
  );
};

