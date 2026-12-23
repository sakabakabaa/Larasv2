import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Blocks,
  BookOpen,
  CalendarPlus,
  Check,
  ChevronDown,
  Copy,
  FilePlus2,
  FileText,
  FileUp,
  Layers,
  MessageSquare,
  Paperclip,
  Pencil,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { Assignment, Course, CourseFile, Lesson, LiveClassSession } from '../../types/lms';
import type { ActiveRoute } from '../../shared/navigation';
import {
  MAX_ATTACHED_TABLE_COLUMNS,
  MAX_ATTACHED_TABLE_ROWS,
  type AttachedScoreTable,
  type ExecutedLecturerActionResult,
  type LecturerActionPayload,
  type LecturerAssistantAttachmentInput,
  type LecturerAssistantToolAction,
} from '../../shared/lecturerAssistant';
import {
  AnimatedPopover,
  ChatBubbleMotion,
  ChatJumpToLatestPill,
  ChatTypingWave,
  CRISP_SPRING,
  IMESSAGE_MICRO_SPRING,
  StaggerItem,
} from '../motion';
import { isNearScrollBottom } from '../../shared/chatMotionHelpers';
import { useMotionPreference } from '../../context/MotionContext';
import { SimpleMarkdown } from '../ai/SimpleMarkdown';
import {
  LecturerActionCard,
  type VisualPreviewDrawerRequest,
} from '../ai/LecturerActionCard';
import { useI18n } from '../../i18n';
import { TOOL_LABEL_MAP, type StudioChatTurn } from './studioTypes';
import {
  extractReferencedEntityCards,
  type StudioEntityCardKind,
} from './studioEntityCards';

interface StarterCard {
  id: string;
  title: string;
  subtitle: string;
  mode: LecturerAssistantToolAction;
  prompt: string;
  icon: React.FC<{ className?: string }>;
}

interface SlashCommandItem {
  id: string;
  command: string;
  labelId: string;
  labelEn: string;
  descId: string;
  descEn: string;
  mode: LecturerAssistantToolAction;
  promptId: string;
  promptEn: string;
  icon: React.FC<{ className?: string }>;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'cmd-lesson',
    command: '/lesson',
    labelId: 'Bangun materi interaktif',
    labelEn: 'Build interactive lesson',
    descId: 'Flashcard, akordeon konsep, rumus/kode & kuis',
    descEn: 'Flashcards, concept accordion, code/math & quiz',
    mode: 'build_visual',
    promptId:
      'Buatkan materi interaktif baru di Visual Builder sesuai topik RPS terbaru, lengkap dengan flashcard, akordeon konsep, dan kuis cek pemahaman.',
    promptEn:
      'Build a new interactive Visual Builder lesson aligned to the latest RPS topic with flashcards, a concept accordion, and a quick understanding check.',
    icon: Layers,
  },
  {
    id: 'cmd-assignment',
    command: '/tugas',
    labelId: 'Buat draf tugas visual',
    labelEn: 'Draft visual assignment',
    descId: 'Kuis otomatis, kategorisasi, esai/unggah media & rubrik',
    descEn: 'Auto-graded checks, categorization, essay/media & rubric',
    mode: 'build_visual',
    promptId:
      'Bantu buatkan draf tugas interaktif baru dengan blok Visual Builder (studi kasus, kuis otomatis, dan esai/unggah berkas) beserta rubrik penilaiannya.',
    promptEn:
      'Draft a new interactive assignment with Visual Builder blocks (case study, auto-graded checks, and essay/file upload) plus a grading rubric.',
    icon: FilePlus2,
  },
  {
    id: 'cmd-live',
    command: '/live',
    labelId: 'Jadwalkan live class interaktif',
    labelEn: 'Schedule interactive live class',
    descId: 'Polling skala, multi-select & kategorisasi Benar/Salah',
    descEn: 'Rating poll, multi-select & True/False categorization',
    mode: 'build_visual',
    promptId:
      'Jadwalkan sesi live class baru lengkap dengan blok Visual Builder pembuka (polling skala, multi-select, dan kategorisasi Benar/Salah).',
    promptEn:
      'Schedule a new live class session with Visual Builder warm-up blocks (rating poll, multi-select check, and True/False categorization).',
    icon: CalendarPlus,
  },
  {
    id: 'cmd-enhance',
    command: '/enhance',
    labelId: 'Perkaya blok visual yang ada',
    labelEn: 'Enhance existing visual blocks',
    descId: 'Tambahkan blok interaktif pada materi atau tugas',
    descEn: 'Append interactive blocks to an existing lesson or assignment',
    mode: 'build_visual',
    promptId:
      'Periksa daftar materi dan tugas di kelas ini, lalu usulkan penambahan 3 blok interaktif Visual Builder pada item yang paling membutuhkan latihan aktif.',
    promptEn:
      'Inspect the existing lessons and assignments in this course, then propose appending 3 complementary interactive Visual Builder blocks to the one that would benefit most.',
    icon: Blocks,
  },
  {
    id: 'cmd-rps',
    command: '/rps',
    labelId: 'Rancang / revisi RPS',
    labelEn: 'Draft / revise RPS',
    descId: 'Tinjau silabus dan usulkan aktivitas minggu depan',
    descEn: 'Review syllabus and propose next week activities',
    mode: 'draft_rps',
    promptId:
      'Tinjau RPS kelas ini dan usulkan pembaruan aktivitas pembelajaran untuk minggu depan.',
    promptEn:
      'Review this course RPS and propose updated learning activities for next week.',
    icon: BookOpen,
  },
  {
    id: 'cmd-summary',
    command: '/ringkas',
    labelId: 'Ringkas progres kelas',
    labelEn: 'Summarize class progress',
    descId: 'Status penilaian, sesi live, kehadiran & tindak lanjut',
    descEn: 'Grading status, live sessions, attendance & next steps',
    mode: 'summarize_results',
    promptId:
      'Ringkas status penilaian tugas, sesi live, dan kehadiran mahasiswa kelas ini, lalu berikan 2 tindak lanjut.',
    promptEn:
      'Summarize assignment grading status, live sessions, and student attendance for this course, then suggest 2 next steps.',
    icon: Sparkles,
  },
  {
    id: 'cmd-chart',
    command: '/grafik',
    labelId: 'Buat grafik data kelas',
    labelEn: 'Draw a class data chart',
    descId: 'Visualisasikan distribusi nilai atau tren kehadiran',
    descEn: 'Visualize score distributions or attendance trends',
    mode: 'summarize_results',
    promptId:
      'Periksa data nilai tugas dan kehadiran kelas ini, lalu buatkan grafik perbandingan rata-rata nilai dan tren kehadiran per pertemuan.',
    promptEn:
      'Inspect assignment scores and attendance for this course, then draw a chart comparing average scores and attendance trends.',
    icon: BarChart3,
  },
];

