import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import {
  api,
  generateRequestId,
  unwrapResult,
  type AISourceRef,
  type RedactedAiStatus,
} from '../data/api';
import { ForbiddenState } from './states';
import { useT, type TKey } from '../i18n';
import {
  ChatBubbleMotion,
  ChatJumpToLatestPill,
  ChatTypingWave,
  IMESSAGE_MICRO_SPRING,
  SlidingTabIndicator,
} from './motion';
import {
  computeUnseenDelta,
  isNearScrollBottom,
  shouldAnimateAppendedMessage,
} from '../shared/chatMotionHelpers';
import { Select } from './ui/controls';
import { SimpleMarkdown } from './ai/SimpleMarkdown';
import { LecturerActionCard, type ProposalUiStatus } from './ai/LecturerActionCard';
import type {
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerActionProposal,
  LecturerActivePageContext,
  LecturerChatHistoryItem,
} from '../shared/lecturerAssistant';

const TASK_STATUS_KEY: Record<string, TKey> = {
  running: 'aiStudio.taskStatus.running',
  awaiting_approval: 'aiStudio.taskStatus.awaiting_approval',
  approved: 'aiStudio.taskStatus.approved',
  discarded: 'aiStudio.taskStatus.discarded',
};

const REC_KIND_KEY: Record<string, TKey> = {
  student_support: 'aiStudio.recKind.student_support',
  topic_revision: 'aiStudio.recKind.topic_revision',
  grading_alert: 'aiStudio.recKind.grading_alert',
};

const REC_STATUS_KEY: Record<string, TKey> = {
  pending: 'aiStudio.recStatus.pending',
  approved: 'aiStudio.recStatus.approved',
  dismissed: 'aiStudio.recStatus.dismissed',
};

const TOOL_LABEL_MAP: Record<string, string> = {
  get_course_overview: 'Ringkasan kelas & RPS',
  list_assignments: 'Daftar tugas',
  list_live_sessions: 'Sesi live',
  get_attendance_summary: 'Presensi',
  get_course_students: 'Daftar mahasiswa',
  search_course_files: 'Berkas kelas',
  propose_create_assignment: 'Usulan draf tugas',
  propose_create_live_session: 'Usulan draf live',
  propose_create_announcement: 'Usulan pengumuman',
  propose_create_exam: 'Usulan jadwal ujian',
  propose_create_attendance_session: 'Usulan sesi presensi',
  propose_update_attendance_cells: 'Usulan update presensi',
  propose_update_rps_week: 'Usulan perubahan RPS',
};

interface ProposalTurnItem {
  proposal: LecturerActionProposal;
  status: ProposalUiStatus;
  executedResult?: ExecutedLecturerActionResult;
  errorMessage?: string;
}

interface ChatTurn {
  id: string;
  role: 'dosen' | 'ai';
  toolAction?: string;
  text: string;
  modelUsed?: string;
  sources?: AISourceRef[];
  toolsUsed?: string[];
  proposals?: ProposalTurnItem[];
  isError?: boolean;
}

function getStorageKey(userId: string | undefined, courseId: string): string {
  return `laras:ai-chat:v1:${userId ?? 'anon'}:${courseId}`;
}

function loadSavedTurns(storageKey: string, introText: string): ChatTurn[] {
  const defaultTurn: ChatTurn = {
    id: 'init-1',
    role: 'ai',
    text: introText,
  };
  if (typeof window === 'undefined') return [defaultTurn];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [defaultTurn];
    const parsed = JSON.parse(raw) as ChatTurn[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [defaultTurn];
    return parsed.slice(-40).map((turn) => ({
      ...turn,
      proposals: turn.proposals?.map((p) => ({
        ...p,
        status: p.status === 'executing' ? 'pending' : p.status,
      })),
    }));
  } catch {
    return [defaultTurn];
  }
}

