import React, { useMemo, useState } from 'react';
import {
  Blocks,
  BookOpen,
  CalendarPlus,
  Check,
  ChevronDown,
  FilePlus2,
  Layers,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Course } from '../../types/lms';
import type { LecturerAssistantToolAction } from '../../shared/lecturerAssistant';
import { Select } from '../ui/controls';
import { AnimatedAccordion } from '../motion';
import type { LecturerMonthlyUsageSummary } from '../../data/api';
import { useI18n } from '../../i18n';
import { bucketThreadsByDate, displayThreadTitle } from './studioThreadStore';
import type { StudioThread } from './studioTypes';
import { StudioUsageMetricsCard } from './StudioUsageMetricsCard';

interface QuickWorkflow {
  id: string;
  labelId: string;
  labelEn: string;
  mode: LecturerAssistantToolAction;
  promptId: string;
  promptEn: string;
  icon: React.FC<{ className?: string }>;
}

const QUICK_WORKFLOWS: QuickWorkflow[] = [
  {
    id: 'build-lesson',
    labelId: 'Bangun materi interaktif',
    labelEn: 'Build interactive lesson',
    mode: 'build_visual',
    promptId:
      'Buatkan materi interaktif baru di Visual Builder sesuai topik RPS terbaru, lengkap dengan flashcard, akordeon konsep, dan kuis cek pemahaman.',
    promptEn:
      'Build a new interactive Visual Builder lesson aligned to the latest RPS topic with flashcards, a concept accordion, and a quick understanding check.',
    icon: Layers,
  },
  {
    id: 'enhance-existing-visual',
    labelId: 'Perkaya blok visual yang ada',
    labelEn: 'Enhance existing visual blocks',
    mode: 'build_visual',
    promptId:
      'Periksa daftar materi dan tugas di kelas ini, lalu usulkan penambahan blok interaktif Visual Builder (seperti flashcard, kategorisasi, atau polling) pada salah satu yang paling membutuhkan.',
    promptEn:
      'Inspect the lessons and assignments in this course, then propose appending interactive Visual Builder blocks (flashcards, categorization, or polls) to the item that needs them most.',
    icon: Blocks,
  },
  {
    id: 'draft-tugas',
    labelId: 'Buat draf tugas visual',
    labelEn: 'Draft visual assignment',
    mode: 'build_visual',
    promptId:
      'Bantu buatkan draf tugas interaktif baru dengan blok Visual Builder (mis. studi kasus, kuis otomatis, dan esai/unggah berkas) beserta rubrik penilaiannya.',
    promptEn:
      'Draft a new interactive assignment with Visual Builder blocks (case study, auto-graded checks, and essay/file upload) plus a grading rubric.',
    icon: FilePlus2,
  },
  {
    id: 'schedule-live',
    labelId: 'Jadwalkan live class interaktif',
    labelEn: 'Schedule interactive live class',
    mode: 'build_visual',
    promptId:
      'Jadwalkan sesi live class baru lengkap dengan blok Visual Builder pembuka (polling skala, multi-select, dan kategorisasi Benar/Salah).',
    promptEn:
      'Schedule a new live class session with Visual Builder warm-up blocks (rating poll, multi-select check, and True/False categorization).',
    icon: CalendarPlus,
  },
  {
    id: 'plan-rps',
    labelId: 'Rancang / revisi RPS',
    labelEn: 'Draft / revise RPS',
    mode: 'draft_rps',
    promptId:
      'Tinjau RPS kelas ini dan usulkan pembaruan aktivitas pembelajaran untuk minggu depan.',
    promptEn:
      'Review this course RPS and propose updated learning activities for next week.',
    icon: BookOpen,
  },
  {
    id: 'summarize',
    labelId: 'Ringkas progres kelas',
    labelEn: 'Summarize class progress',
    mode: 'summarize_results',
    promptId:
      'Ringkas status penilaian tugas, sesi live, dan kehadiran mahasiswa kelas ini, lalu berikan 2 tindak lanjut.',
    promptEn:
      'Summarize assignment grading status, live sessions, and student attendance for this course, then suggest 2 next steps.',
    icon: Sparkles,
  },
];

interface StudioThreadSidebarProps {
  courses: Course[];
  selectedCourseId: string;
  onSelectCourse: (courseId: string) => void;
  threads: StudioThread[];
  activeThreadId: string;
  onSelectThread: (threadId: string) => void;
  onNewThread: () => void;
  onRenameThread: (threadId: string, title: string) => void;
  onDeleteThread: (threadId: string) => void;
  onRunWorkflow: (prompt: string, mode: LecturerAssistantToolAction) => void;
  monthlyUsage: LecturerMonthlyUsageSummary | null;
  usageLoading: boolean;
  usageError: boolean;
  onRetryUsage: () => void;
}

