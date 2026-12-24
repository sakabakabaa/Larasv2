import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Layers,
  PanelLeft,
  PanelRight,
  Sparkles,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import {
  ApiError,
  api,
  generateRequestId,
  unwrapResult,
  type LecturerMonthlyUsageSummary,
  type RedactedAiStatus,
} from '../data/api';
import { ForbiddenState } from './states';
import { useI18n } from '../i18n';
import { AnimatedDrawer, CollapsiblePane } from './motion';
import { formatCourseTerm } from '../shared/courseOverview';
import type {
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerActivePageContext,
  AttachedScoreTable,
  LecturerAssistantAttachmentInput,
  LecturerAssistantToolAction,
  LecturerChatHistoryItem,
} from '../shared/lecturerAssistant';
import {
  createEmptyStudioThread,
  deriveThreadTitleFromPrompt,
  displayThreadTitle,
  loadStudioThreads,
  saveStudioThreads,
} from './ai-studio/studioThreadStore';
import type { ProposalTurnItem, StudioChatTurn, StudioThread } from './ai-studio/studioTypes';
import { StudioThreadSidebar } from './ai-studio/StudioThreadSidebar';
import { StudioChatCanvas } from './ai-studio/StudioChatCanvas';
import {
  StudioInspectorPanel,
  type InspectorTab,
} from './ai-studio/StudioInspectorPanel';
import { StudioArtifactPane } from './ai-studio/StudioArtifactPane';
import { extractThreadArtifacts } from './ai-studio/studioArtifacts';
import type { VisualPreviewDrawerRequest } from './ai/LecturerActionCard';

interface AIStudioViewProps {
  initialCourseId?: string;
}