const QUICK_PROMPTS: Array<{
  label: string;
  prompt: string;
  toolAction: 'chat' | 'draft_rps' | 'draft_assignment' | 'summarize_results';
}> = [
  {
    label: 'Ringkas progres kelas',
    prompt: 'Ringkas progres tugas, sesi live, dan presensi kelas ini beserta 2 saran tindak lanjut.',
    toolAction: 'summarize_results',
  },
  {
    label: 'Buat draf tugas',
    prompt: 'Buatkan draf tugas baru untuk kelas ini lengkap dengan instruksi dan rubrik penilaian.',
    toolAction: 'draft_assignment',
  },
  {
    label: 'Jadwalkan sesi live',
    prompt: 'Buatkan draf sesi kelas live berdurasi 60 menit untuk pertemuan berikutnya dengan 2 aktivitas pemanasan.',
    toolAction: 'chat',
  },
  {
    label: 'Buat pengumuman',
    prompt: 'Buatkan draf pengumuman pengingat tenggat tugas terdekat untuk mahasiswa di kelas ini.',
    toolAction: 'chat',
  },
  {
    label: 'Update presensi',
    prompt: 'Cek sesi presensi terbaru kelas ini dan siapkan pembaruan kehadiran (tandai semua hadir).',
    toolAction: 'chat',
  },
  {
    label: 'Perbarui RPS',
    prompt: 'Tinjau RPS kelas ini dan usulkan pembaruan topik serta aktivitas untuk minggu berikutnya.',
    toolAction: 'draft_rps',
  },
];

