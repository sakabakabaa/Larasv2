import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  Calendar,
  Check,
  Copy,
  FileText,
  HelpCircle,
  History,
  Languages,
  Layers,
  ListChecks,
  MessageSquare,
  Mic,
  PanelLeft,
  PanelRight,
  PenLine,
  Plus,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wrench,
  Zap,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { api, generateRequestId, unwrapResult } from '../data/api';
import { EmptyState, ForbiddenState, LogoLoader } from './states';
import { useI18n } from '../i18n';
import {
  AnimatedDrawer,
  AnimatedPopover,
  ChatBubbleMotion,
  ChatJumpToLatestPill,
  ChatTypingWave,
  CollapsiblePane,
  IMESSAGE_MICRO_SPRING,
  SlidingTabIndicator,
  StaggerItem,
} from './motion';
import { computeUnseenDelta, isNearScrollBottom } from '../shared/chatMotionHelpers';
import { Select } from './ui/controls';
import { SimpleMarkdown } from './ai/SimpleMarkdown';
import {
  STUDENT_TOOL_LABEL_MAP,
  type QuickPracticeDifficulty,
  type QuickPracticePreset,
  type StudentStudioMode,
  type StudentStudioThreadSummary,
  type StudentStudioTurn,
} from '../shared/studentStudio';
import {
  extractReferencedEntityCards,
  type StudioEntityCardKind,
} from './ai-studio/studioEntityCards';
import {
  extractStudentThreadArtifacts,
  StudentArtifactPane,
  type StudentStudioArtifact,
} from './ai-studio/StudentArtifactPane';

interface StudentModeOption {
  id: StudentStudioMode;
  labelId: string;
  labelEn: string;
  feature: 'assistant' | 'practice';
  icon: React.FC<{ className?: string }>;
}

const STUDENT_MODE_OPTIONS: StudentModeOption[] = [
  { id: 'assistant', labelId: 'Asisten', labelEn: 'Study Help', feature: 'assistant', icon: Sparkles },
  { id: 'hint', labelId: 'Petunjuk', labelEn: 'Hint Coach', feature: 'practice', icon: HelpCircle },
  { id: 'practice', labelId: 'Latihan', labelEn: 'Practice', feature: 'practice', icon: ListChecks },
  { id: 'conversation', labelId: 'Percakapan DE', labelEn: 'DE Chat', feature: 'practice', icon: Languages },
  { id: 'speaking', labelId: 'Bicara', labelEn: 'Speaking', feature: 'practice', icon: Mic },
  { id: 'writing', labelId: 'Menulis', labelEn: 'Writing', feature: 'practice', icon: PenLine },
];

interface StudentStarterItem {
  id: string;
  command: string;
  titleId: string;
  titleEn: string;
  descId: string;
  descEn: string;
  mode: StudentStudioMode;
  promptId: string;
  promptEn: string;
  icon: React.FC<{ className?: string }>;
}

const STUDENT_STARTERS: StudentStarterItem[] = [
  {
    id: 'explain',
    command: '/jelaskan',
    titleId: 'Jelaskan konsep materi',
    titleEn: 'Explain a course concept',
    descId: 'Minta penjelasan sederhana dengan contoh nyata dari berkas kelas',
    descEn: 'Get a clear explanation with examples from your course files',
    mode: 'assistant',
    promptId: 'Jelaskan konsep utama dari materi terbaru di kelas ini dengan bahasa sederhana dan 2 contoh kalimat.',
    promptEn: 'Explain the key concept from our latest course material in simple terms with 2 clear examples.',
    icon: BookOpen,
  },
  {
    id: 'practice',
    command: '/latihan',
    titleId: 'Buat flashcard & kuis interaktif',
    titleEn: 'Create flashcards & practice quiz',
    descId: 'Buka latihan interaktif di panel kanan untuk menguji pemahamanmu',
    descEn: 'Open an interactive drill in the side panel to test yourself',
    mode: 'practice',
    promptId: 'Buatkan latihan interaktif (flashcard kosakata dan 3 soal latihan) dari materi kelas ini.',
    promptEn: 'Create an interactive practice set (vocabulary flashcards and 3 practice questions) from our course material.',
    icon: Layers,
  },
  {
    id: 'hint',
    command: '/petunjuk',
    titleId: 'Minta petunjuk tugas (Socratic)',
    titleEn: 'Get a Socratic hint',
    descId: 'Dapatkan panduan bertahap tanpa membocorkan jawaban akhir',
    descEn: 'Get step-by-step guidance without spoiling the answer',
    mode: 'hint',
    promptId: 'Saya sedang mengerjakan latihan tentang [topik] dan bingung di langkah ini: ',
    promptEn: 'I am working on an exercise about [topic] and I am stuck on this step: ',
    icon: HelpCircle,
  },
  {
    id: 'deadlines',
    command: '/tenggat',
    titleId: 'Cek tenggat & umpan balik saya',
    titleEn: 'Check my deadlines & feedback',
    descId: 'Lihat tugas yang belum dikumpulkan dan rangkuman nilai yang sudah dirilis',
    descEn: 'Review upcoming assignments and your released lecturer feedback',
    mode: 'assistant',
    promptId: 'Periksa daftar tenggat tugas saya yang akan datang serta rangkuman umpan balik yang sudah dirilis di kelas ini.',
    promptEn: 'Check my upcoming deadlines and summarize any released lecturer feedback in this course.',
    icon: Calendar,
  },
  {
    id: 'writing',
    command: '/tulisan',
    titleId: 'Tinjau draf tulisan saya',
    titleEn: 'Review my writing draft',
    descId: 'Dapatkan masukan tata bahasa & kosakata (tanpa menulis ulang teks utuh)',
    descEn: 'Get grammar & vocabulary feedback without rewriting your whole text',
    mode: 'writing',
    promptId: 'Tolong beri masukan tata bahasa dan kosakata untuk draf tulisan saya berikut ini (jangan tulis ulang semuanya):\n\n',
    promptEn: 'Please give grammar and vocabulary feedback on my draft below (do not rewrite the entire text):\n\n',
    icon: PenLine,
  },
  {
    id: 'conversation',
    command: '/dialog',
    titleId: 'Latihan percakapan Bahasa Jerman',
    titleEn: 'German conversation practice',
    descId: 'Ngobrol santai bilingual sesuai level CEFR kamu',
    descEn: 'Friendly bilingual German dialogue matched to your CEFR level',
    mode: 'conversation',
    promptId: 'Ayo latihan percakapan bahasa Jerman singkat tentang topik minggu ini. Mulai dengan 1 pertanyaan sederhana untuk saya.',
    promptEn: 'Let us practice a short German conversation about this week’s topic. Start with 1 simple question for me.',
    icon: Languages,
  },
];

