import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Languages,
  ListChecks,
  MessageSquare,
  Mic,
  Send,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { api, generateRequestId, unwrapResult } from '../data/api';
import { EmptyState, ForbiddenState, PracticePageSkeleton } from './states';
import { useT } from '../i18n';
import {
  AnimatedAccordion,
  ChatBubbleMotion,
  ChatJumpToLatestPill,
  ChatTypingWave,
  IMESSAGE_MICRO_SPRING,
  MilestoneCheckBurst,
  SlidingTabIndicator,
} from './motion';
import { computeUnseenDelta, isNearScrollBottom } from '../shared/chatMotionHelpers';
import { Select } from './ui/controls';

type PracticeMode = 'assistant' | 'practice' | 'conversation' | 'speaking' | 'quiz';

interface GeneratedQuizQuestion {
  prompt: string;
  promptDe: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export const StudentPracticeView: React.FC<{
  initialCourseId?: string;
  embedded?: boolean;
}> = ({
  initialCourseId,
  embedded = false,
}) => {
  const t = useT();
  const { reducedMotion } = useMotionPreference();
  const {
    authUser,
    role,
    courses,
    incrementStudentAIUsage,
    navigate,
    pushToast,
    workspaceLoading,
  } = useLMS();

  const [courseId, setCourseId] = useState(initialCourseId ?? courses[0]?.id ?? 'crs-data');
  const [mode, setMode] = useState<PracticeMode>('assistant');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState<
    { id: string; sender: 'student' | 'ai'; text: string; sources?: { fileId: string; fileName: string; section?: string }[] }[]
  >([]);

  // Quiz generator state
  const [quizTitle, setQuizTitle] = useState('');
  const [quizQuestions, setQuizQuestions] = useState<GeneratedQuizQuestion[]>([]);
  const [quizSources, setQuizSources] = useState<{ fileId: string; fileName: string; section?: string }[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizChecked, setQuizChecked] = useState(false);

  // Smart scroll pinning state for student AI chat stream
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const isAtBottomRef = useRef<boolean>(true);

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
    const prevCount = prevMsgCountRef.current;
    const nextCount = messages.length;
    prevMsgCountRef.current = nextCount;
    const latest = nextCount > 0 ? messages[nextCount - 1] : null;
    const isOwnLatest = Boolean(latest && latest.sender === 'student');

    if (nextCount > prevCount) {
      if (isAtBottomRef.current || isOwnLatest) {
        scrollToBottom('smooth');
      } else {
        const delta = computeUnseenDelta(prevCount, nextCount, false, false);
        if (delta > 0) setUnseenCount((prev) => prev + delta);
      }
    } else if (busy && mode !== 'quiz' && isAtBottomRef.current) {
      scrollToBottom('smooth');
    }
  }, [messages, busy, mode, scrollToBottom]);

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  if (workspaceLoading && !course) {
    return <PracticePageSkeleton label={t('states.loading.practice')} />;
  }
  if (!course) {
    return (
      <div className={embedded ? 'p-5' : 'max-w-3xl mx-auto px-5 sm:px-8 py-8'}>
        <EmptyState
          compact={embedded}
          icon={BookOpen}
          title={t('practice.empty.title')}
          description={t('practice.empty.description')}
        />
      </div>
    );
  }

  const limits = course.studentAILimits;
  const limitReached = limits.usedToday >= limits.dailyMessageLimit;

  const callStudentAI = async (
    apiMode: 'assistant' | 'practice_hint' | 'answer_check' | 'conversation' | 'speaking' | 'generate_quiz',
    promptText: string
  ) => {
    if (!limits.enabled) {
      pushToast(t('practice.toast.paused'), 'error');
      return;
    }
    if (limitReached) {
      pushToast(
        t('practice.toast.limitReached', { limit: limits.dailyMessageLimit, code: course.code }),
        'error'
      );
      return;
    }
    if (!promptText.trim()) return;

    setBusy(true);
    if (apiMode !== 'generate_quiz') {
      setMessages((prev) => [...prev, { id: `s-${Date.now()}`, sender: 'student', text: promptText }]);
    }

    try {
      const data = unwrapResult(
        await api.ai.studentHelp(
          {
            mode: apiMode,
            courseId: course.id,
            prompt: promptText,
            language: authUser?.language ?? 'id',
            hintsOnly: limits.hintsOnly,
          },
          generateRequestId()
        )
      );

      if (apiMode === 'generate_quiz') {
        const parsed = JSON.parse(data.output) as {
          title: string;
          questions: GeneratedQuizQuestion[];
        };
        setQuizTitle(parsed.title || t('practice.quiz.defaultTitle', { code: course.code }));
        setQuizQuestions(parsed.questions ?? []);
        setQuizSources(data.sources ?? []);
        setQuizAnswers({});
        setQuizChecked(false);
      } else {
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, sender: 'ai', text: data.output, sources: data.sources },
        ]);
      }
      incrementStudentAIUsage(course.id, data.usedToday);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('practice.toast.requestFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStartSpeechRecognition = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      pushToast(t('practice.toast.speechUnavailable'), 'info');
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      onresult: (ev: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = authUser?.language === 'de' ? 'de-DE' : authUser?.language === 'id' ? 'id-ID' : 'en-US';
    setListening(true);
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  return (
    <div className={embedded ? 'p-5 space-y-4' : 'max-w-5xl mx-auto px-5 sm:px-8 py-8 space-y-6'}>
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        {!embedded && (
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('practice.eyebrow')}
            </p>
            <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
              {t('practice.title')}
            </h1>
          </div>
        )}

        <Select
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          aria-label={t('practice.selectCourseAria')}
          className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
        >
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.title}
            </option>
          ))}
        </Select>
      </header>

      {/* Lecturer Guardrail Status Strip */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-medium text-[var(--text-ink)]">
            {t('practice.rulesLabel', { code: course.code })}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full font-medium ${
              limits.enabled ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]' : 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
            }`}
          >
            {t(limits.enabled ? 'practice.status.enabled' : 'practice.status.paused')}
          </span>
          {limits.hintsOnly && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium">
              {t('practice.hintsOnlyBadge')}
            </span>
          )}
        </div>
        <span className="font-mono text-[var(--text-ink-2)] tabular-nums">
          {t('practice.dailyQuota', { used: limits.usedToday, limit: limits.dailyMessageLimit })}
        </span>
      </div>

      {/* Mode Selector */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'assistant', labelKey: 'practice.mode.assistant', icon: Sparkles },
            { id: 'practice', labelKey: 'practice.mode.practice', icon: HelpCircle },
            { id: 'conversation', labelKey: 'practice.mode.conversation', icon: Languages },
            { id: 'speaking', labelKey: 'practice.mode.speaking', icon: Mic },
            { id: 'quiz', labelKey: 'practice.mode.quiz', icon: ListChecks },
          ] as const
        ).map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`relative overflow-hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                mode === m.id
                  ? 'text-white border-[var(--brand-action)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              {mode === m.id && (
                <SlidingTabIndicator
                  layoutId="practice-mode-tab"
                  className="rounded-lg bg-[var(--brand-action)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <Icon className="w-3.5 h-3.5" />
                {t(m.labelKey)}
              </span>
            </button>
          );
        })}
      </div>

      {/* QUIZ GENERATOR MODE */}
      {mode === 'quiz' ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('practice.quiz.topicPlaceholder', { code: course.code })}
              className="flex-1 px-3.5 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => callStudentAI('generate_quiz', input.trim() || course.title)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {busy ? t('practice.quiz.generating') : t('practice.quiz.generate')}
            </button>
          </div>

          {quizQuestions.length > 0 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-ink)]">{quizTitle}</h2>
                {quizSources.length > 0 && (
                  <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                    {t('aiStudio.sources', { files: quizSources.map((s) => s.fileName).join(', ') })}
                  </p>
                )}
              </div>
              {quizQuestions.map((q, qIdx) => (
                <div key={qIdx} className="p-4 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2.5">
                  <p className="text-sm font-medium text-[var(--text-ink)]">
                    {qIdx + 1}. {q.prompt}
                  </p>
                  {q.promptDe && (
                    <p className="text-xs italic text-[var(--brand-text)] bg-[var(--brand-tint-soft)] px-2.5 py-1 rounded">
                      {t('practice.quiz.dePrefix', { text: q.promptDe })}
                    </p>
                  )}
                  <div className="space-y-1.5">
                    {q.options.map((opt, oIdx) => {
                      const chosen = quizAnswers[qIdx] === oIdx;
                      const isCorrect = quizChecked && oIdx === q.correctIndex;
                      const isWrong = quizChecked && chosen && oIdx !== q.correctIndex;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() => !quizChecked && setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                          className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                            isCorrect
                              ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/50 text-[var(--semantic-success)] font-medium'
                              : isWrong
                              ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/50 text-[var(--semantic-danger)]'
                              : chosen
                              ? 'bg-[var(--brand-tint)] border-[var(--brand-action)] text-[var(--text-ink)] font-medium'
                              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  <AnimatedAccordion open={quizChecked}>
                    <div className="flex items-start gap-2 text-xs text-[var(--semantic-success)] bg-[var(--semantic-success-tint)] p-2.5 rounded-lg border border-[var(--semantic-success)]/30">
                      {quizAnswers[qIdx] === q.correctIndex && (
                        <MilestoneCheckBurst size={16} className="shrink-0 mt-0.5" />
                      )}
                      <p>{q.explanation}</p>
                    </div>
                  </AnimatedAccordion>
                </div>
              ))}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setQuizChecked(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {t('practice.quiz.checkAnswers')}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* INTERACTIVE CHAT / PRACTICE / CONVERSATION / SPEAKING PANEL */
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden flex flex-col">
          <div className="relative">
            <div
              ref={scrollContainerRef}
              onScroll={handleStreamScroll}
              className="p-5 space-y-3 min-h-[300px] max-h-[50vh] overflow-y-auto"
            >
              {messages.length === 0 && !busy ? (
                <div className="py-10 text-center space-y-2">
                  <MessageSquare className="w-6 h-6 text-[var(--text-ink-3)] mx-auto" />
                  <p className="text-sm font-medium text-[var(--text-ink)]">
                    {mode === 'assistant'
                      ? t('practice.emptyChat.assistant', { code: course.code })
                      : mode === 'practice'
                      ? t('practice.emptyChat.practice')
                      : mode === 'conversation'
                      ? t('practice.emptyChat.conversation')
                      : t('practice.emptyChat.speaking')}
                  </p>
                </div>
              ) : (
                <>
                  {messages.map((m) => (
                    <ChatBubbleMotion
                      key={m.id}
                      origin={m.sender === 'student' ? 'own' : 'incoming'}
                      animateOnMount
                      className={`p-3.5 rounded-xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                        m.sender === 'student'
                          ? 'bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25/80 ml-10 text-[var(--text-ink)]'
                          : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] mr-10 text-[var(--text-ink-2)]'
                      }`}
                    >
                      <p>{m.text}</p>
                      {m.sender === 'ai' && m.sources && m.sources.length > 0 && (
                        <p className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-3)]">
                          {t('aiStudio.sources', { files: m.sources.map((s) => s.fileName).join(', ') })}
                        </p>
                      )}
                    </ChatBubbleMotion>
                  ))}
                  <ChatTypingWave open={busy} label={t('chat.aiThinking')} className="mr-10" />
                  <div ref={messagesEndRef} />
                </>
              )}
            </div>

            <ChatJumpToLatestPill
              visible={!isAtBottom && messages.length > 0}
              unseenCount={unseenCount}
              label={t('chat.jumpToLatest')}
              unseenLabel={t('chat.jumpToLatestCount', { count: unseenCount })}
              onClick={() => scrollToBottom('smooth')}
            />
          </div>

          <div className="p-4 border-t border-[var(--border-subtle)] space-y-2.5">
            {mode === 'speaking' && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleStartSpeechRecognition}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                    listening
                      ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)]'
                      : 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25 hover:bg-[var(--brand-tint)]'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  {listening ? t('practice.speaking.listening') : t('practice.speaking.transcribe')}
                </button>
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {t('practice.speaking.hint')}
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    const text = input.trim();
                    if (!text) return;
                    setInput('');
                    callStudentAI(
                      mode === 'practice' ? 'answer_check' : mode,
                      text
                    );
                  }
                }}
                placeholder={
                  mode === 'speaking'
                    ? t('practice.input.speakingPlaceholder')
                    : t('practice.input.defaultPlaceholder')
                }
                className="flex-1 min-w-52 px-3.5 py-2.5 rounded-lg border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              />

              {mode === 'practice' ? (
                <>
                  <button
                    type="button"
                    disabled={busy || !input.trim()}
                    onClick={() => {
                      const text = input.trim();
                      setInput('');
                      callStudentAI('practice_hint', text);
                    }}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--brand-action)]/25 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint)] disabled:opacity-50 whitespace-nowrap"
                  >
                    {t('practice.action.getHint')}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !input.trim()}
                    onClick={() => {
                      const text = input.trim();
                      setInput('');
                      callStudentAI('answer_check', text);
                    }}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
                  >
                    {t('practice.action.checkAnswer')}
                  </button>
                </>
              ) : (
                <motion.button
                  type="button"
                  whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                  transition={IMESSAGE_MICRO_SPRING}
                  disabled={busy || !input.trim()}
                  onClick={() => {
                    const text = input.trim();
                    setInput('');
                    callStudentAI(mode, text);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {busy ? t('common.sending') : t('aiStudio.send')}
                </motion.button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