export const AIStudioView: React.FC<AIStudioViewProps> = ({ initialCourseId }) => {
  const {
    role,
    authUser,
    route,
    courses,
    assignments,
    lessons,
    academicTerms,
    files,
    submissions,
    liveSessions,
    recommendations,
    agentTasks,
    updateRecommendationStatus,
    updateAgentTaskStatus,
    launchAgentTask,
    pushToast,
    navigate,
    refreshWorkspace,
  } = useLMS();
  const { locale, t } = useI18n();
  const isEn = locale === 'en';

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    () => initialCourseId || courses[0]?.id || ''
  );
  const [threads, setThreads] = useState<StudioThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [toolAction, setToolAction] = useState<LecturerAssistantToolAction>('chat');
  const [input, setInput] = useState('');
  const [attachedPdf, setAttachedPdf] = useState<LecturerAssistantAttachmentInput | null>(null);
  /** Sheets of an attached Excel or CSV file; the first one is used unless another is chosen. */
  const [attachedSheets, setAttachedSheets] = useState<{ tables: AttachedScoreTable[]; index: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<RedactedAiStatus | null>(null);
  const [monthlyUsage, setMonthlyUsage] = useState<LecturerMonthlyUsageSummary | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageError, setUsageError] = useState(false);

  // Desktop pane visibility (right inspector starts collapsed for a calmer canvas) + Mobile drawers
  const [leftOpenDesktop, setLeftOpenDesktop] = useState(true);
  const [rightOpenDesktop, setRightOpenDesktop] = useState(false);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('context');
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [previewWide, setPreviewWide] = useState(false);
  const [composerFocusNonce, setComposerFocusNonce] = useState(0);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Abort any in-flight generation on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Keep selectedCourseId valid
  useEffect(() => {
    if (initialCourseId && courses.some((c) => c.id === initialCourseId)) {
      setSelectedCourseId(initialCourseId);
      return;
    }
    if (!selectedCourseId && courses.length > 0) {
      setSelectedCourseId(courses[0].id);
    } else if (
      selectedCourseId &&
      courses.length > 0 &&
      !courses.some((c) => c.id === selectedCourseId)
    ) {
      setSelectedCourseId(courses[0].id);
    }
  }, [initialCourseId, courses, selectedCourseId]);

  const refreshLecturerUsage = useCallback(
    async (silent = false) => {
      if (role !== 'dosen') return;
      if (!silent) setUsageLoading(true);
      try {
        const res = await api.ai.getLecturerUsage();
        if (res.ok) {
          setMonthlyUsage(res.data);
          setUsageError(false);
        } else {
          setUsageError(true);
        }
      } catch {
        setUsageError(true);
      } finally {
        if (!silent) setUsageLoading(false);
      }
    },
    [role]
  );

  // Fetch AI provider status & lecturer monthly usage
  useEffect(() => {
    if (role !== 'dosen') return;
    let active = true;
    void api.ai.status().then((res) => {
      if (active && res.ok) setAiStatus(res.data);
    });
    void refreshLecturerUsage(false);
    return () => {
      active = false;
    };
  }, [role, refreshLecturerUsage]);

  const threadScopeId = selectedCourseId || '__global__';

  // Load multi-thread history when course or user changes
  useEffect(() => {
    const loaded = loadStudioThreads(authUser?.id, threadScopeId);
    if (loaded.length > 0) {
      setThreads(loaded);
      setActiveThreadId(loaded[0].id);
    } else {
      const fresh = createEmptyStudioThread(threadScopeId);
      setThreads([fresh]);
      setActiveThreadId(fresh.id);
    }
  }, [authUser?.id, threadScopeId]);

  // Persist threads on change
  useEffect(() => {
    if (threads.length === 0) return;
    saveStudioThreads(authUser?.id, threadScopeId, threads);
  }, [authUser?.id, threadScopeId, threads]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId]
  );

  const termLabel = useMemo(
    () => (selectedCourse ? formatCourseTerm(selectedCourse, academicTerms) : ''),
    [selectedCourse, academicTerms]
  );

  const activeThread = useMemo(
    () => threads.find((th) => th.id === activeThreadId) ?? threads[0] ?? null,
    [threads, activeThreadId]
  );

  const courseFiles = useMemo(
    () => files.filter((f) => f.courseId === selectedCourseId && !f.trashed),
    [files, selectedCourseId]
  );

  const pinnedFiles = useMemo(() => {
    const ids = new Set(activeThread?.pinnedFileIds ?? []);
    return courseFiles.filter((f) => ids.has(f.id));
  }, [courseFiles, activeThread?.pinnedFileIds]);

  const pinnedRpsWeeks = activeThread?.pinnedRpsWeeks ?? [];

  const ungradedCount = useMemo(
    () =>
      submissions.filter((s) => s.courseId === selectedCourseId && s.status === 'submitted').length,
    [submissions, selectedCourseId]
  );

  const courseLiveSessions = useMemo(
    () => liveSessions.filter((ls) => ls.courseId === selectedCourseId && ls.status !== 'cancelled'),
    [liveSessions, selectedCourseId]
  );

  const upcomingLiveTitle = useMemo(() => {
    const upcoming = courseLiveSessions.find(
      (ls) => ls.status === 'scheduled' || ls.status === 'live'
    );
    return upcoming?.title ?? null;
  }, [courseLiveSessions]);

  const courseRecommendations = useMemo(
    () => recommendations.filter((r) => !selectedCourseId || r.courseId === selectedCourseId),
    [recommendations, selectedCourseId]
  );

  const courseAgentTasks = useMemo(
    () => agentTasks.filter((task) => !selectedCourseId || task.courseId === selectedCourseId),
    [agentTasks, selectedCourseId]
  );

  const sessionProposals = useMemo(() => {
    const list: Array<{ turnId: string; item: ProposalTurnItem }> = [];
    for (const turn of activeThread?.turns ?? []) {
      for (const item of turn.proposals ?? []) {
        list.push({ turnId: turn.id, item });
      }
    }
    return list;
  }, [activeThread?.turns]);

  const threadArtifacts = useMemo(
    () => extractThreadArtifacts(activeThread?.turns ?? []),
    [activeThread?.turns]
  );

  const activeArtifact = useMemo(
    () =>
      activeArtifactId
        ? threadArtifacts.find((a) => a.id === activeArtifactId) ?? null
        : null,
    [threadArtifacts, activeArtifactId]
  );

  const pendingQueueCount = useMemo(() => {
    const pendingProps = sessionProposals.filter((p) => p.item.status === 'pending').length;
    const pendingRecs = courseRecommendations.filter((r) => r.status === 'pending').length;
    const pendingTasks = courseAgentTasks.filter(
      (tk) => tk.status === 'awaiting_approval' || tk.status === 'running'
    ).length;
    return pendingProps + pendingRecs + pendingTasks;
  }, [sessionProposals, courseRecommendations, courseAgentTasks]);

  const activePageContext = useMemo<LecturerActivePageContext>(() => {
    const ctx: LecturerActivePageContext = { view: route.view };
    if ('courseId' in route && route.courseId) ctx.courseId = route.courseId;
    if ('assignmentId' in route && route.assignmentId) ctx.assignmentId = route.assignmentId;
    if ('sessionId' in route && route.sessionId) ctx.sessionId = route.sessionId;
    if ('lessonId' in route && route.lessonId) ctx.lessonId = route.lessonId;
    return ctx;
  }, [route]);

  const updateActiveThread = useCallback(
    (updater: (thread: StudioThread) => StudioThread) => {
      setThreads((prev) => {
        const targetId = activeThreadId || prev[0]?.id;
        return prev
          .map((th) => (th.id === targetId ? updater(th) : th))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      });
    },
    [activeThreadId]
  );

  const handleStop = useCallback(() => {
    if (!abortControllerRef.current) return;
    abortControllerRef.current.abort();
    abortControllerRef.current = null;
    setLoading(false);
    pushToast(isEn ? 'Stopped generating.' : 'Generasi dihentikan.', 'info');
  }, [pushToast, isEn]);

  const handleNewThread = useCallback(() => {
    if (!selectedCourseId) return;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoading(false);
    if (activeThread && activeThread.turns.length === 0) {
      setMobileLeftOpen(false);
      return;
    }
    const fresh = createEmptyStudioThread(selectedCourseId);
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setToolAction('chat');
    setInput('');
    setActiveArtifactId(null);
    setMobileLeftOpen(false);
  }, [selectedCourseId, activeThread]);

  // Keyboard shortcuts: Cmd/Ctrl + . toggles inspector/artifact pane, Cmd/Ctrl + Shift + O starts new chat
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === '.') {
        e.preventDefault();
        if (activeArtifactId) {
          setActiveArtifactId(null);
        } else {
          setRightOpenDesktop((v) => !v);
        }
      } else if (e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleNewThread();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewThread, activeArtifactId]);

  const handleRenameThread = useCallback((threadId: string, title: string) => {
    setThreads((prev) => prev.map((th) => (th.id === threadId ? { ...th, title } : th)));
  }, []);

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      setThreads((prev) => {
        const remaining = prev.filter((th) => th.id !== threadId);
        if (remaining.length === 0) {
          const fresh = createEmptyStudioThread(selectedCourseId);
          setActiveThreadId(fresh.id);
          return [fresh];
        }
        if (activeThreadId === threadId) {
          setActiveThreadId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeThreadId, selectedCourseId]
  );

  const handleTogglePinFile = useCallback(
    (fileId: string) => {
      updateActiveThread((th) => {
        const exists = th.pinnedFileIds.includes(fileId);
        const next = exists
          ? th.pinnedFileIds.filter((id) => id !== fileId)
          : [...th.pinnedFileIds, fileId].slice(0, 8);
        return { ...th, pinnedFileIds: next };
      });
    },
    [updateActiveThread]
  );

  const handleTogglePinWeek = useCallback(
    (week: number) => {
      updateActiveThread((th) => {
        const exists = th.pinnedRpsWeeks.includes(week);
        const next = exists
          ? th.pinnedRpsWeeks.filter((w) => w !== week)
          : [...th.pinnedRpsWeeks, week].sort((a, b) => a - b).slice(0, 8);
        return { ...th, pinnedRpsWeeks: next };
      });
    },
    [updateActiveThread]
  );

  const handleSend = useCallback(
    async (
      overrideText?: string,
      overrideMode?: LecturerAssistantToolAction,
      baseTurnsOverride?: StudioChatTurn[]
    ) => {
      const currentAttachment = overrideText ? null : attachedPdf;
      const currentTable = overrideText ? null : attachedSheets?.tables[attachedSheets.index] ?? null;
      const attachmentName = currentAttachment?.fileName ?? currentTable?.fileName;
      const rawPrompt = (overrideText ?? input).trim();
      const prompt =
        rawPrompt ||
        (!attachmentName
          ? ''
          : selectedCourseId
            ? t('aiStudio.attach.defaultPrompt')
            : isEn
              ? 'Create a new course and map the full RPS from this PDF.'
              : 'Buat mata kuliah baru dan petakan seluruh RPS dari dokumen PDF ini.');
      const mode = overrideMode ?? toolAction;
      if (!prompt || loading || (!selectedCourseId && !currentAttachment) || !activeThread) return;

      const baseTurns = baseTurnsOverride ?? activeThread.turns;
      const now = new Date().toISOString();
      const userTurn: StudioChatTurn = {
        id: `u-${Date.now()}`,
        role: 'dosen',
        toolAction: mode,
        text: prompt,
        ...(attachmentName ? { attachmentName } : {}),
        ...(currentTable ? { attachedTable: currentTable } : {}),
        createdAt: now,
      };

      const historyPayload: LecturerChatHistoryItem[] = baseTurns
        .filter((turn) => !turn.isError)
        .slice(-14)
        .map((turn) => ({
          role: turn.role === 'dosen' ? 'user' : 'assistant',
          text: turn.text,
        }));

      const targetThreadId = activeThread.id;
      const shouldAutoTitle = baseTurns.length === 0;
      const nextTitle = shouldAutoTitle
        ? deriveThreadTitleFromPrompt(
            attachmentName ?? prompt
          )
        : activeThread.title;

      setThreads((prev) =>
        prev
          .map((th) =>
            th.id === targetThreadId
              ? {
                  ...th,
                  title: nextTitle,
                  updatedAt: now,
                  turns: [...baseTurns, userTurn],
                }
              : th
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      );

      if (!overrideText) setInput('');
      if (currentAttachment) setAttachedPdf(null);
      if (currentTable) setAttachedSheets(null);
      // A new file replaces the earlier one; otherwise the last table in this chat still counts.
      const tableForRequest =
        currentTable ?? (currentAttachment ? null : [...baseTurns].reverse().find((turn) => turn.attachedTable)?.attachedTable ?? null);
      if (overrideMode) setToolAction(overrideMode);
      setLoading(true);
      setMobileLeftOpen(false);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const data = unwrapResult(
          await api.ai.lecturerAssistant(
            {
              message: prompt,
              toolAction: mode,
              ...(selectedCourseId ? { courseId: selectedCourseId } : {}),
              history: historyPayload,
              agentMode: true,
              activeContext: activePageContext,
              ...(currentAttachment ? { attachment: currentAttachment } : {}),
              ...(tableForRequest ? { attachedTable: tableForRequest } : {}),
              ...(activeThread.pinnedFileIds.length > 0
                ? { pinnedFileIds: activeThread.pinnedFileIds }
                : {}),
              ...(activeThread.pinnedRpsWeeks.length > 0
                ? { pinnedRpsWeeks: activeThread.pinnedRpsWeeks }
                : {}),
            },
            generateRequestId(),
            controller.signal
          )
        );

        const proposals: ProposalTurnItem[] | undefined =
          data.proposedActions && data.proposedActions.length > 0
            ? data.proposedActions.map((proposal) => ({
                proposal,
                status: 'pending' as const,
              }))
            : undefined;

        const aiTurn: StudioChatTurn = {
          id: `a-${Date.now()}`,
          role: 'ai',
          toolAction: data.toolAction,
          text: data.output,
          createdAt: new Date().toISOString(),
          modelUsed: data.modelUsed,
          sources: data.sources,
          toolsUsed: data.toolsUsed,
          proposals,
          ...(data.attachedTable ? { attachedTable: data.attachedTable } : {}),
        };

        setThreads((prev) =>
          prev.map((th) =>
            th.id === targetThreadId
              ? {
                  ...th,
                  updatedAt: aiTurn.createdAt ?? new Date().toISOString(),
                  turns: [...th.turns, aiTurn],
                }
              : th
          )
        );

        // Auto-dock the newest chart, diagram, or drafted activity artifact on desktop XL+
        if (window.innerWidth >= 1280) {
          const newArtifacts = extractThreadArtifacts([aiTurn]);
          if (newArtifacts.length > 0) {
            setActiveArtifactId(newArtifacts[newArtifacts.length - 1].id);
          }
        }

        void refreshLecturerUsage(true);
      } catch (err) {
        const isAborted =
          controller.signal.aborted ||
          (err instanceof ApiError && err.code === 'ABORTED') ||
          (err instanceof Error && err.name === 'AbortError');
        if (isAborted) {
          return;
        }
        const errMsg =
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to reach AI assistant.'
              : 'Gagal menghubungi asisten AI.';
        const errTurn: StudioChatTurn = {
          id: `e-${Date.now()}`,
          role: 'ai',
          text: errMsg,
          createdAt: new Date().toISOString(),
          isError: true,
        };
        setThreads((prev) =>
          prev.map((th) =>
            th.id === targetThreadId ? { ...th, turns: [...th.turns, errTurn] } : th
          )
        );
        pushToast(errMsg, 'error');
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setLoading(false);
      }
    },
    [
      input,
      attachedPdf,
      attachedSheets,
      t,
      toolAction,
      loading,
      selectedCourseId,
      activeThread,
      activePageContext,
      pushToast,
      refreshLecturerUsage,
      isEn,
    ]
  );

  const handleRetryTurn = useCallback(
    (turnId: string) => {
      if (!activeThread || loading) return;
      const idx = activeThread.turns.findIndex((tr) => tr.id === turnId);
      if (idx <= 0) return;
      for (let i = idx - 1; i >= 0; i--) {
        const candidate = activeThread.turns[i];
        if (candidate.role === 'dosen') {
          void handleSend(
            candidate.text,
            (candidate.toolAction as LecturerAssistantToolAction | undefined) ?? toolAction
          );
          return;
        }
      }
    },
    [activeThread, loading, handleSend, toolAction]
  );

  const handleEditAndResend = useCallback(
    (turnId: string, newText: string) => {
      if (!activeThread || loading) return;
      const idx = activeThread.turns.findIndex((tr) => tr.id === turnId);
      if (idx < 0) return;
      const targetTurn = activeThread.turns[idx];
      const priorTurns = activeThread.turns.slice(0, idx);
      const mode =
        (targetTurn.toolAction as LecturerAssistantToolAction | undefined) ?? toolAction;
      void handleSend(newText, mode, priorTurns);
    },
    [activeThread, loading, handleSend, toolAction]
  );

  const updateProposalInTurn = useCallback(
    (
      turnId: string,
      proposalId: string,
      updater: (item: ProposalTurnItem) => ProposalTurnItem
    ) => {
      updateActiveThread((th) => ({
        ...th,
        turns: th.turns.map((turn) => {
          if (turn.id !== turnId || !turn.proposals) return turn;
          return {
            ...turn,
            proposals: turn.proposals.map((item) =>
              item.proposal.id === proposalId ? updater(item) : item
            ),
          };
        }),
      }));
    },
    [updateActiveThread]
  );

  const handleConfirmProposal = useCallback(
    async (
      turnId: string,
      proposalId: string,
      editedPayload: LecturerActionPayload
    ) => {
      const turn = activeThread?.turns.find((tr) => tr.id === turnId);
      const item = turn?.proposals?.find((p) => p.proposal.id === proposalId);
      if (!item) return;

      updateProposalInTurn(turnId, proposalId, (prev) => ({
        ...prev,
        status: 'executing',
        errorMessage: undefined,
      }));

      try {
        const result = unwrapResult(
          await api.ai.executeLecturerAction(
            {
              courseId: item.proposal.courseId,
              actionType: item.proposal.actionType,
              payload: editedPayload,
            },
            generateRequestId()
          )
        );
        updateProposalInTurn(turnId, proposalId, (prev) => ({
          ...prev,
          status: 'executed',
          executedResult: result,
        }));
        pushToast(
          result.actionType === 'tidy_files'
            ? t('files.tidy.done', { count: result.count ?? 0 })
            : result.actionType === 'grading_step' || result.actionType === 'change_course_item' || result.actionType === 'people_step'
            ? t('aiStudio.grading.done', { title: result.title })
            : result.entityKind === 'gradebook'
            ? t('aiStudio.scores.saved')
            : `${isEn ? 'Created' : 'Berhasil'}: ${result.title}`,
          'success'
        );
        await refreshWorkspace();
        if (result.actionType === 'create_course_with_rps' && result.courseId) {
          setSelectedCourseId(result.courseId);
        }
        void refreshLecturerUsage(true);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to execute action.'
              : 'Gagal menjalankan aksi.';
        updateProposalInTurn(turnId, proposalId, (prev) => ({
          ...prev,
          status: 'pending',
          errorMessage: msg,
        }));
        pushToast(msg, 'error');
      }
    },
    [activeThread, updateProposalInTurn, pushToast, refreshWorkspace, refreshLecturerUsage, isEn, t]
  );

  const handleUndoProposal = useCallback(
    async (turnId: string, proposalId: string, undoId: string) => {
      updateProposalInTurn(turnId, proposalId, (prev) => ({ ...prev, undoing: true, errorMessage: undefined }));
      const res = await api.ai.undoLecturerAction(undoId, generateRequestId());
      updateProposalInTurn(turnId, proposalId, (prev) => ({
        ...prev,
        undoing: false,
        ...(res.ok ? { undone: { skipped: res.data.skipped } } : { errorMessage: res.error.message }),
      }));
      if (res.ok) await refreshWorkspace();
    },
    [updateProposalInTurn, refreshWorkspace]
  );

  const handleCancelProposal = useCallback(
    (turnId: string, proposalId: string) => {
      updateProposalInTurn(turnId, proposalId, (prev) => ({
        ...prev,
        status: 'discarded',
      }));
    },
    [updateProposalInTurn]
  );

  const handleOpenExecutedEntity = useCallback(
    (result: ExecutedLecturerActionResult) => {
      if (result.entityKind === 'course') {
        navigate({ view: 'rps', courseId: result.courseId });
      } else if (result.entityKind === 'lesson') {
        navigate({
          view: 'lesson',
          courseId: result.courseId,
          lessonId: result.createdId,
        });
      } else if (result.entityKind === 'assignment') {
        navigate({
          view: 'assignment',
          courseId: result.courseId,
          assignmentId: result.createdId,
        });
      } else if (result.entityKind === 'live_session') {
        navigate({
          view: 'live_class',
          courseId: result.courseId,
          sessionId: result.createdId,
        });
      } else if (result.entityKind === 'rps') {
        navigate({ view: 'rps', courseId: result.courseId });
      } else if (result.entityKind === 'gradebook') {
        navigate({ view: 'course', courseId: result.courseId, tab: 'nilai' });
      } else if (result.entityKind === 'roster') {
        navigate({ view: 'course', courseId: result.courseId, tab: 'mahasiswa' });
      } else if (result.entityKind === 'question') {
        navigate({ view: 'course', courseId: result.courseId, tab: 'diskusi' });
      } else if (result.entityKind === 'exam') {
        navigate({ view: 'jadwal' });
      } else if (result.entityKind === 'file') {
        navigate({ view: 'berkas' });
      } else if (result.entityKind === 'attendance') {
        navigate({
          view: 'course',
          courseId: result.courseId,
          tab: 'mahasiswa',
          rosterSubTab: 'attendance',
        });
      } else {
        navigate({ view: 'course', courseId: result.courseId, tab: 'materi' });
      }
    },
    [navigate]
  );

  const handleOpenInBuilder = useCallback(
    (result: ExecutedLecturerActionResult) => {
      const targetType =
        result.builderTarget?.targetType ??
        (result.entityKind === 'lesson'
          ? 'lesson'
          : result.entityKind === 'assignment'
            ? 'assignment'
            : result.entityKind === 'live_session'
              ? 'live_class'
              : null);
      const targetId = result.builderTarget?.targetId ?? result.createdId;
      if (!targetType || !targetId) {
        handleOpenExecutedEntity(result);
        return;
      }
      navigate({
        view: 'builder',
        courseId: result.courseId,
        targetType,
        targetId,
        ...(targetType === 'live_class' ? { sessionId: targetId } : {}),
      });
    },
    [navigate, handleOpenExecutedEntity]
  );

  const handleApplyTemplate = useCallback(
    (prompt: string, mode: LecturerAssistantToolAction) => {
      setToolAction(mode);
      setInput(prompt);
      setMobileLeftOpen(false);
      setComposerFocusNonce((n) => n + 1);
    },
    []
  );

  const handleOpenPreviewDrawer = useCallback(
    (req: VisualPreviewDrawerRequest) => {
      const matched =
        threadArtifacts.find(
          (a) =>
            a.kind === 'visual_activity' &&
            a.title === req.title &&
            a.elements.length === req.elements.length
        ) ?? threadArtifacts.find((a) => a.kind === 'visual_activity');
      if (matched) {
        setActiveArtifactId(matched.id);
      }
    },
    [threadArtifacts]
  );

  const handleOpenMarkdownArtifact = useCallback(
    (turnId: string, kind: 'chart' | 'svg', raw: string) => {
      const matched =
        threadArtifacts.find(
          (a) => a.turnId === turnId && a.kind === kind && a.raw === raw
        ) ?? threadArtifacts.find((a) => a.turnId === turnId && a.kind === kind);
      if (matched) {
        setActiveArtifactId(matched.id);
      }
    },
    [threadArtifacts]
  );

  const handleRunAgentTaskFromInspector = useCallback(
    (title: string, summary: string) => {
      if (!selectedCourseId) return;
      void launchAgentTask(selectedCourseId, title, summary);
      void handleSend(`${title}: ${summary}`, 'summarize_results');
    },
    [selectedCourseId, launchAgentTask, handleSend]
  );

  if (role !== 'dosen') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const sidebarNode = (
    <StudioThreadSidebar
      courses={courses}
      selectedCourseId={selectedCourseId}
      onSelectCourse={(cid) => {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        setLoading(false);
        setSelectedCourseId(cid);
        setActiveArtifactId(null);
        setMobileLeftOpen(false);
      }}
      threads={threads}
      activeThreadId={activeThread?.id ?? ''}
      onSelectThread={(tid) => {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        setLoading(false);
        setActiveThreadId(tid);
        setActiveArtifactId(null);
        setMobileLeftOpen(false);
      }}
      onNewThread={handleNewThread}
      onRenameThread={handleRenameThread}
      onDeleteThread={handleDeleteThread}
      onRunWorkflow={handleApplyTemplate}
      monthlyUsage={monthlyUsage}
      usageLoading={usageLoading}
      usageError={usageError}
      onRetryUsage={() => void refreshLecturerUsage(false)}
    />
  );

  const inspectorNode = (
    <StudioInspectorPanel
      activeTab={inspectorTab}
      onChangeTab={setInspectorTab}
      course={selectedCourse}
      termLabel={termLabel}
      studentCount={selectedCourse?.enrolledCount ?? 0}
      ungradedCount={ungradedCount}
      liveSessionCount={courseLiveSessions.length}
      courseFiles={courseFiles}
      pinnedFileIds={activeThread?.pinnedFileIds ?? []}
      onTogglePinFile={handleTogglePinFile}
      pinnedRpsWeeks={pinnedRpsWeeks}
      onTogglePinWeek={handleTogglePinWeek}
      sessionProposals={sessionProposals}
      onOpenExecutedEntity={handleOpenExecutedEntity}
      onOpenInBuilder={handleOpenInBuilder}
      onOpenPreviewDrawer={handleOpenPreviewDrawer}
      recommendations={courseRecommendations}
      onUpdateRecommendation={(recId, status) => void updateRecommendationStatus(recId, status)}
      agentTasks={courseAgentTasks}
      onUpdateAgentTask={(taskId, status) => void updateAgentTaskStatus(taskId, status)}
      onRunAgentTask={handleRunAgentTaskFromInspector}
    />
  );

  return (
    <div className="flex flex-col h-[calc(100dvh-var(--app-header-h)-var(--safe-top)-var(--impersonation-bar-h)-var(--mobile-dock-h))] lg:h-[calc(100dvh-var(--app-header-h)-var(--impersonation-bar-h))] lg:min-h-[540px] w-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* Slim Studio Sub-Header */}
      <div className="h-12 px-3 sm:px-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {/* Desktop Left Rail Toggle */}
          <button
            type="button"
            onClick={() => setLeftOpenDesktop((v) => !v)}
            aria-label={isEn ? 'Toggle chat history' : 'Toggle riwayat obrolan'}
            className="hidden lg:inline-flex w-8 h-8 rounded-lg items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          {/* Mobile Left Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMobileLeftOpen(true)}
            aria-label={isEn ? 'Open chat history' : 'Buka riwayat obrolan'}
            className="lg:hidden inline-flex w-11 h-11 -ml-1.5 rounded-lg items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          </span>

          <div className="min-w-0 flex items-center gap-2">
            <h1 className="text-xs sm:text-sm font-bold text-[var(--text-ink)] truncate">
              {activeThread && activeThread.turns.length > 0
                ? displayThreadTitle(activeThread.title, isEn)
                : t('aiStudio.heading')}
            </h1>
            {selectedCourse && (
              <span className="inline-flex px-2 py-0.5 rounded-md bg-[var(--bg-surface-2)] text-[10px] font-mono-tabular font-semibold text-[var(--text-ink-2)] shrink-0">
                {selectedCourse.code}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {aiStatus && (
            <div className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-ink-2)]">
              <CheckCircle2
                className={`w-3 h-3 ${
                  aiStatus.configured
                    ? 'text-[var(--semantic-success)]'
                    : 'text-[var(--semantic-warning)]'
                }`}
                aria-hidden="true"
              />
              <span className="truncate max-w-[200px]">
                {aiStatus.configured
                  ? aiStatus.defaultModel || aiStatus.defaultProviderName
                  : t('aiStudio.aiInactive')}
              </span>
            </div>
          )}

          {/* Artifacts Preview Toggle */}
          {threadArtifacts.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (activeArtifact) {
                  setActiveArtifactId(null);
                } else {
                  setActiveArtifactId(threadArtifacts[threadArtifacts.length - 1].id);
                }
              }}
              aria-label={isEn ? 'Toggle artifacts preview' : 'Toggle pratinjau artefak'}
              className={`inline-flex items-center justify-center gap-1.5 h-11 min-w-11 sm:h-8 sm:min-w-0 px-2.5 rounded-lg border text-xs font-medium transition-colors ${
                activeArtifact
                  ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isEn ? 'Artifacts' : 'Artefak'}</span>
              <span className="px-1.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink)] text-[10px] font-mono-tabular">
                {threadArtifacts.length}
              </span>
            </button>
          )}

          {/* Desktop Right Inspector Toggle */}
          <button
            type="button"
            onClick={() => {
              setActiveArtifactId(null);
              setRightOpenDesktop((v) => !v);
            }}
            aria-label={isEn ? 'Toggle context and queue panel' : 'Toggle panel konteks dan antrean'}
            className={`hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors ${
              rightOpenDesktop && !activeArtifact
                ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
            <span>{isEn ? 'Context' : 'Konteks'}</span>
            {pendingQueueCount > 0 && (
              <span className="px-1.5 rounded-full bg-[var(--brand-action)] text-white text-[10px] font-mono-tabular">
                {pendingQueueCount}
              </span>
            )}
          </button>

          {/* Mobile/Tablet Right Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMobileRightOpen(true)}
            aria-label={isEn ? 'Open context and queue panel' : 'Buka panel konteks dan antrean'}
            className="xl:hidden inline-flex items-center justify-center gap-1 h-11 min-w-11 px-2.5 lg:h-8 lg:min-w-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
          >
            <PanelRight className="w-3.5 h-3.5" />
            {pendingQueueCount > 0 && (
              <span className="px-1.5 rounded-full bg-[var(--brand-action)] text-white text-[10px] font-mono-tabular">
                {pendingQueueCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* 3-Pane Studio Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Rail (Desktop, animated zero-reflow collapse) */}
        <CollapsiblePane
          open={leftOpenDesktop}
          side="left"
          as="div"
          className="hidden lg:block h-full"
          innerClassName="w-[264px] h-full overflow-hidden"
        >
          {sidebarNode}
        </CollapsiblePane>

        {/* Center Chat Canvas */}
        <StudioChatCanvas
          course={selectedCourse}
          termLabel={termLabel}
          turns={activeThread?.turns ?? []}
          loading={loading}
          toolAction={toolAction}
          onChangeToolAction={setToolAction}
          input={input}
          onChangeInput={setInput}
          onSend={(text, mode) => void handleSend(text, mode)}
          onApplyTemplate={handleApplyTemplate}
          focusNonce={composerFocusNonce}
          onStop={handleStop}
          onRetryTurn={handleRetryTurn}
          onEditAndResend={handleEditAndResend}
          onConfirmProposal={handleConfirmProposal}
          onCancelProposal={handleCancelProposal}
          onOpenExecutedEntity={handleOpenExecutedEntity}
          onOpenInBuilder={handleOpenInBuilder}
          onOpenPreviewDrawer={handleOpenPreviewDrawer}
          onOpenMarkdownArtifact={handleOpenMarkdownArtifact}
          courses={courses}
          assignments={assignments}
          lessons={lessons}
          liveSessions={liveSessions}
          onNavigateEntity={navigate}
          pinnedFiles={pinnedFiles}
          pinnedRpsWeeks={pinnedRpsWeeks}
          onUnpinFile={handleTogglePinFile}
          onUnpinWeek={handleTogglePinWeek}
          onOpenContextPicker={() => {
            setActiveArtifactId(null);
            setInspectorTab('context');
            if (window.innerWidth >= 1280) {
              setRightOpenDesktop(true);
            } else {
              setMobileRightOpen(true);
            }
          }}
          attachedPdf={attachedPdf}
          onAttachPdf={(att) => {
            setAttachedPdf(att);
            if (att) setAttachedSheets(null);
          }}
          attachedSheets={attachedSheets}
          onAttachSheets={(next) => {
            setAttachedSheets(next);
            if (next) setAttachedPdf(null);
          }}
          onUndoProposal={handleUndoProposal}
          onAttachmentError={(msg) => pushToast(msg, 'error')}
          ungradedCount={ungradedCount}
          upcomingLiveTitle={upcomingLiveTitle}
        />

        {/* Docked Side-by-Side Artifacts Preview Pane (Desktop XL+, animated) */}
        <CollapsiblePane
          open={Boolean(activeArtifact)}
          side="right"
          as="aside"
          ariaLabel={isEn ? 'Artifacts preview' : 'Pratinjau artefak'}
          className="hidden xl:block h-full"
          innerClassName={`h-full border-l border-[var(--border-subtle)] overflow-hidden transition-[width] duration-200 ${
            previewWide
              ? 'w-[58vw] min-w-[540px] max-w-[900px]'
              : 'w-[44vw] min-w-[440px] max-w-[660px]'
          }`}
        >
          {activeArtifact && (
            <StudioArtifactPane
              artifacts={threadArtifacts}
              activeArtifact={activeArtifact}
              onSelectArtifact={setActiveArtifactId}
              onClose={() => setActiveArtifactId(null)}
              wide={previewWide}
              onToggleWide={() => setPreviewWide((v) => !v)}
              showWidthToggle={true}
              onConfirmProposal={handleConfirmProposal}
              onDiscardProposal={handleCancelProposal}
              onOpenExecutedEntity={handleOpenExecutedEntity}
              onOpenInBuilder={handleOpenInBuilder}
              onRefineInChat={handleApplyTemplate}
            />
          )}
        </CollapsiblePane>

        {/* Right Inspector (Desktop XL+, animated zero-reflow collapse) */}
        <CollapsiblePane
          open={rightOpenDesktop && !activeArtifact}
          side="right"
          as="div"
          className="hidden xl:block h-full"
          innerClassName="w-[312px] h-full overflow-hidden"
        >
          {inspectorNode}
        </CollapsiblePane>
      </div>

      {/* Mobile Left Drawer */}
      <AnimatedDrawer
        open={mobileLeftOpen}
        side="left"
        onClose={() => setMobileLeftOpen(false)}
        ariaLabel={isEn ? 'AI Studio chat history' : 'Riwayat obrolan AI Studio'}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs lg:hidden"
        panelClassName="w-[290px] max-w-[85vw] h-full bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden lg:hidden"
      >
        <div className="h-12 px-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <span className="text-xs font-bold text-[var(--text-ink)]">
            {isEn ? 'AI Studio Chats' : 'Obrolan AI Studio'}
          </span>
          <button
            type="button"
            onClick={() => setMobileLeftOpen(false)}
            aria-label={isEn ? 'Close' : 'Tutup'}
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">{sidebarNode}</div>
      </AnimatedDrawer>

      {/* Mobile/Tablet Right Inspector Drawer */}
      <AnimatedDrawer
        open={mobileRightOpen}
        side="right"
        onClose={() => setMobileRightOpen(false)}
        ariaLabel={isEn ? 'AI Studio context and queue' : 'Konteks dan antrean AI Studio'}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs xl:hidden"
        panelClassName="w-[340px] max-w-[90vw] h-full bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden xl:hidden"
      >
        <div className="h-12 px-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <span className="text-xs font-bold text-[var(--text-ink)]">
            {isEn ? 'Context & Queue' : 'Konteks & Antrean'}
          </span>
          <button
            type="button"
            onClick={() => setMobileRightOpen(false)}
            aria-label={isEn ? 'Close' : 'Tutup'}
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">{inspectorNode}</div>
      </AnimatedDrawer>

      {/* Mobile/Tablet Artifacts Preview Drawer (< XL; XL+ uses docked split pane above) */}
      <AnimatedDrawer
        open={Boolean(activeArtifact)}
        side="right"
        onClose={() => setActiveArtifactId(null)}
        ariaLabel={isEn ? 'Artifacts preview' : 'Pratinjau artefak'}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs xl:hidden"
        panelClassName="w-[740px] max-w-[95vw] h-full bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden xl:hidden"
      >
        {activeArtifact && (
          <StudioArtifactPane
            artifacts={threadArtifacts}
            activeArtifact={activeArtifact}
            onSelectArtifact={setActiveArtifactId}
            onClose={() => setActiveArtifactId(null)}
            wide={false}
            onToggleWide={() => {}}
            showWidthToggle={false}
            onConfirmProposal={handleConfirmProposal}
            onDiscardProposal={handleCancelProposal}
            onOpenExecutedEntity={handleOpenExecutedEntity}
            onOpenInBuilder={handleOpenInBuilder}
            onRefineInChat={(prompt, mode) => {
              setActiveArtifactId(null);
              handleApplyTemplate(prompt, mode);
            }}
          />
        )}
      </AnimatedDrawer>
    </div>
  );
};