export const AIStudioView: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const {
    authUser,
    role,
    route,
    navigate,
    setAssistantOpen,
    refreshWorkspace,
    courses,
    recommendations,
    agentTasks,
    updateRecommendationStatus,
    launchAgentTask,
    updateAgentTaskStatus,
    pushToast,
  } = useLMS();
  const t = useT();
  const { reducedMotion } = useMotionPreference();

  const routeCourseId = useMemo(() => {
    if ('courseId' in route && typeof route.courseId === 'string' && route.courseId) {
      return route.courseId;
    }
    return null;
  }, [route]);

  const [activeTab, setActiveTab] = useState<'assistant' | 'agents'>('assistant');
  const [selectedCourseId, setSelectedCourseId] = useState(
    () => routeCourseId ?? courses[0]?.id ?? 'crs-data'
  );
  const [toolAction, setToolAction] = useState<
    'chat' | 'draft_rps' | 'draft_assignment' | 'summarize_results'
  >('chat');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState<RedactedAiStatus | null>(null);

  const storageKey = getStorageKey(authUser?.id, selectedCourseId);
  const introText = t('aiStudio.intro');

  const [turns, setTurns] = useState<ChatTurn[]>(() => loadSavedTurns(storageKey, introText));
  const [agentTitle, setAgentTitle] = useState('');
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const hydratedIdsRef = useRef<Set<string>>(new Set(turns.map((turn) => turn.id)));
  const prevTurnCountRef = useRef<number>(turns.length);
  const isAtBottomRef = useRef<boolean>(true);

  // Auto-sync selected course when navigating into a course/assignment/live session
  useEffect(() => {
    if (routeCourseId && courses.some((c) => c.id === routeCourseId)) {
      setSelectedCourseId(routeCourseId);
    } else if (!courses.some((c) => c.id === selectedCourseId) && courses[0]?.id) {
      setSelectedCourseId(courses[0].id);
    }
  }, [routeCourseId, courses, selectedCourseId]);

  // Reload persisted conversation whenever selected course or user changes
  useEffect(() => {
    const loaded = loadSavedTurns(storageKey, introText);
    hydratedIdsRef.current = new Set(loaded.map((turn) => turn.id));
    prevTurnCountRef.current = loaded.length;
    setTurns(loaded);
  }, [storageKey, introText]);

  // Persist conversation to localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(turns.slice(-40)));
    } catch {
      // ignore quota errors
    }
  }, [storageKey, turns]);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const effectiveBehavior: ScrollBehavior = reducedMotion ? 'auto' : behavior;
      messagesEndRef.current?.scrollIntoView({ behavior: effectiveBehavior, block: 'end' });
      isAtBottomRef.current = true;
      setIsAtBottom(true);
      setUnseenCount(0);
    },
    [reducedMotion]
  );

  const handleStreamScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const nearBottom = isNearScrollBottom({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    isAtBottomRef.current = nearBottom;
    setIsAtBottom(nearBottom);
    if (nearBottom) {
      setUnseenCount(0);
    }
  }, []);

  useEffect(() => {
    const prevCount = prevTurnCountRef.current;
    const nextCount = turns.length;
    prevTurnCountRef.current = nextCount;
    const latest = nextCount > 0 ? turns[nextCount - 1] : null;
    const isOwnLatest = Boolean(latest && latest.role === 'dosen');

    if (nextCount > prevCount) {
      if (isAtBottomRef.current || isOwnLatest) {
        scrollToBottom('smooth');
      } else {
        const delta = computeUnseenDelta(prevCount, nextCount, false, false);
        if (delta > 0) setUnseenCount((prev) => prev + delta);
      }
    } else if (busy && isAtBottomRef.current) {
      scrollToBottom('smooth');
    }
  }, [turns, busy, scrollToBottom]);

  useEffect(() => {
    if (role !== 'dosen') return;
    let active = true;
    void api.ai
      .status()
      .then((res) => {
        if (!active) return;
        setAiStatus(unwrapResult(res));
      })
      .catch(() => {
        if (!active) return;
        setAiStatus(null);
      });
    return () => {
      active = false;
    };
  }, [role]);

  if (role !== 'dosen') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  const sendMessage = async (
    rawMessage: string,
    overrideTool?: 'chat' | 'draft_rps' | 'draft_assignment' | 'summarize_results'
  ) => {
    const msg = rawMessage.trim();
    if (!msg || busy) return;
    const effectiveTool = overrideTool ?? toolAction;
    if (overrideTool) setToolAction(overrideTool);

    const history: LecturerChatHistoryItem[] = turns
      .filter((turn) => turn.id !== 'init-1' && !turn.isError && turn.text.trim().length > 0)
      .slice(-14)
      .map((turn) => ({
        role: turn.role === 'dosen' ? 'user' : 'assistant',
        text: turn.text,
      }));

    const activeContext: LecturerActivePageContext = {
      view: route.view,
      courseId: selectedCourseId,
      ...('assignmentId' in route && typeof route.assignmentId === 'string'
        ? { assignmentId: route.assignmentId }
        : {}),
      ...('sessionId' in route && typeof route.sessionId === 'string'
        ? { sessionId: route.sessionId }
        : {}),
    };

    setPrompt('');
    setTurns((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'dosen', toolAction: effectiveTool, text: msg },
    ]);
    setBusy(true);

    try {
      const data = unwrapResult(
        await api.ai.lecturerAssistant(
          {
            message: msg,
            toolAction: effectiveTool,
            courseId: selectedCourseId,
            history,
            agentMode: true,
            activeContext,
          },
          generateRequestId()
        )
      );
      const proposals: ProposalTurnItem[] | undefined =
        Array.isArray(data.proposedActions) && data.proposedActions.length > 0
          ? data.proposedActions.map((proposal) => ({
              proposal,
              status: 'pending',
            }))
          : undefined;

      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'ai',
          toolAction: data.toolAction,
          text: data.output,
          modelUsed: data.modelUsed,
          sources: data.sources,
          toolsUsed: data.toolsUsed,
          proposals,
        },
      ]);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : t('aiStudio.requestFailed');
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'ai',
          text: t('aiStudio.errorTurn', { message: errMsg }),
          isError: true,
        },
      ]);
      pushToast(errMsg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMessage(prompt);
  };

  const handleResetChat = () => {
    const fresh: ChatTurn[] = [{ id: 'init-1', role: 'ai', text: introText }];
    hydratedIdsRef.current = new Set(['init-1']);
    prevTurnCountRef.current = 1;
    setTurns(fresh);
  };

  const updateProposalInTurns = (
    turnId: string,
    proposalId: string,
    updater: (item: ProposalTurnItem) => ProposalTurnItem
  ) => {
    setTurns((prev) =>
      prev.map((turn) => {
        if (turn.id !== turnId || !turn.proposals) return turn;
        return {
          ...turn,
          proposals: turn.proposals.map((item) =>
            item.proposal.id === proposalId ? updater(item) : item
          ),
        };
      })
    );
  };

  const handleConfirmProposal = async (
    turnId: string,
    proposal: LecturerActionProposal,
    editedPayload: LecturerActionPayload
  ) => {
    updateProposalInTurns(turnId, proposal.id, (item) => ({
      ...item,
      status: 'executing',
      errorMessage: undefined,
    }));

    try {
      const res = unwrapResult(
        await api.ai.executeLecturerAction(
          {
            courseId: proposal.courseId,
            actionType: proposal.actionType,
            payload: editedPayload,
          },
          generateRequestId()
        )
      );

      updateProposalInTurns(turnId, proposal.id, (item) => ({
        ...item,
        proposal: { ...item.proposal, payload: editedPayload },
        status: 'executed',
        executedResult: res,
      }));
      pushToast(`Berhasil dibuat: ${res.title}`, 'success');
      void refreshWorkspace();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Gagal menjalankan tindakan.';
      updateProposalInTurns(turnId, proposal.id, (item) => ({
        ...item,
        status: 'pending',
        errorMessage: errMsg,
      }));
      pushToast(errMsg, 'error');
    }
  };

  const handleDiscardProposal = (turnId: string, proposalId: string) => {
    updateProposalInTurns(turnId, proposalId, (item) => ({
      ...item,
      status: 'discarded',
    }));
  };

  const handleOpenCreated = (result: ExecutedLecturerActionResult) => {
    if (result.entityKind === 'assignment') {
      navigate({ view: 'assignment', courseId: result.courseId, assignmentId: result.createdId });
    } else if (result.entityKind === 'live_session') {
      navigate({ view: 'live_class', courseId: result.courseId, sessionId: result.createdId });
    } else if (result.entityKind === 'announcement') {
      navigate({ view: 'course', courseId: result.courseId, tab: 'overview' });
    } else if (result.entityKind === 'exam') {
      navigate({ view: 'calendar' });
    } else if (result.entityKind === 'attendance') {
      navigate({ view: 'course', courseId: result.courseId, tab: 'roster' });
    } else if (result.entityKind === 'rps') {
      navigate({ view: 'course', courseId: result.courseId, tab: 'overview' });
    }
    if (embedded) {
      setAssistantOpen(false);
    }
  };

  const handleLaunchAgent = (e: React.FormEvent) => {
    e.preventDefault();
    const taskPrompt = agentTitle.trim();
    if (!taskPrompt) return;
    setAgentTitle('');
    setActiveTab('assistant');
    void sendMessage(taskPrompt, 'chat');
  };

  return (
    <div className={embedded ? 'p-5 space-y-5' : 'max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6'}>
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          {!embedded && (
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
                {t('aiStudio.eyebrow')}
              </p>
              <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
                {t('aiStudio.heading')}
              </h1>
            </div>
          )}
          {aiStatus && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)]">
              <CheckCircle2
                className={`w-3.5 h-3.5 ${
                  aiStatus.configured ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]'
                }`}
                aria-hidden="true"
              />
              <span>
                {aiStatus.configured
                  ? t('aiStudio.aiActive', { provider: aiStatus.defaultProviderName, model: aiStatus.defaultModel })
                  : t('aiStudio.aiInactive')}
              </span>
            </div>
          )}
        </div>

        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-xs">
          {(
            [
              { id: 'assistant', labelKey: 'aiStudio.tabAssistant', icon: Sparkles },
              { id: 'agents', labelKey: 'aiStudio.tabAgents', icon: Bot },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-white'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                {active && (
                  <SlidingTabIndicator
                    layoutId={embedded ? 'ai-studio-tab-embedded' : 'ai-studio-tab-full'}
                    className="rounded-md bg-[var(--brand-action)]"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {t(tab.labelKey)}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* TAB 1: LECTURER ASSISTANT */}
      {activeTab === 'assistant' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-surface-2)]/70">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {t('aiStudio.contextOption', { code: c.code, title: c.title })}
                  </option>
                ))}
              </Select>

              {(
                [
                  { id: 'chat', labelKey: 'aiStudio.toolChat' },
                  { id: 'draft_rps', labelKey: 'aiStudio.toolRps' },
                  { id: 'draft_assignment', labelKey: 'aiStudio.toolAssignment' },
                  { id: 'summarize_results', labelKey: 'aiStudio.toolSummary' },
                ] as const
              ).map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setToolAction(tool.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    toolAction === tool.id
                      ? 'bg-[var(--brand-action)] text-white'
                      : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  {t(tool.labelKey)}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {turns.length > 1 && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Obrolan baru
                </button>
              )}
              <span className="text-[11px] text-[var(--text-ink-3)]">
                {t('aiStudio.loggedNote')}
              </span>
            </div>
          </div>

          <div className="relative">
            <div
              ref={scrollContainerRef}
              onScroll={handleStreamScroll}
              className="p-5 space-y-4 max-h-[55vh] overflow-y-auto"
            >
              {turns.map((turn) => {
                const isOwn = turn.role === 'dosen';
                const animateIn = shouldAnimateAppendedMessage(turn.id, hydratedIdsRef.current);
                return (
                  <ChatBubbleMotion
                    key={turn.id}
                    origin={isOwn ? 'own' : 'incoming'}
                    animateOnMount={animateIn}
                    className={`p-4 rounded-xl text-sm ${
                      isOwn
                        ? 'bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25 ml-8'
                        : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] mr-8'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)] mb-1.5">
                      <span className="font-semibold text-[var(--text-ink-2)]">
                        {isOwn ? t('aiStudio.roleLecturer') : t('aiStudio.roleAi')}
                      </span>
                      <span className="font-mono">
                        {turn.toolAction ? `${turn.toolAction} · ` : ''}
                        {turn.modelUsed ?? ''}
                      </span>
                    </div>

                    {!isOwn && turn.toolsUsed && turn.toolsUsed.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        <Wrench className="w-3 h-3 text-[var(--text-ink-3)]" aria-hidden="true" />
                        {turn.toolsUsed.map((toolName) => (
                          <span
                            key={toolName}
                            className="px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-medium text-[var(--text-ink-3)]"
                          >
                            {TOOL_LABEL_MAP[toolName] ?? toolName}
                          </span>
                        ))}
                      </div>
                    )}

                    {isOwn ? (
                      <p className="text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed text-xs sm:text-sm">
                        {turn.text}
                      </p>
                    ) : (
                      <SimpleMarkdown content={turn.text} />
                    )}

                    {turn.proposals && turn.proposals.length > 0 && (
                      <div className="space-y-2.5">
                        {turn.proposals.map((item) => (
                          <LecturerActionCard
                            key={item.proposal.id}
                            proposal={item.proposal}
                            status={item.status}
                            executedResult={item.executedResult}
                            errorMessage={item.errorMessage}
                            onConfirm={(edited) =>
                              handleConfirmProposal(turn.id, item.proposal, edited)
                            }
                            onDiscard={() => handleDiscardProposal(turn.id, item.proposal.id)}
                            onOpenCreated={handleOpenCreated}
                          />
                        ))}
                      </div>
                    )}

                    {turn.sources && turn.sources.length > 0 && (
                      <p className="mt-2 pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-3)]">
                        {t('aiStudio.sources', { files: turn.sources.map((s) => s.fileName).join(', ') })}
                      </p>
                    )}
                  </ChatBubbleMotion>
                );
              })}

              {turns.length <= 1 && !busy && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => void sendMessage(item.prompt, item.toolAction)}
                      className="px-3 py-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] hover:border-[var(--brand-action)]/40 text-xs font-medium text-[var(--text-ink-2)] transition-colors"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}

              <ChatTypingWave open={busy} label={t('chat.aiThinking')} className="mr-8" />
              <div ref={messagesEndRef} />
            </div>

            <ChatJumpToLatestPill
              visible={!isAtBottom && turns.length > 1}
              unseenCount={unseenCount}
              label={t('chat.jumpToLatest')}
              unseenLabel={t('chat.jumpToLatestCount', { count: unseenCount })}
              onClick={() => scrollToBottom('smooth')}
            />
          </div>

          <form onSubmit={handleSendAssistant} className="p-4 border-t border-[var(--border-subtle)] flex gap-2">
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t('aiStudio.promptPlaceholder', { tool: toolAction.replace('_', ' ') })}
              className="flex-1 px-3.5 py-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
            />
            <motion.button
              type="submit"
              whileTap={reducedMotion ? undefined : { scale: 0.94 }}
              transition={IMESSAGE_MICRO_SPRING}
              disabled={busy || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              {busy ? t('aiStudio.composing') : t('aiStudio.send')}
            </motion.button>
          </form>
        </div>
      )}

      {/* TAB 2: LONG-RUNNING AGENT TASKS & RECOMMENDATIONS */}
      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('aiStudio.agentsTitle')}</h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('aiStudio.agentsDesc')}
              </p>
            </div>

            <form onSubmit={handleLaunchAgent} className="flex gap-2">
              <input
                value={agentTitle}
                onChange={(e) => setAgentTitle(e.target.value)}
                placeholder={t('aiStudio.agentPlaceholder')}
                className="flex-1 px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                {t('aiStudio.startTask')}
              </button>
            </form>

            <div className="space-y-3">
              {agentTasks.map((task) => (
                <div key={task.id} className="p-4 rounded-xl border border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-[var(--text-ink)]">{task.title}</p>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                        task.status === 'approved'
                          ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                          : task.status === 'discarded'
                          ? 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]'
                          : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      }`}
                    >
                      {t(TASK_STATUS_KEY[task.status])}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-ink-2)]">{task.summary}</p>
                  {task.status === 'awaiting_approval' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => updateAgentTaskStatus(task.id, 'approved')}
                        className="px-3 py-1 rounded-md text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                      >
                        {t('aiStudio.approveDraft')}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAgentTaskStatus(task.id, 'discarded')}
                        className="px-3 py-1 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                      >
                        {t('aiStudio.discard')}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('aiStudio.recommendationsTitle')}</h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('aiStudio.recommendationsDesc')}
              </p>
            </div>
            <div className="space-y-3">
              {recommendations.map((rec) => (
                <div key={rec.id} className="p-4 rounded-xl border border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[11px] font-medium">
                      {t(REC_KIND_KEY[rec.kind])}
                    </span>
                    <span className="text-xs text-[var(--text-ink-3)] capitalize">{t(REC_STATUS_KEY[rec.status])}</span>
                  </div>
                  <p className="text-sm font-medium text-[var(--text-ink)]">{rec.title}</p>
                  <p className="text-xs text-[var(--text-ink-2)]">{rec.detail}</p>
                  {rec.status === 'pending' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => updateRecommendationStatus(rec.id, 'approved')}
                        className="px-3 py-1 rounded-md text-xs font-medium bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] hover:bg-[var(--control-dark-hover)]"
                      >
                        {t('aiStudio.approveApply')}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRecommendationStatus(rec.id, 'dismissed')}
                        className="px-3 py-1 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                      >
                        {t('aiStudio.dismiss')}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