interface StudioChatCanvasProps {
  course: Course | null;
  termLabel: string;
  turns: StudioChatTurn[];
  loading: boolean;
  toolAction: LecturerAssistantToolAction;
  onChangeToolAction: (mode: LecturerAssistantToolAction) => void;
  input: string;
  onChangeInput: (val: string) => void;
  onSend: (overrideText?: string, overrideMode?: LecturerAssistantToolAction) => void;
  onApplyTemplate?: (prompt: string, mode: LecturerAssistantToolAction) => void;
  focusNonce?: number;
  onStop?: () => void;
  onRetryTurn?: (turnId: string) => void;
  onEditAndResend?: (turnId: string, newText: string) => void;
  onConfirmProposal: (
    turnId: string,
    proposalId: string,
    editedPayload: LecturerActionPayload
  ) => Promise<void>;
  onCancelProposal: (turnId: string, proposalId: string) => void;
  onOpenExecutedEntity: (result: ExecutedLecturerActionResult) => void;
  onOpenInBuilder: (result: ExecutedLecturerActionResult) => void;
  onOpenPreviewDrawer: (req: VisualPreviewDrawerRequest) => void;
  onOpenMarkdownArtifact?: (turnId: string, kind: 'chart' | 'svg', raw: string) => void;
  courses?: Course[];
  assignments?: Assignment[];
  lessons?: Lesson[];
  liveSessions?: LiveClassSession[];
  onNavigateEntity?: (route: ActiveRoute) => void;
  pinnedFiles: CourseFile[];
  pinnedRpsWeeks: number[];
  onUnpinFile: (fileId: string) => void;
  onUnpinWeek: (week: number) => void;
  onOpenContextPicker: () => void;
  attachedPdf?: LecturerAssistantAttachmentInput | null;
  onAttachPdf?: (att: LecturerAssistantAttachmentInput | null) => void;
  attachedSheets?: { tables: AttachedScoreTable[]; index: number } | null;
  onAttachSheets?: (next: { tables: AttachedScoreTable[]; index: number } | null) => void;
  onUndoProposal?: (turnId: string, proposalId: string, undoId: string) => void;
  onAttachmentError?: (msg: string) => void;
  ungradedCount: number;
  upcomingLiveTitle?: string | null;
}

const ALLOWED_PDF_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const MAX_PDF_BYTES = 10 * 1024 * 1024;

const MODE_OPTIONS: Array<{
  id: LecturerAssistantToolAction;
  labelId: string;
  labelEn: string;
  descId: string;
  descEn: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'chat',
    labelId: 'Chat',
    labelEn: 'Chat',
    descId: 'Asisten umum dengan akses data kelas',
    descEn: 'General teaching assistant with course tools',
    icon: MessageSquare,
  },
  {
    id: 'build_visual',
    labelId: 'Visual Builder',
    labelEn: 'Visual Builder',
    descId: 'Rancang blok interaktif, kuis, flashcard & KaTeX',
    descEn: 'Generate interactive blocks, quizzes, flashcards & KaTeX',
    icon: Blocks,
  },
  {
    id: 'draft_assignment',
    labelId: 'Draf Tugas',
    labelEn: 'Draft Assignment',
    descId: 'Susun instruksi tugas dan rubrik penilaian',
    descEn: 'Draft assignment instructions and grading rubric',
    icon: FilePlus2,
  },
  {
    id: 'draft_rps',
    labelId: 'Draf RPS',
    labelEn: 'Draft RPS',
    descId: 'Rancang atau revisi rencana pertemuan mingguan',
    descEn: 'Plan or revise weekly syllabus outlines',
    icon: BookOpen,
  },
  {
    id: 'summarize_results',
    labelId: 'Ringkas Nilai',
    labelEn: 'Class Summary',
    descId: 'Tinjau capaian tugas, live class, dan kehadiran',
    descEn: 'Summarize submissions, live sessions, and attendance',
    icon: Sparkles,
  },
];

class TooManyRowsError extends Error {}

