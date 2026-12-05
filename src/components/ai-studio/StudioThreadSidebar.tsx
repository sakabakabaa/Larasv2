import React, { useMemo, useState } from 'react';
import {
  Blocks,
  BookOpen,
  CalendarPlus,
  Check,
  FilePlus2,
  Layers,
  MessageSquare,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Course } from '../../types/lms';
import type { LecturerAssistantToolAction } from '../../shared/lecturerAssistant';
import { Select } from '../ui/controls';
import type { LecturerMonthlyUsageSummary } from '../../data/api';
import { bucketThreadsByDate } from './studioThreadStore';
import type { StudioThread } from './studioTypes';
import { StudioUsageMetricsCard } from './StudioUsageMetricsCard';

interface QuickWorkflow {
  id: string;
  label: string;
  mode: LecturerAssistantToolAction;
  prompt: string;
  icon: React.FC<{ className?: string }>;
}

const QUICK_WORKFLOWS: QuickWorkflow[] = [
  {
    id: 'build-lesson',
    label: 'Bangun materi interaktif',
    mode: 'build_visual',
    prompt:
      'Buatkan materi interaktif baru di Visual Builder sesuai topik RPS terbaru, lengkap dengan flashcard, akordeon konsep, dan kuis cek pemahaman.',
    icon: Layers,
  },
  {
    id: 'enhance-existing-visual',
    label: 'Perkaya blok visual yang ada',
    mode: 'build_visual',
    prompt:
      'Periksa daftar materi dan tugas di kelas ini, lalu usulkan penambahan blok interaktif Visual Builder (seperti flashcard, kategorisasi, atau polling) pada salah satu yang paling membutuhkan.',
    icon: Blocks,
  },
  {
    id: 'draft-tugas',
    label: 'Buat draf tugas visual',
    mode: 'build_visual',
    prompt:
      'Bantu buatkan draf tugas interaktif baru dengan blok Visual Builder (mis. studi kasus, kuis otomatis, dan esai/unggah berkas) beserta rubrik penilaiannya.',
    icon: FilePlus2,
  },
  {
    id: 'schedule-live',
    label: 'Jadwalkan live class interaktif',
    mode: 'build_visual',
    prompt:
      'Jadwalkan sesi live class baru lengkap dengan blok Visual Builder pembuka (polling skala, multi-select, dan kategorisasi Benar/Salah).',
    icon: CalendarPlus,
  },
  {
    id: 'plan-rps',
    label: 'Rancang / revisi RPS',
    mode: 'draft_rps',
    prompt: 'Tinjau RPS kelas ini dan usulkan pembaruan aktivitas pembelajaran untuk minggu depan.',
    icon: BookOpen,
  },
  {
    id: 'summarize',
    label: 'Ringkas progres kelas',
    mode: 'summarize_results',
    prompt: 'Ringkas status penilaian tugas, sesi live, dan kehadiran mahasiswa kelas ini, lalu berikan 2 tindak lanjut.',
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const buckets = useMemo(() => bucketThreadsByDate(threads), [threads]);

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
      <div className="space-y-1">
        <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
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
                    aria-label="Simpan nama"
                    className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--semantic-success)]"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    aria-label="Batal"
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
                    <span className="truncate">{thread.title}</span>
                  </button>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(thread);
                      }}
                      aria-label="Ubah nama obrolan"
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
                      aria-label="Hapus obrolan"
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
            Konteks Kelas
          </label>
          <Select
            value={selectedCourseId}
            onChange={(e) => onSelectCourse(e.target.value)}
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
          <span>Obrolan baru</span>
        </button>
      </div>

      {/* Conversation History */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {threads.length === 0 ? (
          <p className="px-2.5 py-4 text-xs text-[var(--text-ink-3)]">
            Belum ada riwayat obrolan untuk kelas ini.
          </p>
        ) : (
          <>
            {renderGroup('Hari ini', buckets.today)}
            {renderGroup('Kemarin', buckets.yesterday)}
            {renderGroup('Sebelumnya', buckets.earlier)}
          </>
        )}
      </div>

      {/* Quick Workflows */}
      <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 space-y-1.5 shrink-0">
        <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
          Alur Cepat
        </p>
        <div className="space-y-1">
          {QUICK_WORKFLOWS.map((wf) => {
            const Icon = wf.icon;
            return (
              <button
                key={wf.id}
                type="button"
                onClick={() => onRunWorkflow(wf.prompt, wf.mode)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface)] transition-colors text-left"
              >
                <Icon className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                <span className="truncate">{wf.label}</span>
              </button>
            );
          })}
        </div>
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
