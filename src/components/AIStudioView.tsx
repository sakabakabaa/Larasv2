import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  PanelLeft,
  PanelRight,
  Sparkles,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import {
  api,
  generateRequestId,
  unwrapResult,
  type LecturerMonthlyUsageSummary,
  type RedactedAiStatus,
} from '../data/api';
import { ForbiddenState } from './states';
import { useT } from '../i18n';
import { AnimatedDrawer } from './motion';
import { formatCourseTerm } from '../shared/courseOverview';
import type {
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerActivePageContext,
  LecturerAssistantToolAction,
  LecturerChatHistoryItem,
} from '../shared/lecturerAssistant';
import {
  createEmptyStudioThread,
  deriveThreadTitleFromPrompt,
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
import { VisualBlocksPreviewStage } from './ai/VisualBlocksPreviewStage';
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
  const t = useT();

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    () => initialCourseId || courses[0]?.id || ''
  );
  const [threads, setThreads] = useState<StudioThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [toolAction, setToolAction] = useState<LecturerAssistantToolAction>('chat');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<RedactedAiStatus | null>(null);
  const [monthlyUsage, setMonthlyUsage] = useState<LecturerMonthlyUsageSummary | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageError, setUsageError] = useState(false);

  // Desktop pane visibility + Mobile drawers
  const [leftOpenDesktop, setLeftOpenDesktop] = useState(true);
  const [rightOpenDesktop, setRightOpenDesktop] = useState(true);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('context');
  const [previewDrawer, setPreviewDrawer] = useState<VisualPreviewDrawerRequest | null>(null);

  // Keep selectedCourseId valid
  useEffect(() => {
    if (initialCourseId && courses.some((c) => c.id === initialCourseId)) {
      setSelectedCourseId(initialCourseId);
      return;
    }
    if (!selectedCourseId && courses.length > 0) {
      setSelectedCourseId(courses[0].id);
    } else if (selectedCourseId && courses.length > 0 && !courses.some((c) => c.id === selectedCourseId)) {
      setSelectedCourseId(courses[0].id);
    }
  }, [initialCourseId, courses, selectedCourseId]);

  const refreshLecturerUsage = useCallback(async (silent = false) => {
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
  }, [role]);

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

  // Load multi-thread history when course or user changes
  useEffect(() => {
    if (!selectedCourseId) return;
    const loaded = loadStudioThreads(authUser?.id, selectedCourseId);
    if (loaded.length > 0) {
      setThreads(loaded);
      setActiveThreadId(loaded[0].id);
    } else {
      const fresh = createEmptyStudioThread(selectedCourseId);
      setThreads([fresh]);
      setActiveThreadId(fresh.id);
    }
  }, [authUser?.id, selectedCourseId]);

  // Persist threads on change
  useEffect(() => {
    if (!selectedCourseId || threads.length === 0) return;
    saveStudioThreads(authUser?.id, selectedCourseId, threads);
  }, [authUser?.id, selectedCourseId, threads]);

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
    const upcoming = courseLiveSessions.find((ls) => ls.status === 'scheduled' || ls.status === 'live');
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

  const handleNewThread = useCallback(() => {
    if (!selectedCourseId) return;
    // Reuse current thread if it's already empty
    if (activeThread && activeThread.turns.length === 0) {
      setMobileLeftOpen(false);
      return;
    }
    const fresh = createEmptyStudioThread(selectedCourseId);
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setToolAction('chat');
    setInput('');
    setMobileLeftOpen(false);
  }, [selectedCourseId, activeThread]);

  const handleRenameThread = useCallback((threadId: string, title: string) => {
    setThreads((prev) =>
      prev.map((th) => (th.id === threadId ? { ...th, title } : th))
    );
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
    async (overrideText?: string, overrideMode?: LecturerAssistantToolAction) => {
      const prompt = (overrideText ?? input).trim();
      const mode = overrideMode ?? toolAction;
      if (!prompt || loading || !selectedCourseId || !activeThread) return;

      const now = new Date().toISOString();
      const userTurn: StudioChatTurn = {
        id: `u-${Date.now()}`,
        role: 'dosen',
        toolAction: mode,
        text: prompt,
        createdAt: now,
      };

      const historyPayload: LecturerChatHistoryItem[] = activeThread.turns
        .filter((turn) => !turn.isError)
        .slice(-14)
        .map((turn) => ({
          role: turn.role === 'dosen' ? 'user' : 'assistant',
          text: turn.text,
        }));

      const targetThreadId = activeThread.id;
      const shouldAutoTitle = activeThread.turns.length === 0;
      const nextTitle = shouldAutoTitle
        ? deriveThreadTitleFromPrompt(prompt)
        : activeThread.title;

      setThreads((prev) =>
        prev
          .map((th) =>
            th.id === targetThreadId
              ? {
                  ...th,
                  title: nextTitle,
                  updatedAt: now,
                  turns: [...th.turns, userTurn],
                }
              : th
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      );

      if (!overrideText) setInput('');
      if (overrideMode) setToolAction(overrideMode);
      setLoading(true);
      setMobileLeftOpen(false);

      try {
        const data = unwrapResult(
          await api.ai.lecturerAssistant(
            {
              message: prompt,
              toolAction: mode,
              courseId: selectedCourseId,
              history: historyPayload,
              agentMode: true,
              activeContext: activePageContext,
              ...(activeThread.pinnedFileIds.length > 0
                ? { pinnedFileIds: activeThread.pinnedFileIds }
                : {}),
              ...(activeThread.pinnedRpsWeeks.length > 0
                ? { pinnedRpsWeeks: activeThread.pinnedRpsWeeks }
                : {}),
            },
            generateRequestId()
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
        void refreshLecturerUsage(true);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Gagal menghubungi asisten AI.';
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
        setLoading(false);
      }
    },
    [
      input,
      toolAction,
      loading,
      selectedCourseId,
      activeThread,
      activePageContext,
      pushToast,
      refreshLecturerUsage,
      t,
    ]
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
        pushToast(`Berhasil: ${result.title}`, 'success');
        await refreshWorkspace();
        void refreshLecturerUsage(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menjalankan aksi.';
        updateProposalInTurn(turnId, proposalId, (prev) => ({
          ...prev,
          status: 'pending',
          errorMessage: msg,
        }));
        pushToast(msg, 'error');
      }
    },
    [activeThread, updateProposalInTurn, pushToast, refreshWorkspace, refreshLecturerUsage]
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
      if (result.entityKind === 'lesson') {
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

  const handleRunWorkflow = useCallback(
    (prompt: string, mode: LecturerAssistantToolAction) => {
      void handleSend(prompt, mode);
    },
    [handleSend]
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
        setSelectedCourseId(cid);
        setMobileLeftOpen(false);
      }}
      threads={threads}
      activeThreadId={activeThread?.id ?? ''}
      onSelectThread={(tid) => {
        setActiveThreadId(tid);
        setMobileLeftOpen(false);
      }}
      onNewThread={handleNewThread}
      onRenameThread={handleRenameThread}
      onDeleteThread={handleDeleteThread}
      onRunWorkflow={handleRunWorkflow}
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
      onOpenPreviewDrawer={setPreviewDrawer}
      recommendations={courseRecommendations}
      onUpdateRecommendation={(recId, status) => void updateRecommendationStatus(recId, status)}
      agentTasks={courseAgentTasks}
      onUpdateAgentTask={(taskId, status) => void updateAgentTaskStatus(taskId, status)}
      onRunAgentTask={handleRunAgentTaskFromInspector}
    />
  );

  return (
    <div className="flex flex-col h-[calc(100dvh-var(--app-header-h)-var(--impersonation-bar-h))] min-h-[540px] w-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* Slim Studio Sub-Header */}
      <div className="h-12 px-3 sm:px-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {/* Desktop Left Rail Toggle */}
          <button
            type="button"
            onClick={() => setLeftOpenDesktop((v) => !v)}
            aria-label="Toggle riwayat obrolan"
            className="hidden lg:inline-flex w-8 h-8 rounded-lg items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          {/* Mobile Left Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMobileLeftOpen(true)}
            aria-label="Buka riwayat obrolan"
            className="lg:hidden inline-flex w-8 h-8 rounded-lg items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          </span>

          <div className="min-w-0 flex items-center gap-2">
            <h1 className="text-xs sm:text-sm font-bold text-[var(--text-ink)] truncate">
              {activeThread?.title || t('aiStudio.heading')}
            </h1>
            {selectedCourse && (
              <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[10px] font-mono-tabular font-semibold text-[var(--text-ink-2)] shrink-0">
                {selectedCourse.code}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {aiStatus && (
            <div className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-ink-2)]">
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

          {/* Desktop Right Inspector Toggle */}
          <button
            type="button"
            onClick={() => setRightOpenDesktop((v) => !v)}
            aria-label="Toggle panel konteks dan antrean"
            className={`hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors ${
              rightOpenDesktop
                ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
            <span>Konteks</span>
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
            aria-label="Buka panel konteks dan antrean"
            className="xl:hidden inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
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
        {/* Left Rail (Desktop) */}
        {leftOpenDesktop && (
          <div className="hidden lg:block w-[264px] shrink-0 h-full overflow-hidden">
            {sidebarNode}
          </div>
        )}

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
          onConfirmProposal={handleConfirmProposal}
          onCancelProposal={handleCancelProposal}
          onOpenExecutedEntity={handleOpenExecutedEntity}
          onOpenInBuilder={handleOpenInBuilder}
          onOpenPreviewDrawer={setPreviewDrawer}
          pinnedFiles={pinnedFiles}
          pinnedRpsWeeks={pinnedRpsWeeks}
          onUnpinFile={handleTogglePinFile}
          onUnpinWeek={handleTogglePinWeek}
          onOpenContextPicker={() => {
            setInspectorTab('context');
            if (window.innerWidth >= 1280) {
              setRightOpenDesktop(true);
            } else {
              setMobileRightOpen(true);
            }
          }}
          ungradedCount={ungradedCount}
          upcomingLiveTitle={upcomingLiveTitle}
        />

        {/* Right Inspector (Desktop XL+) */}
        {rightOpenDesktop && (
          <div className="hidden xl:block w-[320px] shrink-0 h-full overflow-hidden">
            {inspectorNode}
          </div>
        )}
      </div>

      {/* Mobile Left Drawer */}
      <AnimatedDrawer
        open={mobileLeftOpen}
        side="left"
        onClose={() => setMobileLeftOpen(false)}
        ariaLabel="Riwayat obrolan AI Studio"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs lg:hidden"
        panelClassName="w-[290px] max-w-[85vw] h-full bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden lg:hidden"
      >
        <div className="h-12 px-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <span className="text-xs font-bold text-[var(--text-ink)]">Obrolan AI Studio</span>
          <button
            type="button"
            onClick={() => setMobileLeftOpen(false)}
            aria-label="Tutup"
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
        ariaLabel="Konteks dan antrean AI Studio"
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs xl:hidden"
        panelClassName="w-[340px] max-w-[90vw] h-full bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden xl:hidden"
      >
        <div className="h-12 px-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <span className="text-xs font-bold text-[var(--text-ink)]">Konteks & Antrean</span>
          <button
            type="button"
            onClick={() => setMobileRightOpen(false)}
            aria-label="Tutup"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">{inspectorNode}</div>
      </AnimatedDrawer>

      {/* Wide Interactive Visual Builder Preview Drawer */}
      <AnimatedDrawer
        open={Boolean(previewDrawer)}
        side="right"
        onClose={() => setPreviewDrawer(null)}
        ariaLabel={t('aiStudio.visualBuilder.drawerTitle')}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="w-[740px] max-w-[95vw] h-full bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--text-ink)] truncate">
              {previewDrawer?.title || t('aiStudio.visualBuilder.drawerTitle')}
            </h2>
            {previewDrawer?.subtitle && (
              <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                {previewDrawer.subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPreviewDrawer(null)}
            aria-label="Close preview"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[var(--bg-canvas)]">
          {previewDrawer && (
            <VisualBlocksPreviewStage
              elements={previewDrawer.elements}
              activities={previewDrawer.activities}
              courseId={previewDrawer.courseId}
              compact={false}
            />
          )}
        </div>
      </AnimatedDrawer>
    </div>
  );
};