function formatRelativeDate(iso: string, isEn: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return isEn ? 'Just now' : 'Baru saja';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return date.toLocaleDateString(isEn ? 'en-US' : 'id-ID', { month: 'short', day: 'numeric' });
}

export const StudentPracticeView: React.FC<{
  initialCourseId?: string;
  embedded?: boolean;
  contextSeed?: {
    courseId?: string;
    prompt: string;
    mode?: StudentStudioMode;
    nonce: number;
  } | null;
  onConsumeContextSeed?: () => void;
}> = ({ initialCourseId, embedded = false, contextSeed, onConsumeContextSeed }) => {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const { reducedMotion } = useMotionPreference();
  const {
    authUser,
    role,
    courses,
    lessons,
    assignments,
    liveSessions,
    incrementStudentAIUsage,
    navigate,
    pushToast,
    setAssistantOpen,
    workspaceLoading,
  } = useLMS();

  const [courseId, setCourseId] = useState(initialCourseId ?? courses[0]?.id ?? '');
  const [mode, setMode] = useState<StudentStudioMode>('assistant');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Postgres-backed thread state
  const [threads, setThreads] = useState<StudentStudioThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<StudentStudioTurn[]>([]);
  const [historyOpen, setHistoryOpen] = useState(!embedded);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  // Quick Practice (5 AI exercises by subject) state
  const [quickPracticeSets, setQuickPracticeSets] = useState<StudentStudioArtifact[]>([]);
  const [quickPracticeBusy, setQuickPracticeBusy] = useState(false);
  const [quickTopicKey, setQuickTopicKey] = useState<string>('all');
  const [quickPreset, setQuickPreset] = useState<QuickPracticePreset>('mixed');
  const [quickDifficulty, setQuickDifficulty] = useState<QuickPracticeDifficulty>('auto');
  const [quickBarOpen, setQuickBarOpen] = useState(false);

  // Artifact pane state
  const [artifactOpen, setArtifactOpen] = useState(false);
  const [artifactWide, setArtifactWide] = useState(false);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [isXlViewport, setIsXlViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );

  // Slash command menu
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);

  // Smart scroll + AbortController
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const isAtBottomRef = useRef<boolean>(true);
  const prevArtifactIdsRef = useRef<string[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const onChange = () => setIsXlViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!courseId && courses[0]?.id) {
      setCourseId(courses[0].id);
    }
  }, [courseId, courses]);

  const lastSeedNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!contextSeed || contextSeed.nonce === lastSeedNonceRef.current) return;
    lastSeedNonceRef.current = contextSeed.nonce;
    if (contextSeed.courseId && courses.some((c) => c.id === contextSeed.courseId)) {
      setCourseId(contextSeed.courseId);
    }
    if (contextSeed.mode) {
      setMode(contextSeed.mode);
    }
    setInput(contextSeed.prompt);
    onConsumeContextSeed?.();
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, [contextSeed, courses, onConsumeContextSeed]);

  const course = courses.find((c) => c.id === courseId) ?? courses[0];

  const allowedFeatures = useMemo(
    () => course?.studentAILimits?.allowedFeatures ?? ['assistant', 'practice'],
    [course]
  );

  const visibleModes = useMemo(
    () => STUDENT_MODE_OPTIONS.filter((m) => allowedFeatures.includes(m.feature)),
    [allowedFeatures]
  );

  useEffect(() => {
    if (visibleModes.length > 0 && !visibleModes.some((m) => m.id === mode)) {
      setMode(visibleModes[0].id);
    }
  }, [visibleModes, mode]);

  // Load Postgres study threads when course changes
  const loadThreads = useCallback(
    async (targetCourseId: string) => {
      if (!targetCourseId) return;
      setThreadsLoading(true);
      try {
        const data = unwrapResult(await api.ai.listStudentThreads(targetCourseId));
        setThreads(data.threads);
        if (data.threads.length > 0) {
          const first = data.threads[0];
          setActiveThreadId(first.id);
          const detail = unwrapResult(await api.ai.getStudentThread(first.id));
          setMessages(detail.thread.messages);
          setMode(detail.thread.mode);
        } else {
          setActiveThreadId(null);
          setMessages([]);
        }
      } catch {
        setThreads([]);
        setActiveThreadId(null);
        setMessages([]);
      } finally {
        setThreadsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (course?.id && role !== 'admin') {
      void loadThreads(course.id);
    }
  }, [course?.id, role, loadThreads]);

  const handleSelectThread = async (threadId: string) => {
    if (threadId === activeThreadId) {
      setMobileHistoryOpen(false);
      return;
    }
    setActiveThreadId(threadId);
    setMobileHistoryOpen(false);
    setArtifactOpen(false);
    setActiveArtifactId(null);
    try {
      const detail = unwrapResult(await api.ai.getStudentThread(threadId));
      setMessages(detail.thread.messages);
      setMode(detail.thread.mode);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load study session.', 'error');
    }
  };

  const handleNewThread = () => {
    setActiveThreadId(null);
    setMessages([]);
    setArtifactOpen(false);
    setActiveArtifactId(null);
    setMobileHistoryOpen(false);
    textareaRef.current?.focus();
  };

  const handleDeleteThread = async (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      unwrapResult(await api.ai.deleteStudentThread(threadId, generateRequestId()));
      setThreads((prev) => prev.filter((item) => item.id !== threadId));
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
        setMessages([]);
        setArtifactOpen(false);
        setActiveArtifactId(null);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to delete session.', 'error');
    }
  };

  // Reset course-scoped Quick Practice sets when switching courses
  useEffect(() => {
    setQuickPracticeSets([]);
    setQuickTopicKey('all');
  }, [course?.id]);

  const courseTopicOptions = useMemo(() => {
    if (!course) return [] as Array<{ key: string; label: string; week?: number; topic?: string }>;
    const opts: Array<{ key: string; label: string; week?: number; topic?: string }> = [
      {
        key: 'all',
        label: isEn ? `All ${course.code} topics` : `Semua topik ${course.code}`,
      },
    ];
    const seenWeeks = new Set<number>();
    for (const sec of course.sections ?? []) {
      if (!sec.title?.trim() || seenWeeks.has(sec.week)) continue;
      seenWeeks.add(sec.week);
      opts.push({
        key: `w:${sec.week}`,
        label: `${isEn ? 'Week' : 'Minggu'} ${sec.week} · ${sec.title}`,
        week: sec.week,
        topic: sec.title,
      });
    }
    const courseLessons = lessons.filter((l) => l.courseId === course.id);
    for (const les of courseLessons) {
      if (seenWeeks.has(les.week)) continue;
      seenWeeks.add(les.week);
      opts.push({
        key: `w:${les.week}`,
        label: `${isEn ? 'Week' : 'Minggu'} ${les.week} · ${les.topic || les.title}`,
        week: les.week,
        topic: les.topic || les.title,
      });
    }
    return opts;
  }, [course, lessons, isEn]);

  // Extract interactive practice, chart, and SVG artifacts across the thread + Quick Practice sets
  const artifacts = useMemo<StudentStudioArtifact[]>(
    () => [
      ...quickPracticeSets,
      ...(course ? extractStudentThreadArtifacts(messages, course.id) : []),
    ],
    [quickPracticeSets, messages, course]
  );

  useEffect(() => {
    const prevIds = prevArtifactIdsRef.current;
    const nextIds = artifacts.map((a) => a.id);
    prevArtifactIdsRef.current = nextIds;

    if (nextIds.length === 0) {
      setActiveArtifactId(null);
      setArtifactOpen(false);
      return;
    }

    const newlyAdded = nextIds.filter((id) => !prevIds.includes(id));
    if (newlyAdded.length > 0 && prevIds.length > 0) {
      setActiveArtifactId(newlyAdded[newlyAdded.length - 1]);
      setArtifactOpen(true);
    } else if (!activeArtifactId || !nextIds.includes(activeArtifactId)) {
      setActiveArtifactId(nextIds[nextIds.length - 1]);
    }
  }, [artifacts, activeArtifactId]);

  const activeArtifact = useMemo(
    () => artifacts.find((a) => a.id === activeArtifactId) ?? artifacts[artifacts.length - 1] ?? null,
    [artifacts, activeArtifactId]
  );

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  // Slash command filtering
  const slashQuery = useMemo(() => {
    if (slashDismissed || !input.startsWith('/') || input.includes(' ')) return null;
    return input.slice(1).toLowerCase();
  }, [input, slashDismissed]);

  const matchingStarters = useMemo(() => {
    const allowedSet = new Set(visibleModes.map((m) => m.id));
    const eligible = STUDENT_STARTERS.filter((s) => allowedSet.has(s.mode));
    if (slashQuery === null) return [];
    if (!slashQuery) return eligible;
    return eligible.filter(
      (item) =>
        item.command.toLowerCase().includes(slashQuery) ||
        item.titleEn.toLowerCase().includes(slashQuery) ||
        item.titleId.toLowerCase().includes(slashQuery)
    );
  }, [slashQuery, visibleModes]);

  const slashOpen = matchingStarters.length > 0 && !busy && Boolean(course);

  useEffect(() => {
    setSlashIndex(0);
    if (!input.startsWith('/')) setSlashDismissed(false);
  }, [input]);

  const pasteToComposer = useCallback(
    (prompt: string, targetMode?: StudentStudioMode) => {
      if (targetMode && visibleModes.some((m) => m.id === targetMode)) {
        setMode(targetMode);
      }
      setInput(prompt);
      setSlashDismissed(false);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      });
    },
    [visibleModes]
  );

  // Scroll helpers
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
    if (nearBottom) setUnseenCount(0);
  }, []);

  useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    const nextCount = messages.length;
    prevMsgCountRef.current = nextCount;
    const latest = nextCount > 0 ? messages[nextCount - 1] : null;
    const isOwnLatest = Boolean(latest && latest.role === 'student');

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
  }, [messages, busy, scrollToBottom]);

  // Cancel speech synthesis on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      abortRef.current?.abort();
    };
  }, []);

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && !course) {
    return <LogoLoader label={t('states.loading.practice')} />;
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
  const practiceAllowed = allowedFeatures.includes('practice');

  const handleRunQuickPractice = async (opts?: { fresh?: boolean }) => {
    if (quickPracticeBusy || !course) return;
    if (!limits.enabled) {
      pushToast(t('practice.toast.paused'), 'error');
      return;
    }
    if (!practiceAllowed) {
      pushToast(
        isEn
          ? 'Interactive practice is disabled for this course.'
          : 'Latihan interaktif dinonaktifkan untuk kelas ini.',
        'error'
      );
      return;
    }
    if (opts?.fresh && limitReached) {
      pushToast(
        t('practice.toast.limitReached', { limit: limits.dailyMessageLimit, code: course.code }),
        'error'
      );
      return;
    }

    const selectedOpt = courseTopicOptions.find((o) => o.key === quickTopicKey);
    setQuickPracticeBusy(true);
    try {
      const res = unwrapResult(
        await api.ai.quickPractice(
          {
            courseId: course.id,
            week: selectedOpt?.week,
            topic: selectedOpt?.topic,
            preset: quickPreset,
            difficulty: quickDifficulty,
            language: authUser?.language ?? 'id',
            fresh: Boolean(opts?.fresh),
          },
          generateRequestId()
        )
      );
      if (typeof res.usedToday === 'number') {
        incrementStudentAIUsage(course.id, res.usedToday);
      }
      const newArt: StudentStudioArtifact = {
        id: `quick:${res.artifact.id}`,
        kind: 'practice',
        turnId: 'quick-practice',
        courseId: course.id,
        title: res.artifact.title,
        subtitle: res.cached
          ? `${res.artifact.elements.length} ${isEn ? 'exercises · instant' : 'soal · instan'}`
          : `${res.artifact.elements.length} ${isEn ? 'fresh exercises' : 'soal baru'}`,
        elements: res.artifact.elements,
        activities: res.artifact.activities,
      };
      setQuickPracticeSets((prev) => [newArt, ...prev.slice(0, 7)]);
      setActiveArtifactId(newArt.id);
      setArtifactOpen(true);
      setQuickBarOpen(false);
      pushToast(
        res.cached
          ? isEn
            ? '5 exercises loaded instantly (0 daily quota used).'
            : '5 soal latihan siap instan (tidak mengurangi kuota harian).'
          : isEn
            ? '5 fresh AI exercises ready!'
            : '5 soal latihan AI baru siap dikerjakan!',
        'success'
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to generate practice exercises.'
            : 'Gagal membuat soal latihan.',
        'error'
      );
    } finally {
      setQuickPracticeBusy(false);
    }
  };

  const quickPracticeCard = practiceAllowed ? (
    <div className="rounded-2xl border border-[var(--brand-action)]/25 bg-[var(--bg-surface)] p-4 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-[var(--text-ink)]">
              {isEn ? 'Quick Practice · 5 AI Exercises' : 'Latihan Cepat · 5 Soal AI'}
            </h3>
            <p className="text-[11px] text-[var(--text-ink-3)]">
              {isEn
                ? 'Pick a topic and start practicing immediately — cached sets don’t use your daily limit.'
                : 'Pilih topik lalu mulai langsung — set tersimpan tidak mengurangi kuota harianmu.'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Select
          value={quickTopicKey}
          onChange={(e) => setQuickTopicKey(e.target.value)}
          aria-label={isEn ? 'Select practice topic' : 'Pilih topik latihan'}
          className="px-2.5 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)]"
        >
          {courseTopicOptions.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.label}
            </option>
          ))}
        </Select>

        <Select
          value={quickPreset}
          onChange={(e) => setQuickPreset(e.target.value as QuickPracticePreset)}
          aria-label={isEn ? 'Select exercise format' : 'Pilih format latihan'}
          className="px-2.5 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)]"
        >
          <option value="mixed">
            {isEn ? 'Mixed 5-Exercise Drill' : '5 Latihan Campuran'}
          </option>
          <option value="quiz">
            {isEn ? '5-Question Quiz' : 'Kuis 5 Soal'}
          </option>
          <option value="vocab">
            {isEn ? 'Vocabulary & Matching' : 'Kosakata & Pasangan'}
          </option>
          <option value="grammar">
            {isEn ? 'Grammar & Gap-Fill' : 'Tata Bahasa & Isian'}
          </option>
        </Select>

        <Select
          value={quickDifficulty}
          onChange={(e) => setQuickDifficulty(e.target.value as QuickPracticeDifficulty)}
          aria-label={isEn ? 'Select difficulty' : 'Pilih tingkat kesulitan'}
          className="px-2.5 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)]"
        >
          <option value="auto">{isEn ? 'Auto (My CEFR)' : 'Otomatis (CEFR)'}</option>
          <option value="easy">{isEn ? 'Easy · Basics' : 'Mudah · Dasar'}</option>
          <option value="medium">{isEn ? 'Medium · Class Level' : 'Sedang · Standar Kelas'}</option>
          <option value="challenge">{isEn ? 'Exam-Ready · Hard' : 'Siap Ujian · Menantang'}</option>
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          disabled={quickPracticeBusy || !limits.enabled}
          onClick={() => void handleRunQuickPractice({ fresh: false })}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] disabled:opacity-50 transition-colors"
        >
          {quickPracticeBusy ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Zap className="w-3.5 h-3.5" />
          )}
          <span>
            {quickPracticeBusy
              ? isEn
                ? 'Preparing 5 exercises…'
                : 'Menyiapkan 5 soal…'
              : isEn
                ? 'Start 5 Exercises'
                : 'Mulai 5 Soal'}
          </span>
        </button>

        <button
          type="button"
          disabled={quickPracticeBusy || !limits.enabled || limitReached}
          onClick={() => void handleRunQuickPractice({ fresh: true })}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${quickPracticeBusy ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'Generate Fresh Set' : 'Buat Set Baru'}</span>
        </button>
      </div>
    </div>
  ) : null;

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busy) return;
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

    setInput('');
    setBusy(true);
    const optimisticId = `tmp-${Date.now()}`;
    const optimisticTurn: StudentStudioTurn = {
      id: optimisticId,
      threadId: activeThreadId ?? 'pending',
      role: 'student',
      mode,
      text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticTurn]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const data = unwrapResult(
        await api.ai.studentStudioChat(
          {
            ...(activeThreadId ? { threadId: activeThreadId } : {}),
            courseId: course.id,
            message: text,
            mode,
            language: authUser?.language ?? 'id',
          },
          generateRequestId(),
          controller.signal
        )
      );

      setActiveThreadId(data.thread.id);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        data.userMessage,
        data.aiMessage,
      ]);
      setThreads((prev) => {
        const rest = prev.filter((item) => item.id !== data.thread.id);
        return [data.thread, ...rest];
      });
      if (typeof data.usedToday === 'number') {
        incrementStudentAIUsage(course.id, data.usedToday);
      }
      if ((data.aiMessage.practiceArtifacts ?? []).length > 0) {
        const firstPa = data.aiMessage.practiceArtifacts![0];
        setActiveArtifactId(`${data.aiMessage.id}:practice:${firstPa.id}`);
        setArtifactOpen(true);
      }
    } catch (err) {
      if ((err as { code?: string })?.code === 'ABORTED') {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        return;
      }
      const errMsg = err instanceof Error ? err.message : t('practice.toast.requestFailed');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          threadId: activeThreadId ?? 'pending',
          role: 'ai',
          mode,
          text: errMsg,
          createdAt: new Date().toISOString(),
          isError: true,
        },
      ]);
      pushToast(errMsg, 'error');
    } finally {
      abortRef.current = null;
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
    rec.lang =
      mode === 'conversation' || mode === 'speaking'
        ? 'de-DE'
        : authUser?.language === 'de'
          ? 'de-DE'
          : authUser?.language === 'id'
            ? 'id-ID'
            : 'en-US';
    setListening(true);
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleSpeakText = (turnId: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingTurnId === turnId) {
      window.speechSynthesis.cancel();
      setSpeakingTurnId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleaned = text.replace(/```[\s\S]*?```/g, ' ').replace(/[*_#`>]/g, ' ').slice(0, 600);
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = mode === 'conversation' || mode === 'speaking' ? 'de-DE' : isEn ? 'en-US' : 'id-ID';
    utter.rate = 0.95;
    utter.onend = () => setSpeakingTurnId(null);
    utter.onerror = () => setSpeakingTurnId(null);
    setSpeakingTurnId(turnId);
    window.speechSynthesis.speak(utter);
  };

  const handleCopy = async (turnId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(turnId);
      setTimeout(() => setCopiedId((prev) => (prev === turnId ? null : prev)), 1800);
    } catch {
      // ignore
    }
  };

  const handleOpenMarkdownArtifact = (turnId: string, kind: 'chart' | 'svg', raw: string) => {
    const matched = artifacts.find(
      (a) => a.turnId === turnId && a.kind === kind && a.raw === raw.trim()
    );
    if (matched) {
      setActiveArtifactId(matched.id);
      setArtifactOpen(true);
    }
  };

  const handleNavigateEntity = (route: Parameters<typeof navigate>[0]) => {
    if (embedded) setAssistantOpen(false);
    navigate(route);
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % matchingStarters.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + matchingStarters.length) % matchingStarters.length);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const item = matchingStarters[slashIndex] ?? matchingStarters[0];
        if (item) pasteToComposer(isEn ? item.promptEn : item.promptId, item.mode);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashDismissed(true);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const threadSidebarContent = (
    <div className="h-full flex flex-col bg-[var(--bg-surface)]">
      <div className="px-3.5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[var(--text-ink)]">
          {isEn ? 'Study Sessions' : 'Riwayat Belajar'}
        </span>
        <button
          type="button"
          onClick={handleNewThread}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold hover:opacity-90"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isEn ? 'New' : 'Baru'}</span>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {threadsLoading ? (
          <p className="text-xs text-[var(--text-ink-3)] px-2.5 py-4 text-center">
            {isEn ? 'Loading sessions…' : 'Memuat riwayat…'}
          </p>
        ) : threads.length === 0 ? (
          <p className="text-xs text-[var(--text-ink-3)] px-3 py-6 text-center leading-relaxed">
            {isEn
              ? 'Your study chats for this course will be saved here automatically.'
              : 'Percakapan belajarmu di kelas ini akan tersimpan otomatis di sini.'}
          </p>
        ) : (
          threads.map((item) => {
            const active = item.id === activeThreadId;
            return (
              <div
                key={item.id}
                onClick={() => void handleSelectThread(item.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleSelectThread(item.id);
                  }
                }}
                className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                    : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs truncate">{item.title}</p>
                  <p className="text-[10px] text-[var(--text-ink-3)] font-normal mt-0.5">
                    {formatRelativeDate(item.updatedAt, isEn)}
                    {item.messageCount > 0 ? ` · ${item.messageCount}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => void handleDeleteThread(item.id, e)}
                  aria-label={isEn ? 'Delete session' : 'Hapus sesi'}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--bg-surface)] transition-all shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  const visibleStarters = useMemo(() => {
    const allowedSet = new Set(visibleModes.map((m) => m.id));
    return STUDENT_STARTERS.filter((s) => allowedSet.has(s.mode)).slice(0, 4);
  }, [visibleModes]);

  const showDesktopArtifactSplit = !embedded && isXlViewport && artifactOpen && Boolean(activeArtifact);
  const showDrawerArtifact = (embedded || !isXlViewport) && artifactOpen && Boolean(activeArtifact);

  return (
    <div
      className={
        embedded
          ? 'h-full flex flex-col bg-[var(--bg-canvas)] overflow-hidden'
          : 'h-[calc(100vh-3.5rem)] flex flex-col bg-[var(--bg-canvas)] overflow-hidden'
      }
    >
      {/* Top Studio Header Bar */}
      <div className="shrink-0 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() =>
              embedded || !isXlViewport
                ? setMobileHistoryOpen(true)
                : setHistoryOpen((v) => !v)
            }
            aria-label={isEn ? 'Toggle study history' : 'Tampilkan riwayat belajar'}
            title={isEn ? 'Study history' : 'Riwayat belajar'}
            className="w-8 h-8 rounded-xl inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
          >
            {embedded || !isXlViewport ? (
              <History className="w-4 h-4" />
            ) : (
              <PanelLeft className="w-4 h-4" />
            )}
          </button>

          <Select
            value={course.id}
            onChange={(e) => setCourseId(e.target.value)}
            aria-label={t('practice.selectCourseAria')}
            className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink)] max-w-[220px] sm:max-w-[280px]"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </Select>

          <button
            type="button"
            onClick={handleNewThread}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isEn ? 'New chat' : 'Sesi baru'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {limits.hintsOnly && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-medium">
              <ShieldCheck className="w-3 h-3" />
              <span>{t('practice.hintsOnlyBadge')}</span>
            </span>
          )}
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-mono-tabular font-medium ${
              !limits.enabled || limitReached
                ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
            }`}
          >
            {limits.enabled
              ? `${limits.usedToday}/${limits.dailyMessageLimit}`
              : t('practice.status.paused')}
          </span>

          {practiceAllowed && (
            <button
              type="button"
              disabled={!limits.enabled}
              onClick={() => setQuickBarOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
                quickBarOpen
                  ? 'bg-[var(--brand-action)] text-white'
                  : 'bg-[var(--brand-tint)] text-[var(--brand-text)] hover:opacity-90'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isEn ? '5 Exercises' : '5 Soal Latihan'}
              </span>
            </button>
          )}

          {artifacts.length > 0 && (
            <button
              type="button"
              onClick={() => setArtifactOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                artifactOpen
                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isEn ? 'Practice & Visuals' : 'Latihan & Visual'}
              </span>
              <span className="px-1.5 rounded-full bg-[var(--brand-action)] text-white text-[10px] font-mono-tabular">
                {artifacts.length}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Split */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Collapsible Thread History (Desktop full page) */}
        {!embedded && isXlViewport && (
          <CollapsiblePane
            open={historyOpen}
            side="left"
            className="h-full border-r border-[var(--border-subtle)] shrink-0"
            innerClassName="w-64 h-full"
          >
            {threadSidebarContent}
          </CollapsiblePane>
        )}

        {/* Center Chat Canvas */}
        <div className="flex-1 min-w-0 h-full flex flex-col relative">
          {/* Mode Strip */}
          <div className="shrink-0 px-3 sm:px-6 pt-2.5 pb-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {visibleModes.map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`relative overflow-hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-white border-[var(--brand-action)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  {active && (
                    <SlidingTabIndicator
                      layoutId={embedded ? 'student-mode-tab-embedded' : 'student-mode-tab'}
                      className="rounded-xl bg-[var(--brand-action)]"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5" />
                    {isEn ? m.labelEn : m.labelId}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Quick Practice Drawer Bar (when toggled during active chat) */}
          {quickBarOpen && messages.length > 0 && quickPracticeCard && (
            <div className="shrink-0 px-3 sm:px-6 pt-2 pb-1">
              <div className="max-w-3xl mx-auto w-full">{quickPracticeCard}</div>
            </div>
          )}

          {/* Conversation Stream */}
          <div
            ref={scrollContainerRef}
            onScroll={handleStreamScroll}
            className="flex-1 overflow-y-auto px-3 sm:px-6 py-4"
          >
            <div className="max-w-3xl mx-auto w-full">
              {messages.length === 0 && !busy ? (
                <div className="py-6 sm:py-10 space-y-6">
                  <div className="text-center space-y-2">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center mx-auto">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--text-ink)]">
                      {isEn
                        ? `Study Studio · ${course.code}`
                        : `Ruang Belajar AI · ${course.code}`}
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--text-ink-3)] max-w-md mx-auto">
                      {isEn
                        ? 'Ask about lessons, practice with interactive flashcards and quizzes, or get Socratic hints — all saved per course.'
                        : 'Tanya materi kuliah, berlatih dengan flashcard & kuis interaktif, atau minta petunjuk bertahap — semuanya tersimpan per kelas.'}
                    </p>
                  </div>

                  {quickPracticeCard}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {visibleStarters.map((card, idx) => {
                      const Icon = card.icon;
                      return (
                        <StaggerItem key={card.id} index={idx}>
                          <button
                            type="button"
                            disabled={!limits.enabled}
                            onClick={() =>
                              pasteToComposer(isEn ? card.promptEn : card.promptId, card.mode)
                            }
                            className="w-full h-full text-left p-3.5 rounded-2xl bg-[var(--bg-surface)] shadow-xs hover:ring-1 hover:ring-[var(--brand-action)]/40 hover:-translate-y-0.5 transition-all space-y-1 disabled:opacity-50"
                          >
                            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)]">
                              <Icon className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
                              <span>{isEn ? card.titleEn : card.titleId}</span>
                            </div>
                            <p className="text-[11.5px] text-[var(--text-ink-3)] leading-relaxed">
                              {isEn ? card.descEn : card.descId}
                            </p>
                          </button>
                        </StaggerItem>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-4 pb-3">
                  {messages.map((turn, idx) => {
                    const isStudent = turn.role === 'student';
                    const animateIn = idx >= messages.length - 2;

                    const entityCards =
                      !isStudent && !turn.isError
                        ? extractReferencedEntityCards({
                            text: turn.text,
                            activeCourseId: course.id,
                            courses,
                            assignments: assignments.filter((a) => a.published),
                            lessons,
                            liveSessions: liveSessions.filter(
                              (ls) => ls.status !== 'draft' && ls.status !== 'cancelled'
                            ),
                          })
                        : [];

                    const iconForKind: Record<StudioEntityCardKind, React.FC<{ className?: string }>> = {
                      course: BookOpen,
                      assignment: FileText,
                      lesson: Layers,
                      live_session: Radio,
                    };

                    return (
                      <ChatBubbleMotion
                        key={turn.id}
                        origin={isStudent ? 'own' : 'incoming'}
                        animateOnMount={animateIn}
                        className={`flex ${isStudent ? 'justify-end' : 'justify-start'}`}
                      >
                        {isStudent ? (
                          <div className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 bg-[var(--brand-action)] text-white text-xs sm:text-sm leading-relaxed whitespace-pre-wrap shadow-xs">
                            {turn.text}
                          </div>
                        ) : (
                          <div className="w-full max-w-[94%] space-y-2">
                            <div className="flex items-start gap-2.5">
                              <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0 mt-0.5">
                                <Sparkles className="w-3.5 h-3.5" />
                              </span>
                              <div className="flex-1 min-w-0 space-y-2">
                                {((turn.toolsUsed && turn.toolsUsed.length > 0) ||
                                  turn.socraticGuardActive) && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {turn.socraticGuardActive && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-[10px] font-semibold">
                                        <ShieldCheck className="w-2.5 h-2.5" />
                                        {isEn ? 'Socratic Coach' : 'Mode Petunjuk'}
                                      </span>
                                    )}
                                    {(turn.toolsUsed ?? []).map((toolName) => (
                                      <span
                                        key={toolName}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[10px] font-medium text-[var(--text-ink-3)]"
                                      >
                                        <Wrench className="w-2.5 h-2.5" />
                                        {STUDENT_TOOL_LABEL_MAP[toolName]?.[isEn ? 'en' : 'id'] ??
                                          toolName}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                <div
                                  className={`rounded-2xl rounded-tl-md px-4 py-3 ${
                                    turn.isError
                                      ? 'bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-[var(--semantic-danger)]'
                                      : 'bg-[var(--bg-surface)] shadow-xs'
                                  }`}
                                >
                                  {turn.isError ? (
                                    <p className="text-xs sm:text-sm">{turn.text}</p>
                                  ) : (
                                    <SimpleMarkdown
                                      content={turn.text}
                                      onOpenArtifact={(art) =>
                                        handleOpenMarkdownArtifact(turn.id, art.kind, art.raw)
                                      }
                                    />
                                  )}
                                </div>

                                {/* Interactive Practice Artifact Launch Cards */}
                                {(turn.practiceArtifacts ?? []).length > 0 && (
                                  <div className="space-y-1.5">
                                    {turn.practiceArtifacts!.map((pa) => {
                                      const artId = `${turn.id}:practice:${pa.id}`;
                                      return (
                                        <button
                                          key={pa.id}
                                          type="button"
                                          onClick={() => {
                                            setActiveArtifactId(artId);
                                            setArtifactOpen(true);
                                          }}
                                          className="w-full text-left rounded-xl border border-[var(--brand-action)]/35 bg-[var(--brand-tint-soft)] hover:bg-[var(--brand-tint)]/70 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
                                        >
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <span className="w-8 h-8 rounded-lg bg-[var(--brand-action)] text-white inline-flex items-center justify-center shrink-0">
                                              <Layers className="w-4 h-4" />
                                            </span>
                                            <div className="min-w-0">
                                              <p className="text-xs font-bold text-[var(--text-ink)] truncate">
                                                {pa.title}
                                              </p>
                                              <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                                                {pa.elements.length}{' '}
                                                {isEn ? 'interactive cards' : 'blok interaktif'}
                                                {pa.subtitle ? ` · ${pa.subtitle}` : ''}
                                              </p>
                                            </div>
                                          </div>
                                          <span className="text-[11px] font-semibold text-[var(--brand-text)] shrink-0 inline-flex items-center gap-1">
                                            {isEn ? 'Practice' : 'Mulai'}
                                            <ArrowUpRight className="w-3.5 h-3.5" />
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Clickable Entity Cards */}
                                {entityCards.length > 0 && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                                    {entityCards.map((card) => {
                                      const CardIcon = iconForKind[card.kind];
                                      return (
                                        <button
                                          key={`${card.kind}:${card.id}`}
                                          type="button"
                                          onClick={() => handleNavigateEntity(card.route)}
                                          className="group text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-action)]/45 px-3 py-2 flex items-center justify-between gap-2 transition-all"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
                                              <CardIcon className="w-3.5 h-3.5" />
                                            </span>
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1.5">
                                                {card.badge && (
                                                  <span className="text-[10px] font-mono-tabular font-semibold text-[var(--brand-text)] shrink-0">
                                                    {card.badge}
                                                  </span>
                                                )}
                                                <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                                                  {card.title}
                                                </p>
                                              </div>
                                              <p className="text-[10.5px] text-[var(--text-ink-3)] truncate">
                                                {card.subtitle}
                                              </p>
                                            </div>
                                          </div>
                                          <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-ink-3)] group-hover:text-[var(--brand-text)] shrink-0" />
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Bubble Action Footer */}
                                {!turn.isError && (
                                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-ink-3)]">
                                    <button
                                      type="button"
                                      onClick={() => void handleCopy(turn.id, turn.text)}
                                      className="inline-flex items-center gap-1 hover:text-[var(--text-ink)]"
                                    >
                                      {copiedId === turn.id ? (
                                        <>
                                          <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                                          <span>{isEn ? 'Copied' : 'Disalin'}</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" />
                                          <span>{isEn ? 'Copy' : 'Salin'}</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSpeakText(turn.id, turn.text)}
                                      className={`inline-flex items-center gap-1 hover:text-[var(--text-ink)] ${
                                        speakingTurnId === turn.id ? 'text-[var(--brand-text)] font-semibold' : ''
                                      }`}
                                    >
                                      <Volume2 className="w-3 h-3" />
                                      <span>
                                        {speakingTurnId === turn.id
                                          ? isEn
                                            ? 'Stop'
                                            : 'Berhenti'
                                          : isEn
                                            ? 'Listen'
                                            : 'Dengarkan'}
                                      </span>
                                    </button>
                                    {turn.sources && turn.sources.length > 0 && (
                                      <span className="truncate max-w-[260px]">
                                        {t('aiStudio.sources', {
                                          files: turn.sources.map((s) => s.fileName).join(', '),
                                        })}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </ChatBubbleMotion>
                    );
                  })}

                  {busy && (
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                        <Sparkles className="w-3.5 h-3.5" />
                      </span>
                      <div className="px-4 py-2.5 rounded-2xl bg-[var(--bg-surface)] shadow-xs inline-flex items-center gap-2 text-xs text-[var(--text-ink-3)]">
                        <ChatTypingWave open={busy} />
                        <span>{t('chat.aiThinking')}</span>
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>
          </div>

          <ChatJumpToLatestPill
            visible={!isAtBottom && messages.length > 0}
            unseenCount={unseenCount}
            label={t('chat.jumpToLatest')}
            unseenLabel={t('chat.jumpToLatestCount', { count: unseenCount })}
            onClick={() => scrollToBottom('smooth')}
          />

          {/* Docked Floating Composer */}
          <div className="shrink-0 px-3 sm:px-6 pb-3.5 pt-2 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)] to-transparent">
            <div className="max-w-3xl mx-auto w-full relative">
              {/* Slash Command Popover */}
              <AnimatedPopover
                open={slashOpen}
                placement="top-left"
                role="listbox"
                className="absolute bottom-full left-0 right-0 mb-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl p-1.5 z-30 space-y-0.5"
              >
                <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {isEn
                    ? 'Study commands · pastes to composer (↑↓ Enter)'
                    : 'Perintah belajar · tempel ke input (↑↓ Enter)'}
                </p>
                {matchingStarters.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === slashIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setSlashIndex(idx)}
                      onClick={() =>
                        pasteToComposer(isEn ? item.promptEn : item.promptId, item.mode)
                      }
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                        active
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                          : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono-tabular font-semibold">
                            {item.command}
                          </span>
                          <span className="text-xs font-semibold truncate">
                            {isEn ? item.titleEn : item.titleId}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                          {isEn ? item.descEn : item.descId}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </AnimatedPopover>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm px-3.5 pt-2.5 pb-2 focus-within:border-[var(--brand-action)] focus-within:ring-2 focus-within:ring-[var(--brand-action)]/15 transition-all">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  disabled={busy || !limits.enabled || limitReached}
                  placeholder={
                    !limits.enabled
                      ? t('practice.status.paused')
                      : mode === 'speaking'
                        ? t('practice.input.speakingPlaceholder')
                        : isEn
                          ? `Ask or type / for study templates in ${course.code}…`
                          : `Tanya atau ketik / untuk template belajar di ${course.code}…`
                  }
                  className="w-full resize-none bg-transparent text-xs sm:text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none py-1 max-h-36"
                />

                <div className="flex items-center justify-between gap-2 pt-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleStartSpeechRecognition}
                      disabled={busy || !limits.enabled}
                      title={t('practice.speaking.transcribe')}
                      className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-xs font-medium transition-colors ${
                        listening
                          ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)]'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {listening
                          ? t('practice.speaking.listening')
                          : isEn
                            ? 'Speak'
                            : 'Suara'}
                      </span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="hidden md:inline text-[10px] text-[var(--text-ink-3)]">
                      {isEn ? '/ templates · Enter to send' : '/ template · Enter kirim'}
                    </span>
                    {busy ? (
                      <motion.button
                        type="button"
                        whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                        transition={IMESSAGE_MICRO_SPRING}
                        onClick={handleStop}
                        aria-label={isEn ? 'Stop' : 'Hentikan'}
                        className="w-8 h-8 rounded-xl bg-[var(--text-ink)] text-[var(--bg-surface)] inline-flex items-center justify-center shrink-0"
                      >
                        <Square className="w-3 h-3 fill-current" />
                      </motion.button>
                    ) : (
                      <motion.button
                        type="button"
                        whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                        transition={IMESSAGE_MICRO_SPRING}
                        disabled={!input.trim() || !limits.enabled || limitReached}
                        onClick={() => void handleSend()}
                        aria-label={t('aiStudio.send')}
                        className="btn-brand w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 disabled:opacity-45"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </motion.button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Collapsible Artifact Pane (Desktop >= xl) */}
        {!embedded && isXlViewport && (
          <CollapsiblePane
            open={showDesktopArtifactSplit}
            side="right"
            className="h-full border-l border-[var(--border-subtle)] shrink-0"
            innerClassName={artifactWide ? 'w-[620px] h-full' : 'w-[450px] h-full'}
          >
            {activeArtifact && (
              <StudentArtifactPane
                artifacts={artifacts}
                activeArtifact={activeArtifact}
                onSelectArtifact={setActiveArtifactId}
                onClose={() => setArtifactOpen(false)}
                wide={artifactWide}
                onToggleWide={() => setArtifactWide((w) => !w)}
                onAskFollowUp={(prompt) => pasteToComposer(prompt)}
                onGenerateFreshPractice={
                  practiceAllowed ? () => void handleRunQuickPractice({ fresh: true }) : undefined
                }
                freshPracticeBusy={quickPracticeBusy}
              />
            )}
          </CollapsiblePane>
        )}
      </div>

      {/* Mobile / Embedded Thread History Drawer */}
      <AnimatedDrawer
        open={mobileHistoryOpen}
        side="left"
        onClose={() => setMobileHistoryOpen(false)}
        ariaLabel={isEn ? 'Study sessions' : 'Riwayat belajar'}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="w-72 max-w-[85vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        {threadSidebarContent}
      </AnimatedDrawer>

      {/* Mobile / Embedded Interactive Artifact Drawer */}
      <AnimatedDrawer
        open={showDrawerArtifact}
        side="right"
        onClose={() => setArtifactOpen(false)}
        ariaLabel={isEn ? 'Interactive Practice & Visuals' : 'Latihan Interaktif & Visual'}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="w-full max-w-xl h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        {activeArtifact && (
          <StudentArtifactPane
            artifacts={artifacts}
            activeArtifact={activeArtifact}
            onSelectArtifact={setActiveArtifactId}
            onClose={() => setArtifactOpen(false)}
            wide={false}
            onToggleWide={() => {}}
            showWidthToggle={false}
            onAskFollowUp={(prompt) => {
              setArtifactOpen(false);
              pasteToComposer(prompt);
            }}
            onGenerateFreshPractice={
              practiceAllowed ? () => void handleRunQuickPractice({ fresh: true }) : undefined
            }
            freshPracticeBusy={quickPracticeBusy}
          />
        )}
      </AnimatedDrawer>
    </div>
  );
};