export const StudioThreadSidebar: React.FC<StudioThreadSidebarProps> = ({
  courses,
  selectedCourseId,
  onSelectCourse,
  threads,
  activeThreadId,
  onSelectThread,
  onNewThread,
  onRenameThread,
  onDeleteThread,
  onRunWorkflow,
  monthlyUsage,
  usageLoading,
  usageError,
  onRetryUsage,
}) => {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [workflowsOpen, setWorkflowsOpen] = useState(false);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (th) =>
        th.title.toLowerCase().includes(q) ||
        th.turns.some((turn) => turn.text.toLowerCase().includes(q))
    );
  }, [threads, searchQuery]);

  const buckets = useMemo(() => bucketThreadsByDate(filteredThreads), [filteredThreads]);

  const startEdit = (thread: StudioThread) => {
    setEditingId(thread.id);
    setEditTitle(thread.title);
  };

  const commitEdit = () => {
    if (editingId && editTitle.trim()) {
      onRenameThread(editingId, editTitle.trim());
    }
    setEditingId(null);
    setEditTitle('');
  };

  const renderGroup = (label: string, items: StudioThread[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-0.5">
        <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
          {label}
        </p>
        {items.map((thread) => {
          const active = thread.id === activeThreadId;
          const isEditing = editingId === thread.id;
          return (
            <div
              key={thread.id}
              className={`group flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                active
                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                  : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              {isEditing ? (
                <div className="flex-1 flex items-center gap-1 min-w-0">
                  <input
                    type="text"
                    autoFocus
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitEdit();
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={commitEdit}
                    aria-label={isEn ? 'Save title' : 'Simpan nama'}
                    className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--semantic-success)]"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    aria-label={isEn ? 'Cancel' : 'Batal'}
                    className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-ink-3)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    className="flex-1 min-w-0 flex items-center gap-2 text-left"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                    <span className="truncate">{displayThreadTitle(thread.title, isEn)}</span>
                  </button>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(thread);
                      }}
                      aria-label={isEn ? 'Rename chat' : 'Ubah nama obrolan'}
                      className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteThread(thread.id);
                      }}
                      aria-label={isEn ? 'Delete chat' : 'Hapus obrolan'}
                      className="p-1 rounded hover:bg-[var(--semantic-danger-tint)] text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <aside className="h-full flex flex-col bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] overflow-hidden">
      {/* Course scope + New Chat */}
      <div className="p-3.5 border-b border-[var(--border-subtle)] space-y-2.5 shrink-0">
        <div>
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] mb-1">
            {isEn ? 'Course Context' : 'Konteks Kelas'}
          </label>
          <Select
            value={selectedCourseId}
            onChange={(e) => {
              onSelectCourse(e.target.value);
              setSearchQuery('');
            }}
            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink)]"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </Select>
        </div>

        <button
          type="button"
          onClick={onNewThread}
          className="w-full btn-brand inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isEn ? 'New chat' : 'Obrolan baru'}</span>
        </button>

        {threads.length >= 4 && (
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search chats…' : 'Cari obrolan…'}
              className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-base lg:text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:border-[var(--brand-action)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isEn ? 'Clear search' : 'Hapus pencarian'}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Conversation History (gets maximum vertical breathing room) */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {filteredThreads.length === 0 ? (
          <p className="px-2.5 py-4 text-xs text-[var(--text-ink-3)]">
            {searchQuery
              ? isEn
                ? 'No matching chats.'
                : 'Tidak ada obrolan yang cocok.'
              : isEn
                ? 'No chat history for this course yet.'
                : 'Belum ada riwayat obrolan untuk kelas ini.'}
          </p>
        ) : (
          <>
            {renderGroup(isEn ? 'Today' : 'Hari ini', buckets.today)}
            {renderGroup(isEn ? 'Yesterday' : 'Kemarin', buckets.yesterday)}
            {renderGroup(isEn ? 'Earlier' : 'Sebelumnya', buckets.earlier)}
          </>
        )}
      </div>

      {/* Collapsible Quick Workflows (collapsed by default to preserve thread history height) */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/35 shrink-0">
        <button
          type="button"
          onClick={() => setWorkflowsOpen((v) => !v)}
          aria-expanded={workflowsOpen}
          className="w-full px-3.5 py-2.5 flex items-center justify-between text-[11px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors"
        >
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
            <span>{isEn ? 'Quick workflows' : 'Alur cepat'}</span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[var(--text-ink-3)] transition-transform ${
              workflowsOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <AnimatedAccordion open={workflowsOpen}>
          <div className="px-2.5 pb-2.5 space-y-0.5 max-h-52 overflow-y-auto">
            {QUICK_WORKFLOWS.map((wf) => {
              const Icon = wf.icon;
              return (
                <button
                  key={wf.id}
                  type="button"
                  title={isEn ? 'Insert template into composer' : 'Tempel template ke kolom pesan'}
                  onClick={() => {
                    onRunWorkflow(isEn ? wf.promptEn : wf.promptId, wf.mode);
                    setWorkflowsOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface)] transition-colors text-left"
                >
                  <Icon className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                  <span className="truncate">{isEn ? wf.labelEn : wf.labelId}</span>
                </button>
              );
            })}
          </div>
        </AnimatedAccordion>
      </div>

      {/* Unobtrusive Monthly Usage Metrics */}
      <StudioUsageMetricsCard
        usage={monthlyUsage}
        loading={usageLoading}
        error={usageError}
        onRetry={onRetryUsage}
      />
    </aside>
  );
};
