import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  ListFilter,
  Lock,
  Save,
  Search,
  Send,
  Sparkles,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TKey } from '../../i18n';
import type {
  AnnotationSeverity,
  BatchAiJob,
  LiveAnswerOverride,
  LiveAnswerOverrides,
  LiveClassSession,
  LiveStudentAttempt,
  StudentProfile,
} from '../../types/lms';
import {
  computeLiveSessionGradingStats,
  computeLiveSessionWindow,
  formatJakartaDateShort,
  resolveLiveAttemptStatus,
  type LiveAttemptGradingStatus,
} from '../../shared/liveClassHelpers';
import {
  buildLiveAnswerCards,
  classifyLiveAttemptAnswersPresence,
} from '../../shared/liveAnswerCards';
import {
  buildLiveAttemptAiSummaryFeedback,
  computeLiveCombinedSuggestedScore,
  evaluateLiveAnswerAiEligibility,
  isWrittenLiveElement,
  summarizeLiveAttemptAi,
  type LiveAnswerAiEligibility,
} from '../../shared/liveAiGrading';
import { classifyLiveElement } from '../../shared/liveClosedToken';
import { mergeAiFeedback } from '../../shared/markedScript';
import { studentsInSection } from '../../shared/liveSessionAudience';
import {
  filterBySection,
  type SectionSelection,
} from '../../shared/penilaianSort';
import {
  countRosterBySection,
  effectiveSectionSelection,
} from '../../shared/rosterView';
import {
  isSameRoute,
  resolvePenilaianReturnRoute,
} from '../../shared/navigationHistory';
import { resolvePathDeepLink } from '../../shared/navigation';
import { api, generateRequestId } from '../../data/api';
import { ClassFilterSelect, useClassSelectionLabel } from '../course/ClassFilterSelect';
import { useCourseSections } from '../course/useCourseSections';
import { useStudentClassesState } from '../course/useStudentClasses';
import {
  InspectorTabs,
  StatusPill,
  ToolbarPrimaryButton,
  ToolbarSecondaryButton,
  ToolbarSelect,
  WorkspacePanel,
  useWorkspacePanelState,
} from '../workspace';
import { ConfirmDialog, EmptyState, ForbiddenState, LogoLoader, NotFoundState } from '../states';
import { CountBadgePop } from '../motion';
import { Select } from '../ui/controls';
import { AcceptHighConfidenceModal } from './AcceptHighConfidenceModal';
import { BatchPreGradeModal } from './BatchPreGradeModal';
import { BatchPreGradeStatusBar } from './BatchPreGradeStatusBar';
import { UnsavedChangesModal } from './GradingModals';
import { GradingWorkspaceFrame } from './GradingWorkspaceFrame';
import { LiveAiReviewPanel } from './LiveAiReviewPanel';
import { LiveGradingAnswers } from './LiveGradingAnswers';
import { LivePollDistributionCard } from './LivePollDistributionCard';
import { AiCommentHint } from './AiCommentHint';
import { aiPartOfFeedback } from '../../shared/aiComments';

type LiveRailSort = 'roster' | 'name-asc' | 'needs-review-first';
type LiveRailStatusFilter = LiveAttemptGradingStatus | 'ai_suggested';
type LiveInspectorTab = 'grade' | 'ai_draft';

const STATUS_FILTER_OPTIONS: Array<{
  value: LiveRailStatusFilter;
  labelKey: TKey;
}> = [
  { value: 'needs_review', labelKey: 'liveGrading.status.needsReview' },
  { value: 'ai_suggested', labelKey: 'liveGrading.filter.aiSuggested' },
  { value: 'graded', labelKey: 'liveGrading.status.graded' },
  { value: 'published', labelKey: 'liveGrading.status.published' },
  { value: 'not_submitted', labelKey: 'liveGrading.status.notSubmitted' },
];