/** Reads an Excel or CSV file in the browser. A sheet with students comes first. */
async function readSheets(file: File): Promise<AttachedScoreTable[]> {
  const [{ parseUploadedGradebookFile }, { detectIdentifierColumns }] = await Promise.all([
    import('../../utils/gradebookExcelIO'),
    import('../../shared/gradebookSpreadsheet'),
  ]);
  const { sheets } = await parseUploadedGradebookFile(file);
  if (sheets.some((s) => s.rows.length > MAX_ATTACHED_TABLE_ROWS)) throw new TooManyRowsError();
  const hasStudents = (headers: string[]) => {
    const found = detectIdentifierColumns(headers);
    return found.nimColIndex !== null || found.nameColIndex !== null;
  };
  return sheets
    .map((s) => ({
      fileName: sheets.length > 1 ? `${file.name} · ${s.name}` : file.name,
      headers: s.headers.slice(0, MAX_ATTACHED_TABLE_COLUMNS),
      rows: s.rows.map((r) => r.cells.slice(0, MAX_ATTACHED_TABLE_COLUMNS)),
    }))
    .sort((a, b) => Number(hasStudents(b.headers)) - Number(hasStudents(a.headers)));
}

function getLoadingCopy(
  mode: LecturerAssistantToolAction,
  isEn: boolean,
  hasAttachedPdf: boolean
): string {
  if (hasAttachedPdf) {
    return isEn ? 'Reading the file…' : 'Membaca berkas…';
  }
  switch (mode) {
    case 'build_visual':
      return isEn
        ? 'Building Visual Builder blocks…'
        : 'Merancang blok Visual Builder…';
    case 'draft_assignment':
      return isEn ? 'Drafting assignment & rubric…' : 'Menyusun draf tugas & rubrik…';
    case 'draft_rps':
      return isEn ? 'Reviewing course RPS…' : 'Meninjau & menyusun RPS…';
    case 'summarize_results':
      return isEn ? 'Analyzing class progress…' : 'Menganalisis progres kelas…';
    default:
      return isEn
        ? 'Checking class data & composing response…'
        : 'Memeriksa data kelas & menyusun jawaban…';
  }
}

