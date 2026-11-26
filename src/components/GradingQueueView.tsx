import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  FileScan,
  FileText,
  History,
  Lock,
  MessageSquarePlus,
  Mic,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import type { AnnotationSeverity, StudentProfile, Submission } from '../types/lms';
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
  downloadTextFile,
  formatIsoTimestamp,
  isSafeHttpUrl,
} from '../utils/formatters';
import { EmptyState, ErrorState, ForbiddenState } from './states';
import { AiDraftReviewPanel } from './grading/AiDraftReviewPanel';
import { GradeHistoryPanel } from './grading/GradeHistoryPanel';
import {
  BulkPublishModal,
  PaperExtractModal,
  PublishConfirmModal,
  UnsavedChangesModal,
} from './grading/GradingModals';

interface GradingQueueViewProps {
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
}

type InspectorTab = 'grade' | 'ai_draft' | 'history';

const FILTER_OPTIONS: Array<{ value: GradingQueueFilter; label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'pending_ai', label: 'Menunggu AI' },
  { value: 'ready_to_approve', label: 'Siap disetujui' },
  { value: 'graded', label: 'Sudah dinilai' },
  { value: 'late', label: 'Terlambat' },
  { value: 'not_submitted', label: 'Belum mengumpulkan' },
];

const SEVERITY_LABEL: Record<AnnotationSeverity, string> = {
  minor: 'Minor',
  major: 'Mayor',
  positive: 'Positif',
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
  } = useLMS();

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

  // Filter / search / sort state (G3)
  const [queueFilter, setQueueFilter] = useState<GradingQueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<GradingQueueSort>('name');
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('grade');
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // Enrolled participants fetched from server for the active assignment (G3)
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
        // Fallback to context students if endpoint unavailable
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
    if (!selectedStudentId) return filteredRows[0] ?? participantRows[0] ?? null;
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

  // Annotations CRUD state
  const [annQuote, setAnnQuote] = useState('');
  const [annComment, setAnnComment] = useState('');
  const [annSeverity, setAnnSeverity] = useState<AnnotationSeverity>('minor');
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [editingAnnQuote, setEditingAnnQuote] = useState('');
  const [editingAnnComment, setEditingAnnComment] = useState('');
  const [editingAnnSeverity, setEditingAnnSeverity] = useState<AnnotationSeverity>('minor');

  // Override & unrelease state
  const [overrideOpen, setOverrideOpen] = useState(false);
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
  const [bulkResult, setBulkResult] = useState<{
    count: number;
    skippedCount: number;
    failedCount: number;
    capped: boolean;
    results: BatchReleaseItemResult[];
  } | null>(null);
  const [paperModalOpen, setPaperModalOpen] = useState(false);

  // Unsaved-changes guard (G3)
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  // Wave-of-3 AI draft runner (G4)
  const [waveProgress, setWaveProgress] = useState<WaveProgress | null>(null);
  const [waveLabel, setWaveLabel] = useState<string>('');
  const waveAbortRef = useRef<AbortController | null>(null);
  const prevContextRef = useRef<GradingEditorContextKey | null>(null);
  const [resubmittedNotice, setResubmittedNotice] = useState(false);

  // M12: Reset editor when switching submission/student/assignment OR when a student resubmits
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
    setOverrideOpen(false);
    setPublishError(null);
    setEditingAnnId(null);
    setSavedSnapshot(JSON.stringify({ score: initScore, rubricScores: initRubric, feedback: initFeedback }));
    if (decision.resubmitted) {
      setResubmittedNotice(true);
      pushToast('Mahasiswa mengirim revisi baru; editor penilaian direset ke pengumpulan terbaru.', 'info');
    } else {
      setResubmittedNotice(false);
    }
  }, [selectedSub?.id, selectedStudent?.id, activeAssignment?.id, selectedSub?.revisions.length, selectedSub?.submittedAt]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // M11: Draft allows partial/unscored rubric criteria; Publish requires every criterion scored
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
  }, [selectedSub?.released, publishScoreValidation.ok, isReleasedScoreOrRubricChanged, selectedReadiness]);

  const publishDisabledReason = useMemo(() => {
    if (!draftScoreValidation.ok) {
      return draftScoreValidation.error;
    }
    if (missingCriteriaCount > 0 && activeAssignment) {
      return `Lengkapi seluruh ${activeAssignment.rubric.length} kriteria rubrik sebelum menerbitkan nilai.`;
    }
    if (!publishScoreValidation.ok) {
      return publishScoreValidation.error;
    }
    if (selectedReadiness && !selectedReadiness.ready) {
      return selectedReadiness.reasons[0];
    }
    return undefined;
  }, [activeAssignment, draftScoreValidation, missingCriteriaCount, publishScoreValidation, selectedReadiness]);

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

  const advanceIfEnabled = useCallback(() => {
    if (!autoAdvance || filteredRows.length <= 1) return;
    const nextRow = filteredRows[currentFilteredIndex + 1];
    if (nextRow) {
      setSelectedStudentId(nextRow.student.id);
    }
  }, [autoAdvance, currentFilteredIndex, filteredRows]);

  const handleSaveDraft = useCallback(async (): Promise<boolean> => {
    if (!selectedSub || !activeAssignment || savingDraft || publishing) return false;
    if (!draftScoreValidation.ok) {
      pushToast(draftScoreValidation.error ?? 'Periksa skor dan rubrik.', 'error');
      return false;
    }
    if (releasedDraftBlocked) {
      pushToast(
        publishDisabledReason ??
          'Lengkapi syarat terbit sebelum mengubah nilai yang sudah diterbitkan.',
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
    pushToast,
    releasedDraftBlocked,
    rubricScores,
    savingDraft,
    score,
    selectedSub,
  ]);

  // Keyboard shortcuts: [ / ] or Alt+ArrowUp / Alt+ArrowDown for prev/next, Cmd/Ctrl+S for save draft
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (selectedSub) {
          e.preventDefault();
          void handleSaveDraft();
        }
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditingField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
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
      if (!isEditingField && e.key === '[') {
        e.preventDefault();
        goToRelative(-1);
      } else if (!isEditingField && e.key === ']') {
        e.preventDefault();
        goToRelative(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToRelative, handleSaveDraft, selectedSub]);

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

  // Bound AI draft generation (G2)
  const handleGenerateAiDraft = async () => {
    if (!selectedSub || aiBusy) return;
    setAiBusy(true);
    try {
      const data = unwrapResult(
        await api.ai.draftEvaluation({ submissionId: selectedSub.id }, generateRequestId())
      );
      if (data.submission) {
        applyUpdatedSubmission(data.submission);
      }
      pushToast('Draf evaluasi AI berhasil dibuat. Tinjau temuan pada tab Draf AI.', 'success');
      setInspectorTab('ai_draft');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Gagal membuat draf evaluasi AI.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  // Wave-of-3 bulk AI drafting (G4)
  const runBulkAiDraftWave = async (targets: Submission[], label: string) => {
    if (targets.length === 0) {
      pushToast('Tidak ada pengumpulan yang perlu dibuatkan draf AI.', 'info');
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
        `Pembuatan draf AI dihentikan (${summary.succeeded} selesai, ${summary.failed} gagal).`,
        'info'
      );
    } else if (summary.failed > 0) {
      pushToast(
        `Draf AI selesai: ${summary.succeeded} berhasil, ${summary.failed} gagal.`,
        'error'
      );
    } else {
      pushToast(`Berhasil membuat ${summary.succeeded} draf evaluasi AI.`, 'success');
    }
  };

  const cancelWave = () => {
    waveAbortRef.current?.abort();
  };

  const submittedWithoutOrPendingAi = useMemo(
    () =>
      participantRows
        .filter((r) => r.submission && (r.submission.status === 'submitted' || r.submission.status === 'graded') && !r.submission.released)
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

  // Compute batch publish stats for BulkPublishModal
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

  // Confirm single publish / republish (G5)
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

    // Publish flow
    const res = isDirty || selectedSub.status !== 'graded'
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
    const res = await unreleaseSubmission(selectedSub.id, 'Dibatalkan oleh dosen untuk revisi nilai');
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
      pushToast(res.error.message || 'Gagal menyiapkan unduhan lampiran.', 'error');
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

  const handleAddAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSub || !annQuote.trim() || !annComment.trim()) return;
    await addSubmissionAnnotation(selectedSub.id, annQuote.trim(), annComment.trim(), annSeverity);
    setAnnQuote('');
    setAnnComment('');
    setAnnSeverity('minor');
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
    const check = validateNumericScore(overrideScore, activeAssignment.points, 'Skor override');
    if (!check.ok) {
      pushToast(check.error ?? 'Skor override tidak valid.', 'error');
      return;
    }
    const res = await overrideSubmissionGrade(selectedSub.id, overrideScore, overrideReason.trim());
    if (res.ok) {
      setOverrideOpen(false);
      setHistoryRefreshKey((k) => k + 1);
    }
  };

  const pendingFindingsForSelected = countDraftFindings(selectedSub?.aiDraft).pending;

  if (role !== 'dosen') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Header & Course/Assignment Selectors */}
      <header className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-ink)] tracking-tight">
              Ruang Penilaian Tugas
            </h1>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5 tabular-nums">
              {activeAssignment
                ? `${selectedCourse?.code ?? ''} · ${activeAssignment.title} · Maks ${activeAssignment.points} poin`
                : 'Pilih mata kuliah dan tugas untuk mulai menilai'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter mata kuliah"
              value={courseFilter}
              onChange={(e) => {
                const nextCourse = e.target.value;
                guardUnsaved(() => {
                  setCourseFilter(nextCourse);
                  const firstAsg =
                    nextCourse === 'all'
                      ? assignments[0]
                      : assignments.find((a) => a.courseId === nextCourse);
                  if (firstAsg) setSelectedAssignmentId(firstAsg.id);
                });
              }}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
            >
              <option value="all">Semua mata kuliah</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </select>

            {visibleAssignments.length > 0 && (
              <select
                aria-label="Pilih tugas"
                value={activeAssignment?.id ?? ''}
                onChange={(e) => {
                  const nextAsgId = e.target.value;
                  guardUnsaved(() => setSelectedAssignmentId(nextAsgId));
                }}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] max-w-xs"
              >
                {visibleAssignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.points} poin)
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Summary KPI Strip + Bulk Actions Toolbar */}
        {activeAssignment && (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <div>
                <span className="text-[var(--text-ink-3)]">Dinilai:</span>{' '}
                <strong className="font-mono text-[var(--text-ink)]">{summaryCounts.graded}</strong>
              </div>
              <div>
                <span className="text-[var(--text-ink-3)]">Menunggu:</span>{' '}
                <strong className="font-mono text-[var(--semantic-warning)]">{summaryCounts.pending}</strong>
              </div>
              <div>
                <span className="text-[var(--text-ink-3)]">Terlambat:</span>{' '}
                <strong className="font-mono text-[var(--semantic-danger)]">{summaryCounts.late}</strong>
              </div>
              <div>
                <span className="text-[var(--text-ink-3)]">Siap Terbit:</span>{' '}
                <strong className="font-mono text-[var(--semantic-success)]">{summaryCounts.ready}</strong>
              </div>
              <div>
                <span className="text-[var(--text-ink-3)]">Belum Kumpul:</span>{' '}
                <strong className="font-mono text-[var(--text-ink-2)]">{summaryCounts.notSubmitted}</strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(waveAbortRef.current) || submittedWithoutOrPendingAi.length === 0}
                onClick={() =>
                  void runBulkAiDraftWave(
                    submittedWithoutOrPendingAi,
                    'Membuat Draf AI Semua Pengumpulan'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--brand-action)]/35 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Buat Draf AI Semua ({submittedWithoutOrPendingAi.length})
              </button>

              {staleDraftSubmissions.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(waveAbortRef.current)}
                  onClick={() =>
                    void runBulkAiDraftWave(
                      staleDraftSubmissions,
                      'Memperbarui Draf AI Kedaluwarsa'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] hover:bg-[var(--semantic-warning-solid-hover)] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Perbarui Kedaluwarsa ({staleDraftSubmissions.length})
                </button>
              )}

              <button
                type="button"
                onClick={() => setPaperModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
              >
                <FileScan className="w-3.5 h-3.5" aria-hidden="true" />
                Input Lembar Kertas
              </button>

              <button
                type="button"
                disabled={publishing || (bulkStats.readyCount === 0 && bulkStats.pendingSubs === 0)}
                onClick={() => {
                  setBulkResult(null);
                  setBulkModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Terbitkan Semua Siap ({bulkStats.readyCount})
              </button>
            </div>
          </div>
        )}

        {/* Wave Progress Banner (G4) */}
        {waveProgress && (
          <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--brand-action)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1 flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-ink)]">{waveLabel}</span>
                <span className="font-mono text-[var(--text-ink-2)] tabular-nums">
                  {waveProgress.completed}/{waveProgress.total} · Berhasil {waveProgress.succeeded}
                  {waveProgress.failed > 0 ? ` · Gagal ${waveProgress.failed}` : ''}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                <div
                  className="h-full bg-[var(--brand-action)] transition-all"
                  style={{
                    width: `${
                      waveProgress.total > 0
                        ? Math.round((waveProgress.completed / waveProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
            {waveAbortRef.current ? (
              <button
                type="button"
                onClick={cancelWave}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3" aria-hidden="true" />
                Hentikan
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setWaveProgress(null)}
                aria-label="Tutup status batch"
                className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </header>

      {publishError && (
        <ErrorState
          error={publishError}
          title="Gagal memproses penilaian"
          onRetry={() => setPublishError(null)}
        />
      )}

      {!activeAssignment ? (
        <EmptyState
          title="Belum ada tugas untuk dinilai"
          description="Buat tugas pada salah satu mata kuliah terlebih dahulu untuk menggunakan ruang penilaian."
          icon={CheckCircle2}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT RAIL: Participant Queue (G3) */}
          <aside className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden flex flex-col">
            {/* Search, Filter, Sort Controls */}
            <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5 bg-[var(--bg-surface-2)]">
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau NIM mahasiswa..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Filter status pengumpulan"
                  value={queueFilter}
                  onChange={(e) => setQueueFilter(e.target.value as GradingQueueFilter)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)]"
                >
                  {FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Urutkan peserta"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as GradingQueueSort)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)]"
                >
                  <option value="name">Urut: Nama</option>
                  <option value="grade">Urut: Nilai tertinggi</option>
                  <option value="newest">Urut: Terbaru kumpul</option>
                </select>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-3)] tabular-nums">
                <span>
                  {participantsLoading
                    ? 'Memuat peserta...'
                    : `${filteredRows.length} dari ${participantRows.length} peserta`}
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--text-ink-2)]">
                  <input
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(e) => setAutoAdvance(e.target.checked)}
                  />
                  Otomatis lanjut
                </label>
              </div>
            </div>

            {/* Participant List */}
            <div className="divide-y divide-[var(--border-subtle)] max-h-[68vh] overflow-y-auto">
              {filteredRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--text-ink-3)]">
                  Tidak ada peserta yang sesuai dengan filter saat ini.
                </div>
              ) : (
                filteredRows.map((row) => {
                  const sub = row.submission;
                  const isSelected = selectedRow?.student.id === row.student.id;
                  const isMissing = !sub || sub.status === 'not_started' || sub.status === 'missing';
                  const stale = Boolean(row.readiness?.isStale);
                  const pendingAiCount = row.readiness?.pendingFindingsCount ?? 0;

                  return (
                    <button
                      key={row.student.id}
                      type="button"
                      onClick={() =>
                        guardUnsaved(() => setSelectedStudentId(row.student.id))
                      }
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        isSelected
                          ? 'bg-[var(--brand-tint-soft)]'
                          : 'hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                          {row.student.name}
                        </p>
                        {isMissing ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--bg-surface-3)] text-[var(--text-ink-3)] whitespace-nowrap">
                            Belum kumpul
                          </span>
                        ) : sub.released ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] whitespace-nowrap tabular-nums">
                            Terbit · {row.effectiveScore}/{activeAssignment.points}
                          </span>
                        ) : sub.status === 'graded' ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] whitespace-nowrap tabular-nums">
                            Draf · {row.effectiveScore}/{activeAssignment.points}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap">
                            Perlu dinilai
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-[var(--text-ink-3)] tabular-nums">
                        <span className="font-mono">NIM {row.student.nim}</span>
                        {row.isLate && (
                          <span className="px-1.5 py-0.2 rounded bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] font-medium">
                            Terlambat
                          </span>
                        )}
                        {stale && (
                          <span className="px-1.5 py-0.2 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-semibold">
                            AI kedaluwarsa
                          </span>
                        )}
                        {!stale && pendingAiCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                            {pendingAiCount} temuan AI
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* RIGHT WORKSPACE: Submission Viewer + Inspector Tabs */}
          <section className="lg:col-span-8 space-y-5 min-w-0">
            {selectedRow && selectedStudent ? (
              <>
                {/* Prev / Next Navigation Bar (G3) */}
                <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--text-ink)] truncate">
                        {selectedStudent.name}
                      </h2>
                      <span className="font-mono text-xs text-[var(--text-ink-3)]">
                        NIM {selectedStudent.nim}
                      </span>
                      {isDirty && (
                        <span className="px-2 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[10px] font-semibold">
                          Belum disimpan
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 tabular-nums">
                      Pintasan: [ / ] atau Alt+↑/↓ pindah peserta · Ctrl/Cmd+S simpan draf
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentFilteredIndex <= 0}
                      onClick={() => goToRelative(-1)}
                      aria-label="Peserta sebelumnya"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      Sebelumnya
                    </button>
                    <span className="text-xs font-mono text-[var(--text-ink-3)] px-1.5 tabular-nums">
                      {currentFilteredIndex >= 0 ? currentFilteredIndex + 1 : 0}/{filteredRows.length}
                    </span>
                    <button
                      type="button"
                      disabled={
                        currentFilteredIndex < 0 ||
                        currentFilteredIndex >= filteredRows.length - 1
                      }
                      onClick={() => goToRelative(1)}
                      aria-label="Peserta berikutnya"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40"
                    >
                      Berikutnya
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Non-submitter View */}
                {!selectedSub ||
                selectedSub.status === 'not_started' ||
                selectedSub.status === 'missing' ? (
                  <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-8 text-center space-y-3">
                    <UserX
                      className="w-8 h-8 text-[var(--text-ink-3)] mx-auto"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                        Mahasiswa belum mengumpulkan tugas
                      </h3>
                      <p className="text-xs text-[var(--text-ink-3)] mt-1">
                        Anda dapat mengirim pengingat atau memasukkan lembar kertas atas nama mahasiswa ini.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={Boolean(remindedKeys[`${activeAssignment.id}:${selectedStudent.id}`])}
                        onClick={() => void sendReminder(activeAssignment.id, selectedStudent.id)}
                        className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                      >
                        {remindedKeys[`${activeAssignment.id}:${selectedStudent.id}`]
                          ? 'Pengingat sudah dikirim'
                          : 'Kirim Pengingat'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaperModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                      >
                        <FileScan className="w-3.5 h-3.5" aria-hidden="true" />
                        Input Lembar Kertas
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {resubmittedNotice && (
                      <div
                        role="status"
                        className="p-3.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 flex items-start justify-between gap-2.5 text-xs"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle
                            className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div>
                            <p className="font-semibold text-[var(--text-ink)]">
                              Revisi Baru Diterima — Editor Penilaian Direset
                            </p>
                            <p className="text-[var(--text-ink-2)] mt-0.5">
                              Mahasiswa mengumpulkan revisi baru. Skor rubrik dan umpan balik direset ke pengumpulan terbaru agar nilai lama tidak terbawa.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setResubmittedNotice(false)}
                          aria-label="Tutup pemberitahuan revisi"
                          className="p-1 rounded text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Resubmission cleared prior grade banner (G1) */}
                    {selectedSub.previousGradeSnapshot && (
                      <div
                        role="status"
                        className="p-3.5 rounded-xl bg-[var(--semantic-info-tint)] border border-[var(--semantic-info)]/30 flex items-start gap-2.5 text-xs"
                      >
                        <AlertTriangle
                          className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div>
                          <p className="font-semibold text-[var(--text-ink)]">
                            Pengumpulan Ulang — Nilai Sebelumnya Direset
                          </p>
                          <p className="text-[var(--text-ink-2)] mt-0.5">
                            Skor sebelumnya ({selectedSub.previousGradeSnapshot.score ?? '-'}
                            {selectedSub.previousGradeSnapshot.overrideScore !== undefined
                              ? ` · override ${selectedSub.previousGradeSnapshot.overrideScore}`
                              : ''}
                            ) dihapus saat mahasiswa mengirim revisi terbaru pada{' '}
                            {formatIsoTimestamp(selectedSub.previousGradeSnapshot.clearedAt)}.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Submission Content + Attachment + Link + Inline Marks */}
                    <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-ink-3)] tabular-nums">
                          <span className="font-mono">
                            Revisi #{selectedSub.revisions.length || 1}
                          </span>
                          <span>·</span>
                          <span>Dikumpulkan {formatIsoTimestamp(selectedSub.submittedAt)}</span>
                          {selectedSub.isLate && (
                            <span className="px-2 py-0.5 rounded bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] font-semibold">
                              Terlambat
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() => void handleGenerateAiDraft()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/30 hover:bg-[var(--brand-tint-soft)] disabled:opacity-50 whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          {aiBusy
                            ? 'Membuat draf...'
                            : selectedSub.aiDraft
                            ? 'Buat Ulang Draf AI'
                            : 'Buat Draf AI'}
                        </button>
                      </div>

                      {/* Typed Text */}
                      {selectedSub.textResponse && (
                        <div className="p-4 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                          {selectedSub.textResponse}
                        </div>
                      )}

                      {/* Attachment Card + Download + Extracted Text Preview (G3) */}
                      {selectedSub.attachmentName && (
                        <div className="p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText
                                className="w-4 h-4 text-[var(--brand-text)] shrink-0"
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
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-50 whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              {downloadBusy ? 'Menyiapkan...' : 'Unduh Lampiran'}
                            </button>
                          </div>
                          {selectedSub.attachmentText && (
                            <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-ink-2)] whitespace-pre-wrap max-h-40 overflow-y-auto">
                              {selectedSub.attachmentText}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Safe Link Submission Card (G3) */}
                      {selectedSub.linkUrl && isSafeHttpUrl(selectedSub.linkUrl) && (
                        <a
                          href={selectedSub.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25 text-xs text-[var(--brand-text)] hover:underline"
                        >
                          <span className="truncate font-mono">{selectedSub.linkUrl}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      )}

                      {/* Audio Metadata */}
                      {selectedSub.audioDurationSec !== undefined && (
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] tabular-nums">
                          <Mic className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                          Rekaman audio ({selectedSub.audioDurationSec} detik)
                        </div>
                      )}

                      {/* Lecturer Inline Marks with Severity, Edit & Delete (G2 P1) */}
                      <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                        <p className="text-xs font-semibold text-[var(--text-ink-2)]">
                          Catatan Inline Dosen ({selectedSub.annotations.length})
                        </p>

                        {selectedSub.annotations.map((ann) => {
                          const isEditing = editingAnnId === ann.id;
                          return (
                            <div
                              key={ann.id}
                              className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs space-y-1.5"
                            >
                              {isEditing ? (
                                <div className="space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                    <input
                                      value={editingAnnQuote}
                                      onChange={(e) => setEditingAnnQuote(e.target.value)}
                                      placeholder="Kutipan teks..."
                                      className="sm:col-span-8 px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                                    />
                                    <select
                                      value={editingAnnSeverity}
                                      onChange={(e) =>
                                        setEditingAnnSeverity(e.target.value as AnnotationSeverity)
                                      }
                                      className="sm:col-span-4 px-2 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                                    >
                                      <option value="minor">Minor</option>
                                      <option value="major">Mayor</option>
                                      <option value="positive">Positif</option>
                                    </select>
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={editingAnnComment}
                                    onChange={(e) => setEditingAnnComment(e.target.value)}
                                    className="w-full px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                                  />
                                  <div className="flex justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingAnnId(null)}
                                      className="px-2.5 py-1 rounded text-[11px] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                                    >
                                      Batal
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleCommitAnnotationEdit(ann.id)}
                                      className="px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--brand-action)] text-white"
                                    >
                                      Simpan
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${severityChipClass(
                                          ann.severity
                                        )}`}
                                      >
                                        {SEVERITY_LABEL[ann.severity ?? 'minor']}
                                      </span>
                                      <span className="font-mono text-[var(--brand-text)]">
                                        &ldquo;{ann.quote}&rdquo;
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        aria-label="Edit catatan inline"
                                        onClick={() => {
                                          setEditingAnnId(ann.id);
                                          setEditingAnnQuote(ann.quote);
                                          setEditingAnnComment(ann.comment);
                                          setEditingAnnSeverity(ann.severity ?? 'minor');
                                        }}
                                        className="p-1 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label="Hapus catatan inline"
                                        onClick={() =>
                                          void deleteSubmissionAnnotation(selectedSub.id, ann.id)
                                        }
                                        className="p-1 rounded text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  <p className="text-[var(--text-ink-2)]">{ann.comment}</p>
                                </>
                              )}
                            </div>
                          );
                        })}

                        <form
                          onSubmit={(e) => void handleAddAnnotation(e)}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                        >
                          <input
                            value={annQuote}
                            onChange={(e) => setAnnQuote(e.target.value)}
                            placeholder="Kutipan frasa jawaban..."
                            className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                          />
                          <input
                            value={annComment}
                            onChange={(e) => setAnnComment(e.target.value)}
                            placeholder="Catatan untuk mahasiswa..."
                            className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                          />
                          <select
                            aria-label="Tingkat catatan"
                            value={annSeverity}
                            onChange={(e) =>
                              setAnnSeverity(e.target.value as AnnotationSeverity)
                            }
                            className="sm:col-span-2 px-2 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)]"
                          >
                            <option value="minor">Minor</option>
                            <option value="major">Mayor</option>
                            <option value="positive">Positif</option>
                          </select>
                          <button
                            type="submit"
                            className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                          >
                            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
                            Tambah
                          </button>
                        </form>
                      </div>
                    </div>

                    {/* Inspector Tabs: Penilaian | Draf AI | Riwayat Nilai */}
                    <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-xs gap-1">
                      <button
                        type="button"
                        onClick={() => setInspectorTab('grade')}
                        className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                          inspectorTab === 'grade'
                            ? 'bg-[var(--control-dark)] text-[var(--on-control-dark)]'
                            : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        Penilaian &amp; Rubrik
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectorTab('ai_draft')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors ${
                          inspectorTab === 'ai_draft'
                            ? 'bg-[var(--control-dark)] text-[var(--on-control-dark)]'
                            : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        Draf AI
                        {pendingFindingsForSelected > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] tabular-nums">
                            {pendingFindingsForSelected}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectorTab('history')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors ${
                          inspectorTab === 'history'
                            ? 'bg-[var(--control-dark)] text-[var(--on-control-dark)]'
                            : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        <History className="w-3.5 h-3.5" aria-hidden="true" />
                        Riwayat Nilai
                      </button>
                    </div>

                    {/* TAB 1: PENILAIAN & RUBRIK */}
                    {inspectorTab === 'grade' && (
                      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
                        {/* Readiness blockers notice */}
                        {selectedReadiness && !selectedReadiness.ready && (
                          <div
                            role="alert"
                            className="p-3.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 space-y-1 text-xs"
                          >
                            <p className="font-semibold text-[var(--semantic-warning)] flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                              Penerbitan belum dapat dilakukan:
                            </p>
                            <ul className="list-disc list-inside text-[var(--text-ink-2)] space-y-0.5">
                              {selectedReadiness.reasons.map((reason, i) => (
                                <li key={i}>{reason}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                            Rubrik &amp; Skor Akhir
                          </h3>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              aria-label="Total skor"
                              min={0}
                              max={activeAssignment.points}
                              value={score}
                              onChange={(e) => setScore(Number(e.target.value) || 0)}
                              className="w-20 px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-sm font-semibold text-right text-[var(--text-ink)] tabular-nums"
                            />
                            <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                              / {activeAssignment.points} poin
                            </span>
                          </div>
                        </div>

                        {!draftScoreValidation.ok && (
                          <p className="text-xs text-[var(--semantic-danger)] font-medium">
                            {draftScoreValidation.error}
                          </p>
                        )}
                        {draftScoreValidation.ok && missingCriteriaCount > 0 && (
                          <p className="text-xs text-[var(--semantic-warning)] font-medium">
                            {missingCriteriaCount} kriteria rubrik belum dinilai. Anda dapat menyimpan draf sementara, tetapi semua kriteria harus diisi sebelum diterbitkan.
                          </p>
                        )}

                        <div className="space-y-3">
                          {activeAssignment.rubric.map((crit) => (
                            <div key={crit.id} className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-[var(--text-ink)]">
                                  {crit.title}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    aria-label={`Skor kriteria ${crit.title}`}
                                    min={0}
                                    max={crit.maxPoints}
                                    placeholder="—"
                                    value={rubricScores[crit.id] !== undefined ? rubricScores[crit.id] : ''}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim();
                                      if (raw === '') {
                                        handleSelectRubricLevel(crit.id, undefined);
                                        return;
                                      }
                                      const parsed = Number(raw);
                                      if (Number.isFinite(parsed)) {
                                        handleSelectRubricLevel(crit.id, parsed);
                                      }
                                    }}
                                    className="w-16 px-2 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs text-right text-[var(--text-ink)] tabular-nums"
                                  />
                                  <span className="font-mono text-[var(--text-ink-3)] tabular-nums">
                                    / {crit.maxPoints}
                                  </span>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                {crit.levels.map((lvl) => {
                                  const active = rubricScores[crit.id] === lvl.points;
                                  return (
                                    <button
                                      key={lvl.label}
                                      type="button"
                                      onClick={() => handleSelectRubricLevel(crit.id, lvl.points)}
                                      className={`p-2 rounded-lg border text-left text-xs transition-colors ${
                                        active
                                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--text-ink)]'
                                          : 'border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                                      }`}
                                    >
                                      <p className="font-semibold tabular-nums">
                                        {lvl.label} ({lvl.points})
                                      </p>
                                      <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 line-clamp-2">
                                        {lvl.description}
                                      </p>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                            Umpan Balik Tertulis untuk Mahasiswa
                          </label>
                          <textarea
                            rows={4}
                            value={feedback}
                            onChange={(e) => setFeedback(e.target.value)}
                            placeholder="Tulis umpan balik konstruktif atau salin dari temuan AI yang disetujui..."
                            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)]"
                          />
                        </div>

                        {/* Manual Override Section */}
                        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-ink-3)]">
                              {selectedSub.overrideScore !== undefined
                                ? `Skor override aktif: ${selectedSub.overrideScore}/${activeAssignment.points} (${selectedSub.overrideReason})`
                                : 'Perlu penyesuaian skor di luar jumlah rubrik?'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setOverrideOpen((v) => !v)}
                              className="font-medium text-[var(--brand-text)] hover:underline"
                            >
                              {overrideOpen ? 'Tutup Override' : 'Override Skor Manual'}
                            </button>
                          </div>

                          {overrideOpen && (
                            <form
                              onSubmit={(e) => void handleSaveOverride(e)}
                              className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                            >
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] text-[var(--text-ink-2)] mb-1">
                                  Skor (0–{activeAssignment.points})
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={activeAssignment.points}
                                  value={overrideScore}
                                  onChange={(e) => setOverrideScore(Number(e.target.value) || 0)}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs tabular-nums"
                                />
                              </div>
                              <div className="sm:col-span-6">
                                <label className="block text-[11px] text-[var(--text-ink-2)] mb-1">
                                  Alasan override (wajib tercatat di audit)
                                </label>
                                <input
                                  required
                                  value={overrideReason}
                                  onChange={(e) => setOverrideReason(e.target.value)}
                                  placeholder="Mis. Penyesuaian kebijakan keterlambatan..."
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                                />
                              </div>
                              <button
                                type="submit"
                                className="sm:col-span-3 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                              >
                                Simpan Override
                              </button>
                            </form>
                          )}
                        </div>

                        {/* Save / Publish / Republish / Unrelease Action Row */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-subtle)]">
                          <p className="text-xs text-[var(--text-ink-3)]">
                            {selectedSub.released
                              ? `Diterbitkan ${formatIsoTimestamp(selectedSub.releasedAt)}. Perubahan pasca-terbit tercatat di riwayat.`
                              : 'Nilai draf tersembunyi dari mahasiswa sampai Anda menerbitkannya.'}
                          </p>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {publishDisabledReason && (
                              <span className="text-[11px] text-[var(--semantic-warning)] font-medium">
                                {publishDisabledReason}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={
                                savingDraft ||
                                publishing ||
                                !draftScoreValidation.ok ||
                                releasedDraftBlocked
                              }
                              title={releasedDraftBlocked ? publishDisabledReason : undefined}
                              onClick={() => void handleSaveDraft()}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 whitespace-nowrap"
                            >
                              <Save className="w-3.5 h-3.5" aria-hidden="true" />
                              {savingDraft ? 'Menyimpan...' : 'Simpan Draf'}
                            </button>

                            {selectedSub.released ? (
                              <>
                                <button
                                  type="button"
                                  disabled={unreleaseBusy || publishing}
                                  onClick={() => void handleUnrelease()}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] disabled:opacity-50 whitespace-nowrap"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                  {unreleaseBusy ? 'Membatalkan...' : 'Batalkan Terbit'}
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    publishing || !selectedReadiness?.ready || !publishScoreValidation.ok
                                  }
                                  onClick={() => setPublishConfirmMode('republish')}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                                  Terbitkan Ulang
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={
                                  publishing || !selectedReadiness?.ready || !publishScoreValidation.ok
                                }
                                onClick={() => setPublishConfirmMode('publish')}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 whitespace-nowrap"
                              >
                                {selectedReadiness?.ready && publishScoreValidation.ok ? (
                                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                {publishing ? 'Menerbitkan...' : 'Terbitkan Nilai'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* TAB 2: AI DRAFT REVIEW (G2) */}
                    {inspectorTab === 'ai_draft' && (
                      <AiDraftReviewPanel
                        submission={selectedSub}
                        assignment={activeAssignment}
                        aiBusy={aiBusy}
                        reviewBusy={reviewBusy}
                        onGenerateDraft={() => void handleGenerateAiDraft()}
                        onReviewFinding={async (payload) => {
                          setReviewBusy(true);
                          await reviewSubmissionAiDraft(selectedSub.id, payload);
                          setReviewBusy(false);
                        }}
                        onApplyApprovedFeedback={(text) => {
                          setFeedback(text);
                          setInspectorTab('grade');
                          pushToast(
                            'Temuan AI yang disetujui disalin ke kolom umpan balik.',
                            'info'
                          );
                        }}
                        onFlagMissedError={async (note) => {
                          await flagAIMissedError(selectedSub.id, note);
                        }}
                      />
                    )}

                    {/* TAB 3: GRADE HISTORY (G3 + G5) */}
                    {inspectorTab === 'history' && (
                      <GradeHistoryPanel
                        submissionId={selectedSub.id}
                        refreshKey={historyRefreshKey}
                      />
                    )}
                  </>
                )}
              </>
            ) : (
              <EmptyState
                title="Pilih peserta di sisi kiri"
                description="Pilih salah satu mahasiswa dari daftar peserta untuk melihat jawaban, draf AI, dan penilaian rubrik."
                icon={CheckCircle2}
              />
            )}
          </section>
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
    </div>
  );
};