function canonicalOverrides(value?: LiveAnswerOverrides | null): string {
  if (!value) return '{}';
  const entries = Object.entries(value)
    .filter(([, v]) => v === 'correct' || v === 'wrong')
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(Object.fromEntries(entries));
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface LiveClassGradingViewProps {
  courseId: string;
  sessionId: string;
  initialStudentId?: string;
  returnTo?: string;
}

export const LiveClassGradingView: React.FC<LiveClassGradingViewProps> = ({
  courseId,
  sessionId,
  initialStudentId,
  returnTo,
}) => {
  const {
    role,
    courses,
    students,
    liveSessions,
    previousRoute,
    getCourseById,
    refreshLiveSession,
    gradeLiveAttempt,
    addLiveAttemptAnnotation,
    updateLiveAttemptAnnotation,
    deleteLiveAttemptAnnotation,
    generateLiveAttemptAiDraft,
    reviewLiveAttemptAiFinding,
    acceptHighConfidenceLiveAttempts,
    releaseLiveSessionResults,
    navigate,
    goBack,
    registerNavigationGuard,
    pushToast,
    workspaceLoading,
  } = useLMS();
  const { t, locale } = useI18n();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const isAdminReadOnly = role === 'admin';
  const course = getCourseById(courseId) ?? courses.find((c) => c.id === courseId);
  const contextSession = liveSessions.find((s) => s.id === sessionId);

  // Admin may not have liveSessions hydrated in workspace, so fetch on demand too
  const [fetchedSession, setFetchedSession] = useState<LiveClassSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);

  useEffect(() => {
    if (role === 'mahasiswa') return;
    let cancelled = false;
    setFetchedSession(null);
    if (role === 'dosen') {
      void refreshLiveSession(sessionId);
      return;
    }
    setLoadingSession(true);
    void api.liveClass.get(sessionId).then((res) => {
      if (cancelled) return;
      setLoadingSession(false);
      if (res.ok) setFetchedSession(res.data.session);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId, role, refreshLiveSession]);

  const session = contextSession ?? fetchedSession;

  const { sections: courseClasses, ready: classesReady } = useCourseSections(courseId, Boolean(courseId));
  const { map: studentClasses, status: studentClassesStatus } = useStudentClassesState(
    courseId,
    Boolean(courseId)
  );
  const classLabelOf = useClassSelectionLabel(courseClasses);

  // Course-scoped live sessions for toolbar session switcher
  const courseSessions = useMemo(
    () =>
      liveSessions
        .filter((s) => s.courseId === courseId && s.status !== 'cancelled')
        .sort((a, b) => `${b.scheduledDate}T${b.startTime}`.localeCompare(`${a.scheduledDate}T${a.startTime}`)),
    [liveSessions, courseId]
  );

  // Build roster for this session (respecting session.sectionId if scoped, plus any attempt students)
  const sessionRoster = useMemo(() => {
    if (!session) return [] as Array<{ student: StudentProfile; sectionId: string | null; sectionName?: string }>;
    const scoped = studentsInSection(students, session.sectionId, studentClasses);
    const byId = new Map<string, StudentProfile>(scoped.map((s) => [s.id, s]));
    for (const sid of Object.keys(session.attempts)) {
      if (!byId.has(sid)) {
        const match = students.find((s) => s.id === sid);
        byId.set(
          sid,
          match ?? {
            id: sid,
            name: sid,
            nim: '',
            email: '',
            major: '',
            year: '',
            initials: sid.slice(0, 2).toUpperCase(),
            language: 'id',
            practiceSessionsCount: 0,
            feedbackUptakeRate: 0,
          }
        );
      }
    }
    return Array.from(byId.values()).map((student) => {
      const assigned = studentClasses.get(student.id);
      const sectionId = assigned?.sectionId ?? session.sectionId ?? null;
      const sectionName =
        assigned?.sectionName ??
        courseClasses.find((sec) => sec.id === sectionId)?.name;
      return { student, sectionId, sectionName };
    });
  }, [session, students, studentClasses, courseClasses]);

  const [now] = useState(() => new Date());
  const windowInfo = useMemo(
    () => (session ? computeLiveSessionWindow(session, now, localeKey) : null),
    [session, now, localeKey]
  );

  // Panel open/close state
  const leftPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:live-grading:left',
    defaultOpen: true,
  });
  const rightPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:live-grading:right',
    defaultOpen: true,
  });

  // Rail filters & sort
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState<Set<LiveRailStatusFilter>>(
    () => new Set()
  );
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement | null>(null);
  const [sortBy, setSortBy] = useState<LiveRailSort>('roster');
  const [classFilter, setClassFilter] = useState<SectionSelection>('all');

  useEffect(() => {
    if (!statusMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStatusMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEscape);
    };
  }, [statusMenuOpen]);

  const hasMultiClassFilter = !session?.sectionId && courseClasses.length > 1;
  const activeClass: SectionSelection = hasMultiClassFilter
    ? effectiveSectionSelection(
        classFilter,
        courseClasses.map((sec) => sec.id)
      )
    : 'all';
  const classCounts = useMemo(
    () => countRosterBySection(sessionRoster.map((r) => ({ sectionId: r.sectionId }))),
    [sessionRoster]
  );

  const scopedRows = useMemo(() => {
    if (!session) return [];
    const base =
      activeClass === 'all'
        ? sessionRoster
        : filterBySection(sessionRoster, activeClass);
    return base.map((entry, rosterIndex) => {
      const attempt = session.attempts[entry.student.id];
      const status = resolveLiveAttemptStatus(attempt, session);
      const aiSummary = summarizeLiveAttemptAi(attempt, session.elements);
      const answerPresence = classifyLiveAttemptAnswersPresence(
        attempt,
        session.elements,
        session.activities
      );
      return {
        ...entry,
        rosterIndex,
        attempt,
        status,
        aiSummary,
        answerPresence,
      };
    });
  }, [session, sessionRoster, activeClass]);

  const hasWrittenElements = useMemo(
    () => Boolean(session?.elements.some(isWrittenLiveElement)),
    [session]
  );

  const showBulkAiToolbarBtn = useMemo(
    () =>
      Boolean(
        session?.elements.some((el) => {
          const kind = classifyLiveElement(el);
          return kind === 'manual_essay' || kind === 'keyed_closed_list' || kind === 'manual_no_key';
        })
      ),
    [session]
  );

  const highConfidenceSummary = useMemo(() => {
    let qualifyingCount = 0;
    let excludedCount = 0;
    for (const row of scopedRows) {
      if (row.aiSummary.isHighConfidenceQualifying) {
        qualifyingCount += 1;
      } else if (row.aiSummary.hasPendingSuggestion && row.status !== 'not_submitted') {
        excludedCount += 1;
      }
    }
    return { qualifyingCount, excludedCount };
  }, [scopedRows]);

  const stats = useMemo(
    () =>
      session
        ? computeLiveSessionGradingStats(
            session,
            scopedRows.map((r) => r.student.id)
          )
        : null,
    [session, scopedRows]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = scopedRows.filter((row) => {
      if (selectedStatuses.size > 0) {
        const matchesDirectStatus = selectedStatuses.has(row.status);
        const matchesAiSuggested =
          selectedStatuses.has('ai_suggested') &&
          row.status !== 'not_submitted' &&
          row.aiSummary.hasPendingSuggestion;
        if (!matchesDirectStatus && !matchesAiSuggested) {
          return false;
        }
      }
      if (q) {
        const hay = `${row.student.name} ${row.student.nim} ${row.sectionName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'name-asc') {
      sorted.sort((a, b) => a.student.name.localeCompare(b.student.name, localeKey));
    } else if (sortBy === 'needs-review-first') {
      const rank = (s: LiveAttemptGradingStatus) =>
        s === 'needs_review' ? 0 : s === 'graded' ? 1 : s === 'published' ? 2 : 3;
      sorted.sort(
        (a, b) =>
          rank(a.status) - rank(b.status) ||
          a.student.name.localeCompare(b.student.name, localeKey)
      );
    } else {
      sorted.sort((a, b) => a.rosterIndex - b.rosterIndex);
    }
    return sorted;
  }, [scopedRows, selectedStatuses, searchQuery, sortBy, localeKey]);

  // Selected student
  const [selectedStudentId, setSelectedStudentId] = useState<string>(initialStudentId ?? '');

  useEffect(() => {
    if (initialStudentId) {
      setSelectedStudentId(initialStudentId);
      setSelectedStatuses(new Set());
      setSearchQuery('');
      setClassFilter('all');
    }
  }, [initialStudentId, sessionId]);

  const selectedRow = useMemo(() => {
    if (selectedStudentId) {
      const inFiltered = filteredRows.find((r) => r.student.id === selectedStudentId);
      if (inFiltered) return inFiltered;
      const inScoped = scopedRows.find((r) => r.student.id === selectedStudentId);
      if (inScoped) return inScoped;
    }
    const firstNeedsReview = filteredRows.find((r) => r.status === 'needs_review');
    const firstSubmitted = filteredRows.find((r) => r.status !== 'not_submitted');
    return firstNeedsReview ?? firstSubmitted ?? filteredRows[0] ?? null;
  }, [filteredRows, scopedRows, selectedStudentId]);

  useEffect(() => {
    if (selectedRow && selectedRow.student.id !== selectedStudentId) {
      setSelectedStudentId(selectedRow.student.id);
    }
  }, [selectedRow, selectedStudentId]);

  const selectedAttempt: LiveStudentAttempt | undefined = selectedRow?.attempt;
  const isReleased = Boolean(session?.resultsReleasedAt);
  const isLocked = isAdminReadOnly || isReleased;

  // Draft grading state for currently selected student
  const [scoreText, setScoreText] = useState('');
  const [feedbackText, setFeedbackText] = useState('');
  const [overridesDraft, setOverridesDraft] = useState<LiveAnswerOverrides>({});
  const [userEditedScore, setUserEditedScore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [releaseModalOpen, setReleaseModalOpen] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  // Inline marking, inspector tabs, & single/bulk AI state
  const [inspectorTab, setInspectorTab] = useState<LiveInspectorTab>('grade');
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const [aiBusyElementId, setAiBusyElementId] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [acceptHighConfModalOpen, setAcceptHighConfModalOpen] = useState(false);
  const [acceptHighConfBusy, setAcceptHighConfBusy] = useState(false);
  const [activeBatch, setActiveBatch] = useState<BatchAiJob | null>(null);
  const [batchActionBusy, setBatchActionBusy] = useState(false);
  const feedbackInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setActiveMarkId(null);
  }, [session?.id, selectedRow?.student.id]);

  // Load most recent batch AI job for this live session (lecturer only)
  const loadLatestBatch = useCallback(async () => {
    if (!session || isAdminReadOnly) return;
    const res = await api.liveClass.listBatches(session.id);
    if (!res.ok) return;
    const latest = res.data.batches[0] ?? null;
    if (!latest) {
      setActiveBatch(null);
      return;
    }
    const isActive = latest.status === 'queued' || latest.status === 'running';
    const isFailed = latest.status === 'partly_failed' || latest.status === 'failed';
    const ts = latest.completedAt ?? latest.startedAt ?? null;
    const recentMs = ts ? Date.now() - Date.parse(ts) : Infinity;
    if (isActive || isFailed || recentMs < 15 * 60 * 1000) {
      setActiveBatch(latest);
    } else {
      setActiveBatch(null);
    }
  }, [session, isAdminReadOnly]);

  useEffect(() => {
    setActiveBatch(null);
    void loadLatestBatch();
  }, [sessionId, isAdminReadOnly]);

  // Poll active batch AI job every 3 seconds until terminal
  useEffect(() => {
    if (!session || !activeBatch) return;
    if (activeBatch.status !== 'queued' && activeBatch.status !== 'running') return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void api.liveClass.getBatch(activeBatch.id).then((res) => {
        if (cancelled || !res.ok) return;
        const next = res.data.batch;
        const progressed =
          next.succeededCount !== activeBatch.succeededCount ||
          next.status !== activeBatch.status;
        setActiveBatch(next);
        if (progressed) {
          void refreshLiveSession(session.id);
        }
      });
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session, activeBatch, refreshLiveSession]);

  // Compute cards & live auto summary using current draft overrides
  const cardsResult = useMemo(() => {
    if (!session || !selectedAttempt) return null;
    return buildLiveAnswerCards(
      session.elements,
      session.activities,
      selectedAttempt.answers ?? {},
      overridesDraft
    );
  }, [session, selectedAttempt, overridesDraft]);

  // Baseline cards (stored overrides) for initializing suggested prefill
  const storedCardsResult = useMemo(() => {
    if (!session || !selectedAttempt) return null;
    return buildLiveAnswerCards(
      session.elements,
      session.activities,
      selectedAttempt.answers ?? {},
      selectedAttempt.answerOverrides ?? {}
    );
  }, [session, selectedAttempt]);

  const combinedScoreHint = useMemo(() => {
    if (!session || !selectedAttempt) return null;
    return computeLiveCombinedSuggestedScore(
      session.elements,
      session.activities,
      { ...selectedAttempt, answerOverrides: overridesDraft }
    );
  }, [session, selectedAttempt, overridesDraft]);

  const aiSummaryFeedback = useMemo(
    () => (session && selectedAttempt ? buildLiveAttemptAiSummaryFeedback(session.elements, selectedAttempt) : ''),
    [session, selectedAttempt]
  );

  const aiEligibilityByElementId = useMemo(() => {
    const map: Record<string, LiveAnswerAiEligibility> = {};
    if (!session || !selectedAttempt) return map;
    for (const el of session.elements) {
      map[el.id] = evaluateLiveAnswerAiEligibility(el, selectedAttempt, session.elements, {
        allowExistingDraft: true,
      });
    }
    return map;
  }, [session, selectedAttempt]);

  const attemptSyncKey = `${session?.id ?? ''}:${selectedRow?.student.id ?? ''}:${selectedAttempt?.score ?? 'none'}:${selectedAttempt?.feedback ?? ''}:${canonicalOverrides(selectedAttempt?.answerOverrides)}`;

  useEffect(() => {
    if (!selectedAttempt) {
      setScoreText('');
      setFeedbackText('');
      setOverridesDraft({});
      setUserEditedScore(false);
      return;
    }
    const storedOverrides = { ...(selectedAttempt.answerOverrides ?? {}) };
    setOverridesDraft(storedOverrides);
    setFeedbackText(selectedAttempt.feedback ?? '');
    setUserEditedScore(false);
    if (Number.isFinite(selectedAttempt.score)) {
      setScoreText(String(selectedAttempt.score));
    } else if (
      storedCardsResult &&
      !storedCardsResult.unmappedAnswers &&
      !storedCardsResult.noRealAnswers &&
      storedCardsResult.autoSummary.scaledScore100 !== null &&
      storedCardsResult.autoSummary.scaledScore100 !== undefined
    ) {
      setScoreText(String(storedCardsResult.autoSummary.scaledScore100));
    } else {
      setScoreText('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptSyncKey]);

  const hasStoredScore = Boolean(selectedAttempt && Number.isFinite(selectedAttempt.score));
  const scaledAutoScore = cardsResult?.autoSummary.scaledScore100 ?? null;

  // When no stored score exists and the lecturer toggles an override without manually typing a score, update suggested prefill live
  const handleToggleOverride = useCallback(
    (elementId: string, next: LiveAnswerOverride | null) => {
      if (isLocked || !session || !selectedAttempt) return;
      setOverridesDraft((prev) => {
        const updated: LiveAnswerOverrides = { ...prev };
        if (next === null) delete updated[elementId];
        else updated[elementId] = next;

        if (!hasStoredScore && !userEditedScore) {
          const recalculated = buildLiveAnswerCards(
            session.elements,
            session.activities,
            selectedAttempt.answers ?? {},
            updated
          );
          if (recalculated.autoSummary.scaledScore100 !== null) {
            setScoreText(String(recalculated.autoSummary.scaledScore100));
          }
        }
        return updated;
      });
    },
    [isLocked, session, selectedAttempt, hasStoredScore, userEditedScore]
  );

  // Dirty detection
  const initialScoreForDirty = useMemo(() => {
    if (!selectedAttempt) return '';
    if (Number.isFinite(selectedAttempt.score)) return String(selectedAttempt.score);
    if (storedCardsResult?.unmappedAnswers || storedCardsResult?.noRealAnswers) return '';
    const baseAuto = storedCardsResult?.autoSummary.scaledScore100;
    return baseAuto !== null && baseAuto !== undefined ? String(baseAuto) : '';
  }, [selectedAttempt, storedCardsResult]);

  const isDirty = useMemo(() => {
    if (!selectedAttempt || isLocked) return false;
    const scoreChanged = scoreText.trim() !== initialScoreForDirty.trim();
    const feedbackChanged = feedbackText !== (selectedAttempt.feedback ?? '');
    const overridesChanged =
      canonicalOverrides(overridesDraft) !==
      canonicalOverrides(selectedAttempt.answerOverrides);
    return scoreChanged || feedbackChanged || overridesChanged;
  }, [selectedAttempt, isLocked, scoreText, initialScoreForDirty, feedbackText, overridesDraft]);

  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const leaveGuardResolverRef = useRef<((allowed: boolean) => void) | null>(null);

  const resolveLeaveGuard = useCallback((allowed: boolean) => {
    const resolver = leaveGuardResolverRef.current;
    leaveGuardResolverRef.current = null;
    resolver?.(allowed);
  }, []);

  useEffect(() => {
    const unregister = registerNavigationGuard({
      isDirty: () => dirtyRef.current,
      confirmLeave: () =>
        new Promise<boolean>((resolve) => {
          if (leaveGuardResolverRef.current) {
            leaveGuardResolverRef.current(false);
          }
          leaveGuardResolverRef.current = resolve;
          setPendingNavAction(() => () => resolveLeaveGuard(true));
        }),
    });
    return () => {
      unregister();
      if (leaveGuardResolverRef.current) {
        leaveGuardResolverRef.current(false);
        leaveGuardResolverRef.current = null;
      }
    };
  }, [registerNavigationGuard, resolveLeaveGuard]);

  // Parsed 0-100 score validation
  const parsedScore = useMemo(() => {
    const trimmed = scoreText.trim();
    if (!trimmed) return null;
    if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0 || num > 100) return null;
    return Math.round(num);
  }, [scoreText]);

  const scoreError =
    scoreText.trim().length > 0 && parsedScore === null
      ? t('liveGrading.scoreRangeError')
      : undefined;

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
      if (saving || releasing) return;
      if (isDirty) {
        setPendingNavAction(() => action);
        return;
      }
      action();
    },
    [isDirty, saving, releasing]
  );

  // Navigation helpers
  const currentIndex = filteredRows.findIndex(
    (r) => r.student.id === selectedRow?.student.id
  );

  const goToRelative = useCallback(
    (delta: number) => {
      const target = filteredRows[currentIndex + delta];
      if (target) {
        guardUnsaved(() => setSelectedStudentId(target.student.id));
      }
    },
    [filteredRows, currentIndex, guardUnsaved]
  );

  const goToNextNeedsReview = useCallback(
    (skipGuard = false) => {
      if (filteredRows.length === 0) return;
      const ordered = [
        ...filteredRows.slice(currentIndex + 1),
        ...filteredRows.slice(0, Math.max(0, currentIndex)),
      ];
      const nextReview = ordered.find((row) => row.status === 'needs_review');
      const fallback = filteredRows[currentIndex + 1];
      const target = nextReview ?? fallback;
      if (!target) return;
      if (skipGuard) {
        setSelectedStudentId(target.student.id);
      } else {
        guardUnsaved(() => setSelectedStudentId(target.student.id));
      }
    },
    [filteredRows, currentIndex, guardUnsaved]
  );

  const handleSave = useCallback(
    async (advanceAfter = false): Promise<boolean> => {
      if (!session || !selectedRow || !selectedAttempt || isLocked || saving) return false;
      if (parsedScore === null) {
        pushToast(t('liveGrading.scoreRequired'), 'error');
        return false;
      }
      setSaving(true);
      try {
        const cleanOverrides =
          Object.keys(overridesDraft).length > 0 ? overridesDraft : null;
        const ok = await gradeLiveAttempt(
          session.id,
          selectedRow.student.id,
          parsedScore,
          feedbackText,
          cleanOverrides,
          selectedAttempt.revision
        );
        if (ok && advanceAfter) {
          goToNextNeedsReview(true);
        }
        return ok;
      } finally {
        setSaving(false);
      }
    },
    [
      session,
      selectedRow,
      selectedAttempt,
      isLocked,
      saving,
      parsedScore,
      overridesDraft,
      gradeLiveAttempt,
      feedbackText,
      goToNextNeedsReview,
      pushToast,
      t,
    ]
  );

  const handleRelease = async () => {
    if (!session || isLocked || session.status !== 'completed' || releasing) return;
    setReleasing(true);
    try {
      const ok = await releaseLiveSessionResults(session.id);
      if (ok) setReleaseModalOpen(false);
    } finally {
      setReleasing(false);
    }
  };

  // Inline annotation & AI action handlers
  const handleAddAnnotation = useCallback(
    async (
      elementId: string,
      quote: string,
      comment: string,
      severity: AnnotationSeverity
    ) => {
      if (!session || !selectedRow || !selectedAttempt || isLocked) return;
      await addLiveAttemptAnnotation(session.id, selectedRow.student.id, {
        elementId,
        quote,
        comment,
        severity,
        baseRevision: selectedAttempt.revision,
      });
    },
    [session, selectedRow, selectedAttempt, isLocked, addLiveAttemptAnnotation]
  );

  const handleUpdateAnnotation = useCallback(
    async (
      elementId: string,
      annotationId: string,
      payload: { quote?: string; comment?: string; severity?: AnnotationSeverity }
    ) => {
      if (!session || !selectedRow || !selectedAttempt || isLocked) return;
      setReviewBusy(true);
      try {
        await updateLiveAttemptAnnotation(session.id, selectedRow.student.id, annotationId, {
          elementId,
          ...payload,
          baseRevision: selectedAttempt.revision,
        });
      } finally {
        setReviewBusy(false);
      }
    },
    [session, selectedRow, selectedAttempt, isLocked, updateLiveAttemptAnnotation]
  );

  const handleDeleteAnnotation = useCallback(
    async (elementId: string, annotationId: string) => {
      if (!session || !selectedRow || !selectedAttempt || isLocked) return;
      setReviewBusy(true);
      try {
        await deleteLiveAttemptAnnotation(session.id, selectedRow.student.id, annotationId, {
          elementId,
          baseRevision: selectedAttempt.revision,
        });
      } finally {
        setReviewBusy(false);
      }
    },
    [session, selectedRow, selectedAttempt, isLocked, deleteLiveAttemptAnnotation]
  );

  const handleGenerateElementAi = useCallback(
    async (elementId: string) => {
      if (!session || !selectedRow || !selectedAttempt || isLocked || aiBusyElementId) return;
      setAiBusyElementId(elementId);
      try {
        const updated = await generateLiveAttemptAiDraft(
          session.id,
          selectedRow.student.id,
          elementId
        );
        if (updated) {
          setInspectorTab('ai_draft');
        }
      } finally {
        setAiBusyElementId(null);
      }
    },
    [session, selectedRow, selectedAttempt, isLocked, aiBusyElementId, generateLiveAttemptAiDraft]
  );

  const handleGenerateAllAi = useCallback(async () => {
    if (!session || !selectedRow || !selectedAttempt || isLocked || aiBusyElementId) return;
    setAiBusyElementId('__all__');
    try {
      await generateLiveAttemptAiDraft(session.id, selectedRow.student.id);
    } finally {
      setAiBusyElementId(null);
    }
  }, [session, selectedRow, selectedAttempt, isLocked, aiBusyElementId, generateLiveAttemptAiDraft]);

  const handleReviewAiFinding = useCallback(
    async (
      elementId: string,
      payload: {
        action: 'approve' | 'edit' | 'reject' | 'approve_all';
        findingId?: string;
        editedComment?: string;
      }
    ) => {
      if (!session || !selectedRow || !selectedAttempt || isLocked || reviewBusy) return;
      setReviewBusy(true);
      try {
        await reviewLiveAttemptAiFinding(session.id, selectedRow.student.id, {
          elementId,
          ...payload,
          baseRevision: selectedAttempt.revision,
        });
      } finally {
        setReviewBusy(false);
      }
    },
    [session, selectedRow, selectedAttempt, isLocked, reviewBusy, reviewLiveAttemptAiFinding]
  );

  const handleApproveAllAcrossElements = useCallback(async () => {
    if (!session || !selectedRow || !selectedAttempt || isLocked || reviewBusy) return;
    const draftMap = selectedAttempt.aiDraft ?? {};
    const pendingElementIds = session.elements
      .filter((el) => {
        const d = draftMap[el.id];
        return d && Array.isArray(d.findings) && d.findings.some((f) => f.status === 'pending');
      })
      .map((el) => el.id);
    if (pendingElementIds.length === 0) return;
    setReviewBusy(true);
    try {
      let currentRevision = selectedAttempt.revision;
      for (const elId of pendingElementIds) {
        const updated = await reviewLiveAttemptAiFinding(session.id, selectedRow.student.id, {
          elementId: elId,
          action: 'approve_all',
          baseRevision: currentRevision,
        });
        if (!updated) break;
        currentRevision = updated.revision;
      }
    } finally {
      setReviewBusy(false);
    }
  }, [session, selectedRow, selectedAttempt, isLocked, reviewBusy, reviewLiveAttemptAiFinding]);

  const handleInsertAiFeedback = useCallback(
    (aiText: string) => {
      if (isLocked || !aiText.trim()) return;
      setFeedbackText((prev) => mergeAiFeedback(prev, aiText));
      setInspectorTab('grade');
      window.setTimeout(() => feedbackInputRef.current?.focus(), 40);
      pushToast(t('liveGrading.ai.toastFeedbackInserted'), 'info');
    },
    [isLocked, pushToast, t]
  );

  const handleFocusFeedback = useCallback(() => {
    setInspectorTab('grade');
    if (!rightPanel.isOpen) rightPanel.open();
    window.setTimeout(() => feedbackInputRef.current?.focus(), 40);
  }, [rightPanel]);

  const handleRefreshBatch = useCallback(async () => {
    if (!session || !activeBatch || batchActionBusy) return;
    setBatchActionBusy(true);
    try {
      const res = await api.liveClass.getBatch(activeBatch.id);
      if (res.ok) {
        setActiveBatch(res.data.batch);
        await refreshLiveSession(session.id);
      }
    } finally {
      setBatchActionBusy(false);
    }
  }, [session, activeBatch, batchActionBusy, refreshLiveSession]);

  const handleCancelBatch = useCallback(
    async (batchId: string) => {
      if (batchActionBusy) return;
      setBatchActionBusy(true);
      try {
        const res = await api.liveClass.cancelBatch(batchId, generateRequestId());
        if (res.ok) {
          setActiveBatch(res.data.batch);
          pushToast(t('batchPreGrade.toast.cancelled'), 'info');
        } else {
          pushToast(res.error.message, 'error');
        }
      } finally {
        setBatchActionBusy(false);
      }
    },
    [batchActionBusy, pushToast, t]
  );

  const handleRetryBatch = useCallback(
    async (batchId: string, itemIds?: string[]) => {
      if (batchActionBusy) return;
      setBatchActionBusy(true);
      try {
        const res = await api.liveClass.retryBatch(batchId, itemIds, generateRequestId());
        if (res.ok) {
          setActiveBatch(res.data.batch);
          pushToast(
            t('batchPreGrade.toast.retried', { count: res.data.batch.totalItems }),
            'info'
          );
        } else {
          pushToast(res.error.message, 'error');
        }
      } finally {
        setBatchActionBusy(false);
      }
    },
    [batchActionBusy, pushToast, t]
  );

  const activeBatchSectionId = useMemo(() => {
    if (session?.sectionId) return null;
    if (hasMultiClassFilter && activeClass !== 'all') return activeClass;
    return null;
  }, [session?.sectionId, hasMultiClassFilter, activeClass]);

  const handleAcceptHighConfidence = useCallback(async () => {
    if (!session || isLocked || acceptHighConfBusy) return;
    setAcceptHighConfBusy(true);
    try {
      const res = await acceptHighConfidenceLiveAttempts(session.id, activeBatchSectionId);
      if (res) {
        setAcceptHighConfModalOpen(false);
      }
    } finally {
      setAcceptHighConfBusy(false);
    }
  }, [session, isLocked, acceptHighConfBusy, acceptHighConfidenceLiveAttempts, activeBatchSectionId]);

  // Keyboard shortcuts: J next, K prev, N next needing review, Cmd/Ctrl+S save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (!isLocked && selectedAttempt) {
          e.preventDefault();
          void handleSave(false);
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
      if (isEditingField || e.metaKey || e.ctrlKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      if (lower === 'j') {
        e.preventDefault();
        goToRelative(1);
      } else if (lower === 'k') {
        e.preventDefault();
        goToRelative(-1);
      } else if (lower === 'n') {
        e.preventDefault();
        goToNextNeedsReview(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToRelative, goToNextNeedsReview, handleSave, isLocked, selectedAttempt]);

  // Resolve back link target & label
  const penilaianReturnRoute = useMemo(
    () => resolvePenilaianReturnRoute(returnTo, role),
    [returnTo, role]
  );
  const resolvedReturnRoute = useMemo(() => {
    if (penilaianReturnRoute) return penilaianReturnRoute;
    if (returnTo) {
      const parsed = resolvePathDeepLink(returnTo.split('?')[0], returnTo.includes('?') ? `?${returnTo.split('?')[1]}` : '', role);
      if (parsed?.route) return parsed.route;
    }
    return { view: 'live_class', courseId, sessionId } as const;
  }, [penilaianReturnRoute, returnTo, role, courseId, sessionId]);

  const backLabel = penilaianReturnRoute
    ? t('tugas.backToPenilaian')
    : returnTo?.startsWith('/tugas')
    ? t('tugas.backToAssignments')
    : t('liveGrading.backToSession');

  const handleBack = () => {
    guardUnsaved(() => {
      if (previousRoute && isSameRoute(previousRoute, resolvedReturnRoute)) {
        goBack(resolvedReturnRoute);
      } else {
        navigate(resolvedReturnRoute);
      }
    });
  };

  // Students can never access live grading (checked after all hooks)
  if (role === 'mahasiswa') {
    return (
      <ForbiddenState
        title={t('liveGrading.forbiddenTitle')}
        description={t('liveGrading.forbiddenDescription')}
      />
    );
  }

  // Wait for the classes too: they add a filter above the student list and decide who is in it.
  if (
    workspaceLoading ||
    (loadingSession && !session) ||
    !classesReady ||
    studentClassesStatus === 'loading'
  ) {
    return <LogoLoader label={t('common.loading')} />;
  }

  if (!session) {
    return (
      <NotFoundState
        title={t('liveGrading.sessionNotFoundTitle')}
        description={t('liveGrading.sessionNotFoundDesc')}
      />
    );
  }

  const sessionSectionName = session.sectionId
    ? courseClasses.find((sec) => sec.id === session.sectionId)?.name
    : undefined;
  const sessionStatusTone = session.resultsReleasedAt
    ? 'success'
    : session.status === 'completed'
    ? 'neutral'
    : session.status === 'live'
    ? 'warning'
    : 'info';
  const sessionStatusLabel = session.resultsReleasedAt
    ? t('liveGrading.sessionStatus.released')
    : session.status === 'completed'
    ? t('liveGrading.sessionStatus.completed')
    : session.status === 'live' || windowInfo?.classWindowOpen
    ? t('liveGrading.sessionStatus.live')
    : t('liveGrading.sessionStatus.scheduled');

  const sessionEnded = session.status === 'completed';
  const releaseDisabled = isReleased || !sessionEnded || releasing || isDirty;
  const releaseDisabledReason = isReleased
    ? t('liveGrading.releaseAlreadyDone')
    : !sessionEnded
    ? t('liveGrading.releaseDisabledUntilEnded')
    : isDirty
    ? t('liveGrading.releaseSaveFirst')
    : undefined;

  const statusBadgeText = (status: LiveAttemptGradingStatus): string => {
    switch (status) {
      case 'needs_review':
        return t('liveGrading.status.needsReview');
      case 'graded':
        return t('liveGrading.status.graded');
      case 'published':
        return t('liveGrading.status.published');
      case 'not_submitted':
        return t('liveGrading.status.notSubmitted');
    }
  };

  const toggleStatusFilter = (status: LiveRailStatusFilter) => {
    setSelectedStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  };

  const railContent = ({ isDrawer, close }: { isDrawer: boolean; close: () => void }) => (
    <WorkspacePanel surface="muted">
      <div className="p-3 border-b border-[var(--border-subtle)] space-y-2 shrink-0">
        {/* Search by name or NIM */}
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('gradingQueue.searchPlaceholder')}
            aria-label={t('gradingQueue.searchPlaceholder')}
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

        {/* Multi-select Status Filter + Sort + Optional Class Filter */}
        <div className="flex items-center gap-1.5">
          {/* Multi-select Status Popover */}
          <div ref={statusMenuRef} className="relative flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setStatusMenuOpen((v) => !v)}
              aria-expanded={statusMenuOpen}
              className={`w-full h-7 px-2 rounded-lg border text-[10.5px] font-medium flex items-center justify-between gap-1 transition-colors ${
                selectedStatuses.size > 0
                  ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)]/60 text-[var(--brand-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span className="inline-flex items-center gap-1 min-w-0 truncate">
                <ListFilter className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {selectedStatuses.size === 0
                    ? t('gradingQueue.filter.all')
                    : t('liveGrading.statusSelectedCount', { count: selectedStatuses.size })}
                </span>
              </span>
              {selectedStatuses.size > 0 && (
                <span className="shrink-0 font-mono text-[10px] tabular-nums font-semibold">
                  {selectedStatuses.size}
                </span>
              )}
            </button>

            {statusMenuOpen && (
              <div className="absolute left-0 top-full mt-1 z-30 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedStatuses(new Set())}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                    selectedStatuses.size === 0
                      ? 'bg-[var(--brand-tint)]/60 text-[var(--brand-text)] font-semibold'
                      : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  <span>{t('gradingQueue.filter.all')}</span>
                  {selectedStatuses.size === 0 && <Check className="w-3.5 h-3.5" />}
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                {STATUS_FILTER_OPTIONS.map((opt) => {
                  const checked = selectedStatuses.has(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleStatusFilter(opt.value)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                        checked
                          ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)] font-semibold'
                          : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]/70'
                      }`}
                    >
                      <span>{t(opt.labelKey)}</span>
                      <span
                        className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${
                          checked
                            ? 'border-[var(--brand-action)] bg-[var(--brand-action)] text-white'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                        }`}
                      >
                        {checked && <Check className="w-2.5 h-2.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sort Select */}
          <div className="relative flex-1 min-w-0 h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--border-strong)] transition-colors">
            <span className="pointer-events-none absolute inset-0 flex items-center gap-1 px-1.5">
              <ArrowUpDown className="w-3 h-3 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
              <span className="min-w-0 truncate text-[10.5px] font-medium leading-none">
                {sortBy === 'roster'
                  ? t('liveGrading.sort.roster')
                  : sortBy === 'name-asc'
                  ? t('liveGrading.sort.nameAsc')
                  : t('liveGrading.sort.needsReviewFirst')}
              </span>
            </span>
            <Select
              aria-label={t('gradingQueue.sortAria')}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as LiveRailSort)}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-xs"
            >
              <option value="roster">{t('liveGrading.sort.roster')}</option>
              <option value="name-asc">{t('liveGrading.sort.nameAsc')}</option>
              <option value="needs-review-first">{t('liveGrading.sort.needsReviewFirst')}</option>
            </Select>
          </div>
        </div>

        {/* Optional Class Filter when session spans multiple classes */}
        {hasMultiClassFilter && (
          <div className="relative h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--border-strong)] transition-colors">
            <span className="pointer-events-none absolute inset-0 flex items-center gap-1.5 px-2">
              <Users className="w-3 h-3 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
              <span className="min-w-0 truncate text-[10.5px] font-medium">
                {activeClass === 'all' ? t('sections.all') : classLabelOf(activeClass)}
              </span>
            </span>
            <ClassFilterSelect
              value={activeClass}
              onChange={(next) => guardUnsaved(() => setClassFilter(next))}
              sections={courseClasses}
              counts={classCounts}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-xs"
            />
          </div>
        )}
      </div>

      {/* Student Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
        {filteredRows.length === 0 ? (
          <p className="p-6 text-center text-xs text-[var(--text-ink-3)]">
            {t('gradingQueue.noParticipants')}
          </p>
        ) : (
          filteredRows.map((row) => {
            const isSelected = selectedRow?.student.id === row.student.id;
            const needsReview = row.status === 'needs_review';
            const dotClass =
              row.status === 'needs_review'
                ? 'bg-[var(--semantic-warning)]'
                : row.status === 'published'
                ? 'bg-[var(--semantic-success)]'
                : row.status === 'graded'
                ? 'bg-[var(--brand-action)]'
                : 'bg-[var(--border-strong)]';

            return (
              <button
                key={row.student.id}
                type="button"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() =>
                  guardUnsaved(() => {
                    setSelectedStudentId(row.student.id);
                    if (isDrawer) close();
                  })
                }
                className={`w-full text-left px-2.5 py-2 rounded-xl transition-colors flex items-center gap-2 border ${
                  isSelected
                    ? 'bg-[var(--bg-surface)] border-[var(--border-strong)] shadow-2xs'
                    : needsReview
                    ? 'bg-[var(--semantic-warning-tint)]/35 border-[var(--semantic-warning)]/30 hover:bg-[var(--semantic-warning-tint)]/55'
                    : 'border-transparent hover:bg-[var(--bg-surface)]/70'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-xs truncate ${
                      isSelected || needsReview
                        ? 'font-semibold text-[var(--text-ink)]'
                        : row.status === 'not_submitted'
                        ? 'font-medium text-[var(--text-ink-3)]'
                        : 'font-medium text-[var(--text-ink)]'
                    }`}
                  >
                    {row.student.name}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 min-w-0 text-[10.5px] text-[var(--text-ink-3)]">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
                    <span className="truncate">
                      {statusBadgeText(row.status)}
                      {hasMultiClassFilter && activeClass === 'all' && row.sectionName
                        ? ` · ${row.sectionName}`
                        : ''}
                    </span>
                    {row.status !== 'not_submitted' && row.answerPresence.noRealAnswers && (
                      <span className="inline-flex items-center px-1.5 py-0.25 rounded-md text-[9.5px] font-medium shrink-0 bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
                        {t('liveGrading.noAnswersBadge')}
                      </span>
                    )}
                    {row.aiSummary.hasAnyAiDraft && (
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.25 rounded-md text-[9.5px] font-semibold shrink-0 ${
                          row.aiSummary.flags.length > 0
                            ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        }`}
                        title={t('liveGrading.ai.heading')}
                      >
                        {row.aiSummary.flags.length > 0 ? (
                          <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        )}
                        {row.aiSummary.pendingFindings > 0
                          ? `AI·${row.aiSummary.pendingFindings}`
                          : 'AI'}
                      </span>
                    )}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold tabular-nums">
                  {Number.isFinite(row.attempt?.score) ? (
                    <span className="text-[var(--text-ink)]">{row.attempt?.score}</span>
                  ) : (
                    <span className="text-[var(--text-ink-3)]/60">–</span>
                  )}
                </span>
              </button>
            );
          })
        )}
      </div>
    </WorkspacePanel>
  );

  const selectedAiPendingCount = selectedRow?.aiSummary.pendingFindings ?? 0;

  const inspectorContent = ({ close }: { isDrawer: boolean; close: () => void }) => (
    <WorkspacePanel surface="surface">
      <InspectorTabs<LiveInspectorTab>
        tabs={[
          {
            id: 'grade',
            label: t('liveGrading.tab.grade'),
            icon: <ListChecks className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
          },
          {
            id: 'ai_draft',
            label: t('liveGrading.tab.ai'),
            icon: <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
            badge:
              selectedAiPendingCount > 0 ? (
                <CountBadgePop
                  count={selectedAiPendingCount}
                  className="w-4 h-4 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-mono text-[9.5px] flex items-center justify-center tabular-nums"
                >
                  {selectedAiPendingCount}
                </CountBadgePop>
              ) : undefined,
          },
        ]}
        activeTab={inspectorTab}
        onChange={setInspectorTab}
        ariaLabel={t('liveGrading.inspectorTitle')}
        layoutId="live-grading-inspector-tabs"
        trailing={
          <button
            type="button"
            onClick={close}
            aria-label={t('workspace.closePanel')}
            className="lg:hidden p-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        }
      />

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {isAdminReadOnly && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2.5 text-xs text-[var(--text-ink-2)] flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
            <span>{t('liveGrading.adminReadOnlyNotice')}</span>
          </div>
        )}

        {isReleased && !isAdminReadOnly && (
          <div className="rounded-xl border border-[var(--semantic-success)]/35 bg-[var(--semantic-success-tint)]/45 px-3 py-2.5 text-xs text-[var(--text-ink)] flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--semantic-success)]" aria-hidden="true" />
            <span>{t('liveGrading.releasedLockedNotice')}</span>
          </div>
        )}

        {!selectedRow || !selectedAttempt ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 p-4 text-xs text-[var(--text-ink-3)] text-center">
            {t('liveGrading.noAttemptToGrade')}
          </div>
        ) : inspectorTab === 'ai_draft' ? (
          <LiveAiReviewPanel
            elements={session.elements}
            activities={session.activities}
            attempt={selectedAttempt}
            readOnly={isLocked}
            aiBusyElementId={aiBusyElementId}
            reviewBusy={reviewBusy}
            activeMarkId={activeMarkId}
            onSelectMark={setActiveMarkId}
            onGenerateAll={handleGenerateAllAi}
            onGenerateElement={handleGenerateElementAi}
            onReviewFinding={({ elementId, ...rest }) => handleReviewAiFinding(elementId, rest)}
            onApproveAllAcrossElements={handleApproveAllAcrossElements}
            onInsertSummaryFeedback={handleInsertAiFeedback}
          />
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                {t('liveGrading.inspectorTitle')}
              </span>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {selectedRow.answerPresence.noRealAnswers && (
                  <StatusPill tone="neutral">{t('liveGrading.noAnswersBadge')}</StatusPill>
                )}
                <StatusPill
                  tone={
                    selectedRow.status === 'published'
                      ? 'success'
                      : selectedRow.status === 'needs_review'
                      ? 'warning'
                      : selectedRow.status === 'graded'
                      ? 'info'
                      : 'neutral'
                  }
                >
                  {statusBadgeText(selectedRow.status)}
                </StatusPill>
              </div>
            </div>

            {/* Score input (/ 100) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="live-grading-score-input"
                  className="text-xs font-semibold text-[var(--text-ink)]"
                >
                  {t('liveGrading.scoreLabel')}
                </label>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)] tabular-nums">
                  / 100
                </span>
              </div>
              <div className="relative">
                <input
                  id="live-grading-score-input"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  disabled={isLocked || saving}
                  value={scoreText}
                  onChange={(e) => {
                    setUserEditedScore(true);
                    setScoreText(e.target.value);
                  }}
                  placeholder="0–100"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-base font-mono font-bold tabular-nums text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35 disabled:opacity-60 disabled:bg-[var(--bg-surface-2)]"
                />
              </div>
              {scoreError && (
                <p className="text-[11px] text-[var(--semantic-danger)]">{scoreError}</p>
              )}

              {/* Neutral manual-entry note when answers cannot be mapped */}
              {!hasStoredScore && cardsResult?.unmappedAnswers && (
                <p className="text-[11px] text-[var(--text-ink-2)] bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 leading-snug">
                  {t('liveGrading.unmappedNoAutoScoreNote')}
                </p>
              )}

              {/* Neutral manual-entry note when student submitted without real answers (e.g., read_confirm only) */}
              {!hasStoredScore && cardsResult?.noRealAnswers && (
                <p className="text-[11px] text-[var(--text-ink-2)] bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 leading-snug">
                  {t('liveGrading.noRealAnswersInspectorNote')}
                </p>
              )}

              {/* Suggestion caption (when no stored score and auto score is derivable) */}
              {!hasStoredScore &&
                !cardsResult?.unmappedAnswers &&
                !cardsResult?.noRealAnswers &&
                scaledAutoScore !== null &&
                cardsResult && (
                  <p className="text-[11px] text-[var(--brand-text)] bg-[var(--brand-tint)]/55 rounded-lg px-2.5 py-1.5 leading-snug">
                    {t('liveGrading.autoSuggestionNote', {
                      scaled: scaledAutoScore,
                      earned: cardsResult.autoSummary.earned,
                      possible: cardsResult.autoSummary.possible,
                    })}
                  </p>
                )}

              {/* AI combined suggested score hint (never auto-overwrites lecturer's score) */}
              {!cardsResult?.unmappedAnswers &&
                !cardsResult?.noRealAnswers &&
                combinedScoreHint?.combinedScore100 !== null &&
                combinedScoreHint?.combinedScore100 !== undefined && (
                  <div className="text-[11px] text-[var(--brand-text)] bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/20 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="leading-snug">
                        {t('liveGrading.ai.scoreSuggestionHint', {
                          score: combinedScoreHint.combinedScore100,
                        })}
                      </span>
                    </span>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserEditedScore(true);
                          setScoreText(String(combinedScoreHint.combinedScore100));
                        }}
                        className="shrink-0 font-semibold text-[var(--brand-text)] hover:underline"
                      >
                        {t('liveGrading.useAutoValue', {
                          value: combinedScoreHint.combinedScore100,
                        })}
                      </button>
                    )}
                  </div>
                )}

              {/* Mismatch caption (when stored score differs from scaled auto total) */}
              {hasStoredScore &&
                !cardsResult?.unmappedAnswers &&
                !cardsResult?.noRealAnswers &&
                scaledAutoScore !== null &&
                selectedAttempt.score !== scaledAutoScore && (
                  <div className="text-[11px] text-[var(--text-ink-2)] bg-[var(--bg-surface-2)] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span>
                      {t('liveGrading.storedVsAutoNote', {
                        stored: selectedAttempt.score ?? 0,
                        auto: scaledAutoScore,
                      })}
                    </span>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserEditedScore(true);
                          setScoreText(String(scaledAutoScore));
                        }}
                        className="shrink-0 font-semibold text-[var(--brand-text)] hover:underline"
                      >
                        {t('liveGrading.useAutoValue', { value: scaledAutoScore })}
                      </button>
                    )}
                  </div>
                )}

              {cardsResult?.noRealAnswers ? (
                <p className="text-[11px] text-[var(--text-ink-3)] tabular-nums">
                  {t('liveGrading.autoRawPointsUnavailable')}
                </p>
              ) : (
                cardsResult &&
                !cardsResult.unmappedAnswers &&
                cardsResult.autoSummary.possible > 0 && (
                  <p className="text-[11px] text-[var(--text-ink-3)] tabular-nums">
                    {t('liveGrading.autoRawPointsHint', {
                      earned: cardsResult.autoSummary.earned,
                      possible: cardsResult.autoSummary.possible,
                    })}
                  </p>
                )
              )}
            </div>

            {/* Feedback textarea */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="live-grading-feedback-input"
                  className="text-xs font-semibold text-[var(--text-ink)]"
                >
                  {t('liveGrading.feedbackLabel')}
                </label>
                {!isLocked && aiSummaryFeedback && (
                  <button
                    type="button"
                    onClick={() => handleInsertAiFeedback(aiSummaryFeedback)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                  >
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    {t('liveGrading.ai.insertFeedbackBtn')}
                  </button>
                )}
              </div>
              <textarea
                ref={feedbackInputRef}
                id="live-grading-feedback-input"
                rows={5}
                disabled={isLocked || saving}
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value)}
                placeholder={t('liveGrading.feedbackPlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs leading-relaxed text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35 disabled:opacity-60 disabled:bg-[var(--bg-surface-2)] resize-y"
              />
              {selectedAttempt && (
                <AiCommentHint
                  aiText={aiPartOfFeedback(feedbackText, selectedAttempt, Object.values(selectedAttempt.aiDraft ?? {}))}
                />
              )}
            </div>

            {/* Save actions */}
            {!isAdminReadOnly && (
              <div className="pt-1 space-y-2">
                <button
                  type="button"
                  disabled={isLocked || saving || parsedScore === null}
                  onClick={() => void handleSave(true)}
                  className="w-full py-2.5 px-3 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {saving ? t('common.saving') : t('liveGrading.saveAndNext')}
                </button>
                <button
                  type="button"
                  disabled={isLocked || saving || parsedScore === null}
                  onClick={() => void handleSave(false)}
                  className="w-full py-2 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('liveGrading.saveDraft')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </WorkspacePanel>
  );

  const bannersContent =
    stats || activeBatch ? (
      <div className="shrink-0">
        {stats && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/55 px-3.5 py-2">
            <div className="grid grid-cols-5 gap-2">
              {[
                { label: t('liveGrading.stat.students'), value: stats.totalStudents, tone: 'default' },
                { label: t('liveGrading.stat.submitted'), value: stats.submittedCount, tone: 'default' },
                {
                  label: t('liveGrading.stat.needsReview'),
                  value: stats.needsReviewCount,
                  tone: stats.needsReviewCount > 0 ? 'warning' : 'default',
                },
                { label: t('liveGrading.stat.graded'), value: stats.gradedCount, tone: 'success' },
                { label: t('liveGrading.stat.autoScored'), value: stats.autoScoredCount, tone: 'default' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className={`rounded-xl border px-3 py-1.5 flex items-baseline justify-between gap-2 ${
                    stat.tone === 'warning'
                      ? 'border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)]/35'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                  }`}
                >
                  <span className="text-[11px] font-medium text-[var(--text-ink-2)] truncate">
                    {stat.label}
                  </span>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      stat.tone === 'warning'
                        ? 'text-[var(--semantic-warning)]'
                        : stat.tone === 'success'
                        ? 'text-[var(--semantic-success)]'
                        : 'text-[var(--text-ink)]'
                    }`}
                  >
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        {activeBatch && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2">
            <BatchPreGradeStatusBar
              batch={activeBatch}
              busy={batchActionBusy}
              onRefresh={() => void handleRefreshBatch()}
              onCancel={(id) => void handleCancelBatch(id)}
              onRetry={(id, itemIds) => void handleRetryBatch(id, itemIds)}
            />
          </div>
        )}
      </div>
    ) : undefined;

  const footerBar = (
    <footer className="hidden lg:flex h-7 px-3.5 bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)] items-center justify-between gap-4 text-[11px] text-[var(--text-ink-3)] shrink-0 tabular-nums">
      <div className="flex items-center gap-2 min-w-0 truncate">
        {course?.code && (
          <span className="font-mono font-semibold text-[var(--text-ink-2)]">{course.code}</span>
        )}
        <span className="truncate">{session.title}</span>
        <span>·</span>
        <span>{formatJakartaDateShort(session.scheduledDate, localeKey)}</span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span>
          <kbd className="px-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
            J
          </kbd>
          /
          <kbd className="px-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
            K
          </kbd>{' '}
          {t('gradingQueue.shortcutMove')} ·{' '}
          <kbd className="px-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
            N
          </kbd>{' '}
          {t('liveGrading.shortcutNextReview')}
        </span>
      </div>
    </footer>
  );

  const releaseTargetCount = stats?.submittedCount ?? Object.keys(session.attempts).length;

  return (
    <GradingWorkspaceFrame
      workspaceId="live-grading"
      desktopGate={{
        name: t('liveGrading.pageTitle'),
        backFallback: resolvedReturnRoute,
      }}
      toolbarLeft={
        <>
          <ToolbarSecondaryButton
            onClick={handleBack}
            icon={<ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            label={backLabel}
            collapseLabelBelow="md"
          >
            {backLabel}
          </ToolbarSecondaryButton>

          {/* Session Picker */}
          {courseSessions.length > 1 ? (
            <div className="min-w-[140px] max-w-[240px] shrink">
              <ToolbarSelect
                ariaLabel={t('liveGrading.selectSessionAria')}
                value={session.id}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (!nextId || nextId === session.id) return;
                  guardUnsaved(() =>
                    navigate({
                      view: 'live_grading',
                      courseId,
                      sessionId: nextId,
                      ...(returnTo ? { returnTo } : {}),
                    })
                  );
                }}
                className="w-full"
              >
                {courseSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {course?.code ? `${course.code} · ` : ''}
                    {s.title}
                  </option>
                ))}
              </ToolbarSelect>
            </div>
          ) : (
            <div className="min-w-0 flex items-center gap-1.5">
              {course?.code && (
                <span className="hidden xl:inline-flex font-mono text-[11px] font-semibold text-[var(--text-ink-3)] shrink-0">
                  {course.code}
                </span>
              )}
              <h1 className="text-xs font-bold text-[var(--text-ink)] truncate max-w-[220px]">
                {session.title}
              </h1>
            </div>
          )}

          <span className="hidden xl:inline text-[11px] text-[var(--text-ink-3)] shrink-0">
            {formatJakartaDateShort(session.scheduledDate, localeKey)}
          </span>

          {sessionSectionName && (
            <span className="hidden lg:inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink-2)] shrink-0">
              {t('sections.label', { name: sessionSectionName })}
            </span>
          )}

          <StatusPill tone={sessionStatusTone} dot className="shrink-0">
            {sessionStatusLabel}
          </StatusPill>
        </>
      }
      toolbarRight={
        <>
          {(isDirty || saving) && (
            <StatusPill tone={saving ? 'info' : 'warning'} dot pulse={saving}>
              {saving ? t('common.saving') : t('gradingQueue.unsaved')}
            </StatusPill>
          )}

          {!isLocked && hasWrittenElements && highConfidenceSummary.qualifyingCount > 0 && (
            <ToolbarSecondaryButton
              onClick={() => setAcceptHighConfModalOpen(true)}
              icon={<CheckCheck className="w-3.5 h-3.5 shrink-0 text-[var(--semantic-success)]" aria-hidden="true" />}
              label={t('batchPreGrade.acceptHighConfBtn', {
                count: highConfidenceSummary.qualifyingCount,
              })}
              collapseLabelBelow="xl"
            >
              {t('batchPreGrade.acceptHighConfBtn', {
                count: highConfidenceSummary.qualifyingCount,
              })}
            </ToolbarSecondaryButton>
          )}

          {!isLocked && showBulkAiToolbarBtn && (
            <ToolbarSecondaryButton
              onClick={() => setBatchModalOpen(true)}
              icon={<Sparkles className="w-3.5 h-3.5 shrink-0 text-[var(--brand-text)]" aria-hidden="true" />}
              label={t('liveGrading.bulkAi.toolbarBtn')}
              collapseLabelBelow="lg"
            >
              {t('liveGrading.bulkAi.toolbarBtn')}
            </ToolbarSecondaryButton>
          )}

          {!isAdminReadOnly && !isReleased && (
            <ToolbarPrimaryButton
              disabled={releaseDisabled}
              title={releaseDisabledReason}
              onClick={() => setReleaseModalOpen(true)}
              icon={<Send className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              label={t('liveGrading.releaseSessionBtn', { count: releaseTargetCount })}
              collapseLabelBelow="md"
            >
              {t('liveGrading.releaseSessionBtn', { count: releaseTargetCount })}
            </ToolbarPrimaryButton>
          )}
        </>
      }
      banners={bannersContent}
      rail={railContent}
      railOpen={leftPanel.isOpen}
      onRailToggle={leftPanel.toggle}
      onRailClose={leftPanel.close}
      railTitle={t('gradingQueue.participantsTitle')}
      inspector={inspectorContent}
      inspectorOpen={rightPanel.isOpen}
      onInspectorToggle={rightPanel.toggle}
      onInspectorClose={rightPanel.close}
      inspectorTitle={t('liveGrading.inspectorTitle')}
      footer={footerBar}
      center={
        <main className="flex flex-1 min-w-0 bg-[var(--bg-canvas)] flex-col overflow-hidden">
          {/* Review Bar */}
          {selectedRow && (
            <div className="px-4 sm:px-6 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-xs flex items-center justify-center shrink-0">
                  {getInitials(selectedRow.student.name)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-[var(--text-ink)] truncate">
                      {selectedRow.student.name}
                    </h2>
                    {selectedRow.student.nim && (
                      <span className="text-[11px] font-mono text-[var(--text-ink-3)] shrink-0">
                        {selectedRow.student.nim}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-[var(--text-ink-2)]">
                    <span className="font-mono font-semibold text-[var(--text-ink)]">
                      {Number.isFinite(selectedAttempt?.score)
                        ? `${selectedAttempt?.score} / 100`
                        : '— / 100'}
                    </span>
                    {cardsResult?.noRealAnswers ? (
                      <span className="text-[var(--text-ink-2)]">
                        {cardsResult.onlyReadConfirmations
                          ? t('liveGrading.onlyReadConfirmationsBadge')
                          : t('liveGrading.noAnswersBadge')}
                      </span>
                    ) : (
                      cardsResult &&
                      !cardsResult.unmappedAnswers && (
                        <>
                          <span className="text-[var(--semantic-success)]">
                            ✓ {cardsResult.verdictCounts.correct}
                          </span>
                          <span className="text-[var(--semantic-danger)]">
                            ✕ {cardsResult.verdictCounts.wrong}
                          </span>
                          {!hasStoredScore && cardsResult.verdictCounts.needsReview > 0 && (
                            <span className="text-[var(--semantic-warning)]">
                              ● {cardsResult.verdictCounts.needsReview}{' '}
                              {t('liveGrading.reviewBarNeedsReview')}
                            </span>
                          )}
                        </>
                      )
                    )}
                  </div>
                </div>
              </div>

              {/* Prev / Next Stepper */}
              {filteredRows.length > 0 && (
                <div className="inline-flex items-center h-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shrink-0">
                  <button
                    type="button"
                    disabled={currentIndex <= 0}
                    onClick={() => goToRelative(-1)}
                    title={t('gradingQueue.prevParticipant')}
                    aria-label={t('gradingQueue.prevParticipantAria')}
                    className="px-2 h-full text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30 transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2.5 text-xs font-mono font-semibold text-[var(--text-ink-2)] tabular-nums border-x border-[var(--border-subtle)] h-full flex items-center">
                    {currentIndex >= 0 ? currentIndex + 1 : 0}/{filteredRows.length}
                  </span>
                  <button
                    type="button"
                    disabled={currentIndex >= filteredRows.length - 1}
                    onClick={() => goToRelative(1)}
                    title={t('gradingQueue.nextParticipant')}
                    aria-label={t('gradingQueue.nextParticipantAria')}
                    className="px-2 h-full text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30 transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Center scrollable answers area */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="w-full max-w-[780px] mx-auto px-4 sm:px-6 py-5 space-y-4">
              {!selectedRow ? (
                <EmptyState
                  title={t('gradingQueue.selectParticipantTitle')}
                  description={t('gradingQueue.selectParticipantDescription')}
                  icon={CheckCircle2}
                />
              ) : !selectedAttempt || selectedRow.status === 'not_submitted' ? (
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
                  <div className="w-11 h-11 rounded-2xl bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] mx-auto flex items-center justify-center">
                    <UserX className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[var(--text-ink)]">
                      {selectedRow.student.name} · {t('liveGrading.status.notSubmitted')}
                    </h3>
                    <p className="text-xs text-[var(--text-ink-3)]">
                      {t('liveGrading.notSubmittedDescription')}
                    </p>
                  </div>
                </div>
              ) : cardsResult ? (
                <>
                  <LivePollDistributionCard session={session} />
                  <LiveGradingAnswers
                    resetKey={`${session.id}:${selectedRow.student.id}`}
                    courseId={courseId}
                    cardsResult={cardsResult}
                    readOnly={isLocked}
                    hasStoredScore={hasStoredScore}
                    onToggleOverride={handleToggleOverride}
                    annotations={selectedAttempt.annotations}
                    aiDraft={selectedAttempt.aiDraft}
                    aiEligibilityByElementId={aiEligibilityByElementId}
                    activeMarkId={activeMarkId}
                    onSelectMark={setActiveMarkId}
                    onAddAnnotation={handleAddAnnotation}
                    onUpdateAnnotation={handleUpdateAnnotation}
                    onDeleteAnnotation={handleDeleteAnnotation}
                    onReviewAiFinding={handleReviewAiFinding}
                    onGenerateElementAi={handleGenerateElementAi}
                    aiBusyElementId={aiBusyElementId}
                    reviewBusy={reviewBusy}
                    onFocusFeedback={handleFocusFeedback}
                  />
                </>
              ) : null}
            </div>
          </div>
        </main>
      }
      modals={
        <>
          <ConfirmDialog
            open={releaseModalOpen}
            title={t('liveGrading.releaseDialogTitle')}
            itemName={
              sessionSectionName
                ? `${session.title} · ${t('sections.label', { name: sessionSectionName })}`
                : session.title
            }
            description={t('liveGrading.releaseDialogDesc', {
              count: releaseTargetCount,
            })}
            confirmLabel={t('liveGrading.releaseConfirmBtn')}
            destructive={false}
            busy={releasing}
            onCancel={() => setReleaseModalOpen(false)}
            onConfirm={() => void handleRelease()}
          />

          <BatchPreGradeModal
            open={batchModalOpen}
            courseId={courseId}
            assignmentId={session.id}
            assignmentTitle={session.title}
            mode="live"
            sectionId={activeBatchSectionId}
            scopeLabel={
              hasMultiClassFilter && activeClass !== 'all'
                ? classLabelOf(activeClass)
                : sessionSectionName
                ? t('sections.label', { name: sessionSectionName })
                : null
            }
            previewFn={() => api.liveClass.previewBatchAi(session.id, activeBatchSectionId)}
            startFn={(reqId) =>
              api.liveClass.startBatchAi(session.id, reqId, activeBatchSectionId)
            }
            onClose={() => setBatchModalOpen(false)}
            onStarted={(batch) => {
              setActiveBatch(batch);
            }}
          />

          <AcceptHighConfidenceModal
            open={acceptHighConfModalOpen}
            qualifyingCount={highConfidenceSummary.qualifyingCount}
            excludedCount={highConfidenceSummary.excludedCount}
            scopeLabel={
              hasMultiClassFilter && activeClass !== 'all'
                ? classLabelOf(activeClass)
                : sessionSectionName
                ? t('sections.label', { name: sessionSectionName })
                : null
            }
            busy={acceptHighConfBusy}
            onConfirm={() => void handleAcceptHighConfidence()}
            onClose={() => setAcceptHighConfModalOpen(false)}
          />

          <UnsavedChangesModal
            open={Boolean(pendingNavAction)}
            saving={saving}
            onCancel={() => {
              setPendingNavAction(null);
              resolveLeaveGuard(false);
            }}
            onDiscard={() => {
              const fn = pendingNavAction;
              setPendingNavAction(null);
              if (selectedAttempt) {
                setScoreText(initialScoreForDirty);
                setFeedbackText(selectedAttempt.feedback ?? '');
                setOverridesDraft({ ...(selectedAttempt.answerOverrides ?? {}) });
              }
              // The lecturer already chose; do not let the page guard ask again.
              dirtyRef.current = false;
              fn?.();
            }}
            onSaveAndSwitch={async () => {
              const ok = await handleSave(false);
              if (ok) {
                const fn = pendingNavAction;
                setPendingNavAction(null);
                dirtyRef.current = false;
                fn?.();
              }
            }}
          />
        </>
      }
    />
  );
};