export const StudioChatCanvas: React.FC<StudioChatCanvasProps> = ({
  course,
  termLabel,
  turns,
  loading,
  toolAction,
  onChangeToolAction,
  input,
  onChangeInput,
  onSend,
  onApplyTemplate,
  focusNonce = 0,
  onStop,
  onRetryTurn,
  onEditAndResend,
  onConfirmProposal,
  onCancelProposal,
  onOpenExecutedEntity,
  onOpenInBuilder,
  onOpenPreviewDrawer,
  onOpenMarkdownArtifact,
  courses = [],
  assignments = [],
  lessons = [],
  liveSessions = [],
  onNavigateEntity,
  pinnedFiles,
  pinnedRpsWeeks,
  onUnpinFile,
  onUnpinWeek,
  onOpenContextPicker,
  attachedPdf = null,
  onAttachPdf,
  attachedSheets = null,
  onAttachSheets,
  onUndoProposal,
  onAttachmentError,
  ungradedCount,
  upcomingLiveTitle,
}) => {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const { reducedMotion } = useMotionPreference();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isPhone, setIsPhone] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = () => setIsPhone(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const prevTurnCountRef = useRef<number>(turns.length);
  const [unseenCount, setUnseenCount] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const hasAttachment = Boolean(attachedPdf || attachedSheets);

  const handleFilePicked = (file: File | null | undefined) => {
    if (!file || !onAttachPdf) return;
    if (course && onAttachSheets && /\.(xlsx|csv)$/i.test(file.name)) {
      void readSheets(file)
        .then((tables) => {
          onAttachSheets({ tables, index: 0 });
          textareaRef.current?.focus();
        })
        .catch((err: unknown) => {
          onAttachmentError?.(
            err instanceof TooManyRowsError
              ? t('aiStudio.attach.tooManyRows', { max: MAX_ATTACHED_TABLE_ROWS })
              : t('aiStudio.attach.unreadable')
          );
        });
      return;
    }
    const mime =
      (file.type || '').toLowerCase() ||
      (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
    if (!ALLOWED_PDF_MIMES.has(mime)) {
      onAttachmentError?.(
        t('aiStudio.attach.wrongType')
      );
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      onAttachmentError?.(
        isEn ? 'File exceeds the 10 MB limit.' : 'Ukuran file melebihi batas 10 MB.'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
      if (!base64) {
        onAttachmentError?.(
          isEn ? 'Could not read the selected file.' : 'Gagal membaca file yang dipilih.'
        );
        return;
      }
      onAttachPdf({
        fileName: file.name,
        mimeType: mime,
        contentBase64: base64,
      });
      textareaRef.current?.focus();
    };
    reader.onerror = () => {
      onAttachmentError?.(
        isEn ? 'Could not read the selected file.' : 'Gagal membaca file yang dipilih.'
      );
    };
    reader.readAsDataURL(file);
  };

  // Inline Edit & Resend state for user bubbles
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  // Slash-command menu state
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);

  const activeModeObj = MODE_OPTIONS.find((m) => m.id === toolAction) ?? MODE_OPTIONS[0];
  const ActiveModeIcon = activeModeObj.icon;
  const pinnedTotal = pinnedFiles.length + pinnedRpsWeeks.length;

  const slashQuery = useMemo(() => {
    if (slashDismissed || !input.startsWith('/') || input.includes(' ')) return null;
    return input.slice(1).toLowerCase();
  }, [input, slashDismissed]);

  const matchingSlashCommands = useMemo(() => {
    if (slashQuery === null) return [];
    if (!slashQuery) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (item) =>
        item.command.toLowerCase().includes(slashQuery) ||
        item.labelEn.toLowerCase().includes(slashQuery) ||
        item.labelId.toLowerCase().includes(slashQuery)
    );
  }, [slashQuery]);

  const slashOpen = matchingSlashCommands.length > 0 && !loading && Boolean(course);

  useEffect(() => {
    setSlashIndex(0);
    if (!input.startsWith('/')) {
      setSlashDismissed(false);
    }
  }, [input]);

  // Close mode dropdown on outside click or Escape
  useEffect(() => {
    if (!modeMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModeMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modeMenuOpen]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  // Focus composer & move cursor to end when a template/workflow is pasted
  useEffect(() => {
    if (focusNonce <= 0) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, [focusNonce]);

  // Auto-scroll on new turns
  useEffect(() => {
    const el = scrollRef.current;
    const prevCount = prevTurnCountRef.current;
    const delta = Math.max(0, turns.length - prevCount);
    prevTurnCountRef.current = turns.length;
    if (!el || delta <= 0) return;

    const lastTurn = turns[turns.length - 1];
    const nearBottom = isNearScrollBottom({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });

    if (lastTurn?.role === 'dosen' || nearBottom) {
      el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion ? 'auto' : 'smooth' });
      setUnseenCount(0);
    } else {
      setUnseenCount((n) => n + delta);
    }
  }, [turns, reducedMotion]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    if (
      isNearScrollBottom({
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      })
    ) {
      setUnseenCount(0);
    }
  };

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    setUnseenCount(0);
  };

  const handleCopy = async (turnId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(turnId);
      setTimeout(() => setCopiedId((prev) => (prev === turnId ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const pasteTemplateToComposer = (prompt: string, mode: LecturerAssistantToolAction) => {
    if (onApplyTemplate) {
      onApplyTemplate(prompt, mode);
    } else {
      onChangeToolAction(mode);
      onChangeInput(prompt);
    }
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  };

  const triggerSlashCommand = (item: SlashCommandItem) => {
    setSlashDismissed(false);
    pasteTemplateToComposer(isEn ? item.promptEn : item.promptId, item.mode);
  };

  const startEditingTurn = (turn: StudioChatTurn) => {
    if (loading) return;
    setEditingTurnId(turn.id);
    setEditingText(turn.text);
  };

  const commitEditTurn = () => {
    if (!editingTurnId || !onEditAndResend) return;
    const trimmed = editingText.trim();
    if (!trimmed) return;
    const targetId = editingTurnId;
    setEditingTurnId(null);
    setEditingText('');
    onEditAndResend(targetId, trimmed);
  };

  const starterCards: StarterCard[] = [
    {
      id: 'starter-visual-lesson',
      title: isEn ? 'Build an interactive lesson' : 'Bangun materi interaktif',
      subtitle: isEn
        ? 'Generate flashcards, concept accordion, formula/code, and quiz blocks'
        : 'Rancang flashcard, akordeon konsep, rumus/kode, dan kuis cek pemahaman',
      mode: 'build_visual',
      prompt: isEn
        ? 'Build an interactive Visual Builder lesson aligned to our current RPS topic with a concept overview, flashcards, collapsible accordion, and a quick understanding check.'
        : 'Buatkan materi interaktif baru di Visual Builder sesuai topik RPS kelas ini dengan ringkasan konsep, kartu flashcard, akordeon pendalaman, dan kuis cek pemahaman.',
      icon: Layers,
    },
    {
      id: 'starter-visual-assignment',
      title: isEn ? 'Create interactive assignment' : 'Buat draf tugas interaktif',
      subtitle: isEn
        ? 'Mix auto-graded quizzes, categorization, and essay/media upload blocks'
        : 'Gabungkan kuis otomatis, kategorisasi, dan esai atau unggah media',
      mode: 'build_visual',
      prompt: isEn
        ? 'Create a draft interactive assignment in the Visual Builder with multi-select and categorization checks plus a written/media response and rubric.'
        : 'Buatkan draf tugas interaktif baru dengan blok Visual Builder (pilihan ganda/multi-select, kategorisasi, dan respons tertulis/unggah media) lengkap dengan rubrik penilaian.',
      icon: FilePlus2,
    },
    {
      id: 'starter-visual-live',
      title: upcomingLiveTitle
        ? isEn
          ? 'Build next live class activities'
          : 'Siapkan sesi live interaktif'
        : isEn
          ? 'Schedule interactive live class'
          : 'Jadwalkan live class interaktif',
      subtitle: upcomingLiveTitle
        ? `${isEn ? 'Upcoming' : 'Terdekat'}: ${upcomingLiveTitle}`
        : isEn
          ? 'Add live confidence polls, True/False sorting, and quick checks'
          : 'Tambahkan polling skala, kategorisasi Benar/Salah, dan latihan cepat',
      mode: 'build_visual',
      prompt: isEn
        ? 'Schedule a draft live class session with Visual Builder warm-up blocks: a confidence rating poll, a multi-select concept check, and a True/False categorization block.'
        : 'Jadwalkan sesi live class baru lengkap dengan blok Visual Builder pembuka: polling skala kepercayaan diri, kuis multi-select, dan kategorisasi Benar/Salah.',
      icon: CalendarPlus,
    },
    {
      id: 'starter-visual-update',
      title:
        ungradedCount > 0 && toolAction !== 'build_visual'
          ? isEn
            ? `Summarize ${ungradedCount} ungraded submissions`
            : `Ringkas ${ungradedCount} tugas belum dinilai`
          : isEn
            ? 'Enhance an existing item'
            : 'Perkaya materi / tugas yang ada',
      subtitle:
        ungradedCount > 0 && toolAction !== 'build_visual'
          ? isEn
            ? 'Review assignments, live sessions, and attendance with next steps'
            : 'Tinjau capaian tugas, sesi live, dan kehadiran mahasiswa'
          : isEn
            ? 'Inspect current Visual Builder blocks and append interactive practice'
            : 'Periksa blok yang sudah ada lalu tambahkan latihan interaktif baru',
      mode:
        ungradedCount > 0 && toolAction !== 'build_visual'
          ? 'summarize_results'
          : 'build_visual',
      prompt:
        ungradedCount > 0 && toolAction !== 'build_visual'
          ? isEn
            ? 'Summarize this course progress across assignments, live sessions, and attendance, then suggest 2 next steps.'
            : 'Ringkas progres kelas ini dari tugas, sesi live, dan kehadiran mahasiswa, lalu sarankan 2 tindak lanjut.'
          : isEn
            ? 'Inspect the existing lessons and assignments in this course, then propose appending 3 complementary interactive Visual Builder blocks to the one that would benefit most.'
            : 'Periksa daftar materi dan tugas di kelas ini, lalu usulkan penambahan 3 blok interaktif Visual Builder pada item yang paling membutuhkan latihan aktif.',
      icon:
        ungradedCount > 0 && toolAction !== 'build_visual' ? Sparkles : Blocks,
    },
  ];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % matchingSlashCommands.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + matchingSlashCommands.length) % matchingSlashCommands.length);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const chosen = matchingSlashCommands[slashIndex] ?? matchingSlashCommands[0];
        if (chosen) triggerSlashCommand(chosen);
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
      if (!loading && (input.trim() || hasAttachment)) {
        onSend();
      }
    }
  };

  return (
    <div className="flex-1 min-w-0 h-full flex flex-col bg-[var(--bg-canvas)] relative">
      {/* Scrollable conversation stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6"
      >
        <div className="max-w-3xl mx-auto w-full">
          {turns.length === 0 ? (
            <div className="py-2 sm:py-14 space-y-4 sm:space-y-8">
              <div className="text-center space-y-2.5">
                <div className="hidden sm:inline-flex w-12 h-12 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-[var(--text-ink)]">
                  {course && isPhone
                    ? isEn
                      ? 'Assistant'
                      : 'Asisten'
                    : course
                    ? isEn
                      ? `Assistant for ${course.code} · ${course.title}`
                      : `Asisten untuk ${course.code} · ${course.title}`
                    : isEn
                      ? 'Lecturer AI Studio'
                      : 'AI Studio Dosen'}
                </h2>
                <p className="hidden sm:block text-xs sm:text-sm text-[var(--text-ink-3)] max-w-lg mx-auto">
                  {termLabel ? `${termLabel} · ` : ''}
                  {isEn
                    ? 'Build interactive Lessons, Assignments, and Live Class blocks with live preview, create a new course from an RPS PDF, or query class data.'
                    : 'Bangun Materi, Tugas, dan Kelas Live interaktif, buat mata kuliah baru dari PDF RPS, atau tinjau data kelas.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
                {starterCards.map((card, idx) => {
                  const Icon = card.icon;
                  return (
                    <StaggerItem key={card.id} index={idx}>
                      <button
                        type="button"
                        disabled={loading || !course}
                        onClick={() => pasteTemplateToComposer(card.prompt, card.mode)}
                        className="w-full h-full min-h-12 text-left px-4 py-3 sm:p-4 rounded-2xl bg-[var(--bg-surface)] shadow-xs hover:ring-1 hover:ring-[var(--brand-action)]/40 hover:-translate-y-0.5 transition-all space-y-1.5 disabled:opacity-50"
                      >
                        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)]">
                          <Icon className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                          <span>{card.title}</span>
                        </div>
                        <p className="hidden sm:block text-xs text-[var(--text-ink-3)] leading-relaxed">
                          {card.subtitle}
                        </p>
                      </button>
                    </StaggerItem>
                  );
                })}
              </div>

              {onAttachPdf && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-12 px-4 py-3 sm:p-4 rounded-2xl border border-dashed border-[var(--brand-action)]/40 bg-[var(--brand-tint)]/40 hover:bg-[var(--brand-tint)]/70 transition-colors flex items-center justify-between gap-3 text-left disabled:opacity-50"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-[var(--brand-action)] text-white inline-flex items-center justify-center shrink-0">
                      <FileUp className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-[var(--text-ink)]">
                        {isEn
                          ? 'Create a new course & map full RPS from PDF'
                          : 'Buat mata kuliah baru & petakan RPS lengkap dari PDF'}
                      </p>
                      <p className="hidden sm:block text-xs text-[var(--text-ink-3)] truncate">
                        {isEn
                          ? 'Upload your university RPS PDF — extracts CPL, CPMK, Sub-CPMK, all 16 weeks, and assessments'
                          : 'Unggah dokumen PDF RPS — otomatis memetakan CPL, CPMK, Sub-CPMK, 16 minggu, dan penilaian'}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-xs font-semibold text-[var(--brand-text)] shrink-0 shadow-xs">
                    {isEn ? 'Upload PDF' : 'Unggah PDF'}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-5 pb-4">
              {turns.map((turn, idx) => {
                const isUser = turn.role === 'dosen';
                const animateIn = idx >= turns.length - 2;
                const isEditingUserTurn = isUser && editingTurnId === turn.id;
                return (
                  <ChatBubbleMotion
                    key={turn.id}
                    origin={isUser ? 'own' : 'incoming'}
                    animateOnMount={animateIn}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {isUser ? (
                      isEditingUserTurn ? (
                        <div className="w-full max-w-[85%] rounded-2xl border border-[var(--brand-action)] bg-[var(--bg-surface)] p-3 shadow-sm space-y-2">
                          <textarea
                            autoFocus
                            rows={3}
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                commitEditTurn();
                              } else if (e.key === 'Escape') {
                                setEditingTurnId(null);
                              }
                            }}
                            className="w-full resize-none bg-transparent text-base sm:text-sm text-[var(--text-ink)] focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingTurnId(null)}
                              className="px-2.5 py-1 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                            >
                              {isEn ? 'Cancel' : 'Batal'}
                            </button>
                            <button
                              type="button"
                              disabled={!editingText.trim() || loading}
                              onClick={commitEditTurn}
                              className="btn-brand px-3 py-1 rounded-lg text-xs font-semibold disabled:opacity-45"
                            >
                              {isEn ? 'Save & resend' : 'Simpan & kirim ulang'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="group flex items-start justify-end gap-1.5 max-w-[85%]">
                          {onEditAndResend && !loading && (
                            <button
                              type="button"
                              onClick={() => startEditingTurn(turn)}
                              aria-label={isEn ? 'Edit prompt' : 'Edit pesan'}
                              title={isEn ? 'Edit & resend' : 'Edit & kirim ulang'}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 mt-1.5 p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface)] transition-all shrink-0"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <div className="rounded-2xl rounded-br-md px-4 py-3 bg-[var(--brand-action)] text-white text-xs sm:text-sm leading-relaxed whitespace-pre-wrap shadow-xs space-y-1.5">
                            {turn.attachmentName && (
                              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white/15 text-[11px] font-medium max-w-full">
                                <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{turn.attachmentName}</span>
                              </div>
                            )}
                            <div>{turn.text}</div>
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="w-full max-w-[92%] space-y-2.5">
                        <div className="flex items-start gap-3">
                          <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0 mt-0.5">
                            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <div className="flex-1 min-w-0 space-y-2">
                            {turn.toolsUsed && turn.toolsUsed.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {turn.toolsUsed.map((toolName) => (
                                  <span
                                    key={toolName}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[10px] font-medium text-[var(--text-ink-3)]"
                                  >
                                    <Wrench className="w-2.5 h-2.5" aria-hidden="true" />
                                    {TOOL_LABEL_MAP[toolName] ?? toolName}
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
                                    onOpenMarkdownArtifact?.(turn.id, art.kind, art.raw)
                                  }
                                />
                              )}
                            </div>

                            {turn.proposals && turn.proposals.length > 0 && (
                              <div className="space-y-2.5 pt-1">
                                {turn.proposals.map((item) => (
                                  <LecturerActionCard
                                    key={item.proposal.id}
                                    proposal={item.proposal}
                                    status={item.status}
                                    executedResult={item.executedResult}
                                    errorMessage={item.errorMessage}
                                    undone={item.undone}
                                    undoing={item.undoing}
                                    onUndo={
                                      item.executedResult?.undo && onUndoProposal
                                        ? () => onUndoProposal(turn.id, item.proposal.id, item.executedResult!.undo!.id)
                                        : undefined
                                    }
                                    onConfirm={(editedPayload) =>
                                      onConfirmProposal(turn.id, item.proposal.id, editedPayload)
                                    }
                                    onDiscard={() => onCancelProposal(turn.id, item.proposal.id)}
                                    onOpenCreated={onOpenExecutedEntity}
                                    onOpenInBuilder={onOpenInBuilder}
                                    onOpenPreviewDrawer={onOpenPreviewDrawer}
                                  />
                                ))}
                              </div>
                            )}

                            {!turn.isError &&
                              onNavigateEntity &&
                              course &&
                              (() => {
                                const excludeTitles = (turn.proposals ?? []).map((p) => {
                                  const rec = p.proposal.payload as unknown as { title?: string; targetTitle?: string };
                                  return rec?.title || rec?.targetTitle || '';
                                });
                                const entityCards = extractReferencedEntityCards({
                                  text: turn.text,
                                  activeCourseId: course.id,
                                  courses,
                                  assignments,
                                  lessons,
                                  liveSessions,
                                  excludeTitles,
                                });
                                if (entityCards.length === 0) return null;
                                const iconForKind: Record<StudioEntityCardKind, React.FC<{ className?: string }>> = {
                                  course: BookOpen,
                                  assignment: FileText,
                                  lesson: Layers,
                                  live_session: Radio,
                                };
                                return (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                    {entityCards.map((card) => {
                                      const CardIcon = iconForKind[card.kind];
                                      return (
                                        <button
                                          key={`${card.kind}:${card.id}`}
                                          type="button"
                                          onClick={() => onNavigateEntity(card.route)}
                                          className="group text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-action)]/45 hover:bg-[var(--bg-surface-2)]/40 px-3 py-2 flex items-center justify-between gap-2.5 transition-all"
                                        >
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
                                              <CardIcon className="w-3.5 h-3.5" aria-hidden="true" />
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
                                          <ArrowUpRight
                                            className="w-3.5 h-3.5 text-[var(--text-ink-3)] group-hover:text-[var(--brand-text)] shrink-0 transition-colors"
                                            aria-hidden="true"
                                          />
                                        </button>
                                      );
                                    })}
                                  </div>
                                );
                              })()}

                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-ink-3)]">
                              {!turn.isError && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(turn.id, turn.text)}
                                  className="inline-flex items-center gap-1 hover:text-[var(--text-ink)] transition-colors"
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
                              )}
                              {onRetryTurn && (
                                <button
                                  type="button"
                                  disabled={loading}
                                  onClick={() => onRetryTurn(turn.id)}
                                  className="inline-flex items-center gap-1 hover:text-[var(--text-ink)] transition-colors disabled:opacity-45"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{isEn ? 'Retry' : 'Coba lagi'}</span>
                                </button>
                              )}
                              {turn.modelUsed && (
                                <span className="font-mono-tabular opacity-75">{turn.modelUsed}</span>
                              )}
                              {turn.sources && turn.sources.length > 0 && (
                                <span>
                                  {turn.sources.length}{' '}
                                  {isEn ? 'context files' : 'berkas konteks'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </ChatBubbleMotion>
                );
              })}

              {loading && (
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <div className="px-4 py-2.5 rounded-2xl bg-[var(--bg-surface)] shadow-xs inline-flex items-center gap-2.5 text-xs text-[var(--text-ink-3)]">
                    <ChatTypingWave open={loading} />
                    <span>{getLoadingCopy(toolAction, isEn, Boolean(turns[turns.length - 1]?.attachmentName))}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ChatJumpToLatestPill
        visible={unseenCount > 0}
        unseenCount={unseenCount}
        label={isEn ? 'Jump to latest' : 'Ke pesan terbaru'}
        onClick={jumpToLatest}
      />

      {/* Streamlined Docked Composer */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pb-3 lg:pb-4 pt-2 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)] to-transparent">
        <div className="max-w-3xl mx-auto w-full space-y-2 relative">
          {/* Slash-command popover */}
          <AnimatedPopover
            open={slashOpen}
            placement="top-left"
            role="listbox"
            ariaLabel={isEn ? 'Quick workflow commands' : 'Perintah alur cepat'}
            className="absolute bottom-full left-0 right-0 mb-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl p-1.5 z-30 space-y-0.5"
          >
            <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
              {isEn ? 'Slash workflows · pastes to composer (↑↓ Enter)' : 'Perintah cepat · tempel ke input (↑↓ Enter)'}
            </p>
            {matchingSlashCommands.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === slashIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setSlashIndex(idx)}
                  onClick={() => triggerSlashCommand(item)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                    active
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono-tabular font-semibold">
                        {item.command}
                      </span>
                      <span className="text-xs font-semibold truncate">
                        {isEn ? item.labelEn : item.labelId}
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

          {/* Active pinned context pills */}
          <AnimatePresence initial={false}>
            {pinnedTotal > 0 && (
              <motion.div
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                transition={reducedMotion ? { duration: 0.08 } : CRISP_SPRING}
                className="flex flex-wrap items-center gap-1.5"
              >
                <AnimatePresence initial={false}>
                  {pinnedFiles.map((file) => (
                    <motion.span
                      key={`file-${file.id}`}
                      layout={!reducedMotion}
                      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                      transition={reducedMotion ? { duration: 0.08 } : CRISP_SPRING}
                      className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-medium max-w-[220px]"
                    >
                      <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{file.name}</span>
                      <button
                        type="button"
                        onClick={() => onUnpinFile(file.id)}
                        aria-label={`${isEn ? 'Unpin' : 'Lepas'} ${file.name}`}
                        className="p-0.5 rounded-full hover:bg-black/10"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </motion.span>
                  ))}
                  {pinnedRpsWeeks.map((week) => (
                    <motion.span
                      key={`rps-${week}`}
                      layout={!reducedMotion}
                      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                      transition={reducedMotion ? { duration: 0.08 } : CRISP_SPRING}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-[11px] font-medium"
                    >
                      <BookOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{isEn ? `RPS Week ${week}` : `RPS Minggu ${week}`}</span>
                      <button
                        type="button"
                        onClick={() => onUnpinWeek(week)}
                        aria-label={`${isEn ? 'Unpin RPS Week' : 'Lepas RPS Minggu'} ${week}`}
                        className="p-0.5 rounded-full hover:bg-black/10"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </motion.span>
                  ))}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Unified Floating Composer Card */}
          <div
            onDragOver={(e) => {
              if (!onAttachPdf) return;
              e.preventDefault();
              if (!dragActive) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              if (!onAttachPdf) return;
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) handleFilePicked(file);
            }}
            className={`rounded-2xl border bg-[var(--bg-surface)] shadow-sm px-3.5 pt-2.5 pb-2 focus-within:border-[var(--brand-action)] focus-within:ring-2 focus-within:ring-[var(--brand-action)]/15 transition-all ${
              dragActive
                ? 'border-[var(--brand-action)] ring-2 ring-[var(--brand-action)]/25 bg-[var(--brand-tint)]/20'
                : 'border-[var(--border-subtle)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={
                course
                  ? 'application/pdf,image/png,image/jpeg,image/webp,.xlsx,.csv'
                  : 'application/pdf,image/png,image/jpeg,image/webp'
              }
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFilePicked(file);
                e.target.value = '';
              }}
            />

            {attachedSheets && onAttachSheets && (
              <div className="mb-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FileUp className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                  {attachedSheets.tables.length > 1 ? (
                    <select
                      value={attachedSheets.index}
                      aria-label={t('aiStudio.attach.sheet')}
                      onChange={(e) => onAttachSheets({ ...attachedSheets, index: Number(e.target.value) })}
                      className="min-w-0 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 font-semibold text-[var(--text-ink)]"
                    >
                      {attachedSheets.tables.map((table, i) => (
                        <option key={table.fileName} value={i}>
                          {table.fileName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-semibold text-[var(--text-ink)] truncate">{attachedSheets.tables[0].fileName}</span>
                  )}
                  <span className="text-[11px] text-[var(--text-ink-3)] shrink-0">
                    {t('aiStudio.attach.rows', { count: attachedSheets.tables[attachedSheets.index].rows.length })}
                  </span>
                </div>
                {!loading && (
                  <button
                    type="button"
                    onClick={() => onAttachSheets(null)}
                    aria-label={t('aiStudio.attach.remove')}
                    className="p-0.5 rounded-md text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-black/10"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {attachedPdf && (
              <div className="mb-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--brand-tint)]/70 border border-[var(--brand-action)]/25 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FileUp className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                  <span className="font-semibold text-[var(--text-ink)] truncate">
                    {attachedPdf.fileName}
                  </span>
                </div>
                {onAttachPdf && !loading && (
                  <button
                    type="button"
                    onClick={() => onAttachPdf(null)}
                    aria-label={t('aiStudio.attach.remove')}
                    className="p-0.5 rounded-md text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-black/10"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => onChangeInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={loading || (!course && !attachedPdf && !onAttachPdf)}
              placeholder={
                hasAttachment && course
                  ? t('aiStudio.attach.placeholder')
                  : attachedPdf
                  ? isEn
                    ? 'Add optional instructions or press Enter to create course & map RPS…'
                    : 'Tambah instruksi opsional atau tekan Enter untuk buat mata kuliah & petakan RPS…'
                  : !course
                    ? isEn
                      ? 'Upload an RPS PDF to create your first course…'
                      : 'Unggah PDF RPS untuk membuat mata kuliah pertama…'
                    : toolAction === 'build_visual'
                      ? t('aiStudio.visualBuilder.composerPlaceholder')
                      : isEn
                        ? isPhone
                          ? 'Ask anything, or type / for workflows…'
                          : `Ask, drop a file, or type / for workflows in ${course.code}…`
                        : isPhone
                          ? 'Tanya apa saja, atau ketik / untuk alur cepat…'
                          : `Tanya, seret berkas, atau ketik / untuk alur cepat di ${course.code}…`
              }
              className="w-full resize-none bg-transparent text-base sm:text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none py-1 max-h-40"
            />

            {/* Compact Composer Footer Toolbar */}
            <div className="flex items-center justify-between gap-2 pt-1.5">
              <div className="flex items-center gap-1.5">
                {/* Mode selector popover */}
                <div ref={modeMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setModeMenuOpen((v) => !v)}
                    aria-expanded={modeMenuOpen}
                    aria-haspopup="menu"
                    className={`inline-flex items-center justify-center gap-1.5 h-11 sm:h-8 px-3 sm:px-2.5 rounded-xl text-xs font-semibold transition-colors ${
                      toolAction === 'chat'
                        ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                        : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    }`}
                  >
                    <ActiveModeIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{isEn ? activeModeObj.labelEn : activeModeObj.labelId}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-70 transition-transform ${
                        modeMenuOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  <AnimatedPopover
                    open={modeMenuOpen}
                    placement="top-left"
                    role="menu"
                    className="absolute bottom-full left-0 mb-2 w-64 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl p-1.5 z-30 space-y-0.5"
                  >
                    {MODE_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = toolAction === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onChangeToolAction(opt.id);
                            setModeMenuOpen(false);
                            textareaRef.current?.focus();
                          }}
                          className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                            active
                              ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                              : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                          }`}
                        >
                          <Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold leading-tight">
                              {isEn ? opt.labelEn : opt.labelId}
                            </p>
                            <p className="text-[11px] text-[var(--text-ink-3)] leading-snug mt-0.5">
                              {isEn ? opt.descEn : opt.descId}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </AnimatedPopover>
                </div>

                {/* Upload RPS PDF button */}
                {onAttachPdf && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => fileInputRef.current?.click()}
                    title={
                      t('aiStudio.attach.title')
                    }
                    className={`inline-flex items-center justify-center gap-1.5 h-11 min-w-11 sm:h-8 sm:min-w-0 px-2.5 rounded-xl text-xs font-medium transition-colors disabled:opacity-45 ${
                      attachedPdf
                        ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('aiStudio.attach.button')}</span>
                  </button>
                )}

                {/* Pin context button */}
                <button
                  type="button"
                  onClick={onOpenContextPicker}
                  className={`inline-flex items-center justify-center gap-1.5 h-11 min-w-11 sm:h-8 sm:min-w-0 px-2.5 rounded-xl text-xs font-medium transition-colors ${
                    pinnedTotal > 0
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {isEn ? 'Context' : 'Konteks'}
                  </span>
                  {pinnedTotal > 0 && (
                    <span className="px-1.5 rounded-full bg-[var(--brand-action)] text-white text-[10px] font-mono-tabular">
                      {pinnedTotal}
                    </span>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden md:inline text-[10px] text-[var(--text-ink-3)]">
                  {loading
                    ? isEn
                      ? 'Generating…'
                      : 'Menyusun…'
                    : isEn
                      ? '/ commands · Enter to send'
                      : '/ perintah · Enter kirim'}
                </span>
                {loading && onStop ? (
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                    transition={IMESSAGE_MICRO_SPRING}
                    onClick={onStop}
                    aria-label={isEn ? 'Stop generating' : 'Hentikan generasi'}
                    title={isEn ? 'Stop generating' : 'Hentikan'}
                    className="w-11 h-11 sm:w-8 sm:h-8 rounded-xl bg-[var(--text-ink)] text-[var(--bg-surface)] hover:opacity-90 inline-flex items-center justify-center shrink-0 transition-opacity"
                  >
                    <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                    transition={IMESSAGE_MICRO_SPRING}
                    disabled={loading || (!input.trim() && !hasAttachment) || (!course && !attachedPdf)}
                    onClick={() => onSend()}
                    aria-label={isEn ? 'Send message' : 'Kirim pesan'}
                    className="btn-brand w-11 h-11 sm:w-8 sm:h-8 rounded-xl inline-flex items-center justify-center shrink-0 disabled:opacity-45"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  </motion.button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
