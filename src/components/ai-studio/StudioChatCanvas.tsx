import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarPlus,
  Check,
  Copy,
  FilePlus2,
  FileText,
  Paperclip,
  Send,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { Course, CourseFile } from '../../types/lms';
import type {
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerAssistantToolAction,
} from '../../shared/lecturerAssistant';
import {
  ChatBubbleMotion,
  ChatJumpToLatestPill,
  ChatTypingWave,
  IMESSAGE_MICRO_SPRING,
} from '../motion';
import { isNearScrollBottom } from '../../shared/chatMotionHelpers';
import { useMotionPreference } from '../../context/MotionContext';
import { SimpleMarkdown } from '../ai/SimpleMarkdown';
import { LecturerActionCard } from '../ai/LecturerActionCard';
import { TOOL_LABEL_MAP, type StudioChatTurn } from './studioTypes';

interface StarterCard {
  id: string;
  title: string;
  subtitle: string;
  mode: LecturerAssistantToolAction;
  prompt: string;
  icon: React.FC<{ className?: string }>;
}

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
  onConfirmProposal: (
    turnId: string,
    proposalId: string,
    editedPayload: LecturerActionPayload
  ) => Promise<void>;
  onCancelProposal: (turnId: string, proposalId: string) => void;
  onOpenExecutedEntity: (result: ExecutedLecturerActionResult) => void;
  pinnedFiles: CourseFile[];
  pinnedRpsWeeks: number[];
  onUnpinFile: (fileId: string) => void;
  onUnpinWeek: (week: number) => void;
  onOpenContextPicker: () => void;
  ungradedCount: number;
  upcomingLiveTitle?: string | null;
}

const MODE_OPTIONS: Array<{ id: LecturerAssistantToolAction; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'draft_assignment', label: 'Draf Tugas' },
  { id: 'draft_rps', label: 'Draf RPS' },
  { id: 'summarize_results', label: 'Ringkas Nilai' },
];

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
  onConfirmProposal,
  onCancelProposal,
  onOpenExecutedEntity,
  pinnedFiles,
  pinnedRpsWeeks,
  onUnpinFile,
  onUnpinWeek,
  onOpenContextPicker,
  ungradedCount,
  upcomingLiveTitle,
}) => {
  const { reducedMotion } = useMotionPreference();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevTurnCountRef = useRef<number>(turns.length);
  const [unseenCount, setUnseenCount] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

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

  const starterCards: StarterCard[] = [
    {
      id: 'starter-grading',
      title: ungradedCount > 0 ? `Ringkas ${ungradedCount} tugas belum dinilai` : 'Ringkas progres kelas',
      subtitle: 'Tinjau capaian tugas, sesi live, dan kehadiran mahasiswa',
      mode: 'summarize_results',
      prompt: 'Ringkas progres kelas ini dari tugas, sesi live, dan kehadiran mahasiswa, lalu sarankan 2 tindak lanjut.',
      icon: Sparkles,
    },
    {
      id: 'starter-tugas',
      title: 'Buat draf tugas baru',
      subtitle: 'Susun brief, instruksi, dan rubrik siap simpan sebagai draf',
      mode: 'draft_assignment',
      prompt: 'Buatkan draf tugas baru yang sesuai dengan materi terbaru di RPS lengkap dengan instruksi dan rubrik penilaian.',
      icon: FilePlus2,
    },
    {
      id: 'starter-live',
      title: upcomingLiveTitle ? `Siapkan sesi live berikutnya` : 'Jadwalkan live class baru',
      subtitle: upcomingLiveTitle ? `Terdekat: ${upcomingLiveTitle}` : 'Buat jadwal sesi live lengkap dengan aktivitas pembuka',
      mode: 'chat',
      prompt: 'Jadwalkan sesi live class baru untuk pertemuan berikutnya lengkap dengan 2 aktivitas latihan pembuka.',
      icon: CalendarPlus,
    },
    {
      id: 'starter-rps',
      title: 'Perbarui minggu RPS',
      subtitle: 'Tinjau topik, CPMK, dan asesmen tiap pertemuan',
      mode: 'draft_rps',
      prompt: 'Tinjau RPS kelas ini dan usulkan pembaruan topik serta aktivitas untuk minggu perkuliahan berikutnya.',
      icon: BookOpen,
    },
  ];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!loading && input.trim()) {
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
        className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6"
      >
        <div className="max-w-3xl mx-auto w-full">
          {turns.length === 0 ? (
            <div className="py-8 sm:py-14 space-y-8">
              <div className="text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-ink)]">
                  {course ? `Asisten untuk ${course.code} · ${course.title}` : 'AI Studio Dosen'}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-ink-3)] max-w-lg mx-auto">
                  {termLabel ? `${termLabel} · ` : ''}
                  Tanyakan data kelas, rancang RPS, buat draf tugas, atau jadwalkan live class dengan konfirmasi langsung.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {starterCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      disabled={loading || !course}
                      onClick={() => onSend(card.prompt, card.mode)}
                      className="text-left p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-action)]/45 hover:bg-[var(--bg-surface-2)]/50 transition-all space-y-1.5 disabled:opacity-50"
                    >
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)]">
                        <Icon className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                        <span>{card.title}</span>
                      </div>
                      <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
                        {card.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-5 pb-4">
              {turns.map((turn, idx) => {
                const isUser = turn.role === 'dosen';
                const animateIn = idx >= turns.length - 2;
                return (
                  <ChatBubbleMotion
                    key={turn.id}
                    origin={isUser ? 'own' : 'incoming'}
                    animateOnMount={animateIn}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {isUser ? (
                      <div className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-3 bg-[var(--brand-action)] text-white text-xs sm:text-sm leading-relaxed whitespace-pre-wrap shadow-xs">
                        {turn.text}
                      </div>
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
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[10px] font-medium text-[var(--text-ink-3)]"
                                  >
                                    <Wrench className="w-2.5 h-2.5" aria-hidden="true" />
                                    {TOOL_LABEL_MAP[toolName] ?? toolName}
                                  </span>
                                ))}
                              </div>
                            )}

                            <div
                              className={`rounded-2xl rounded-tl-md px-4 py-3 border ${
                                turn.isError
                                  ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/30 text-[var(--semantic-danger)]'
                                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                              }`}
                            >
                              {turn.isError ? (
                                <p className="text-xs sm:text-sm">{turn.text}</p>
                              ) : (
                                <SimpleMarkdown content={turn.text} />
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
                                    onConfirm={(editedPayload) =>
                                      onConfirmProposal(turn.id, item.proposal.id, editedPayload)
                                    }
                                    onDiscard={() => onCancelProposal(turn.id, item.proposal.id)}
                                    onOpenCreated={onOpenExecutedEntity}
                                  />
                                ))}
                              </div>
                            )}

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
                                      <span>Disalin</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Salin</span>
                                    </>
                                  )}
                                </button>
                              )}
                              {turn.modelUsed && (
                                <span className="font-mono-tabular opacity-75">{turn.modelUsed}</span>
                              )}
                              {turn.sources && turn.sources.length > 0 && (
                                <span>{turn.sources.length} berkas konteks</span>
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
                  <div className="px-4 py-2.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] inline-flex items-center gap-2.5 text-xs text-[var(--text-ink-3)]">
                    <ChatTypingWave open={loading} />
                    <span>Memeriksa data kelas & menyusun jawaban…</span>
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
        label="Ke pesan terbaru"
        onClick={jumpToLatest}
      />

      {/* Docked Composer */}
      <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-sm px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-3xl mx-auto w-full space-y-2">
          {/* Mode selector + Pinned context chips */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {MODE_OPTIONS.map((opt) => {
                const active = toolAction === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeToolAction(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--brand-action)] text-white'
                        : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenContextPicker}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors"
            >
              <Paperclip className="w-3 h-3" aria-hidden="true" />
              <span>
                Sematkan berkas / RPS
                {pinnedFiles.length + pinnedRpsWeeks.length > 0
                  ? ` (${pinnedFiles.length + pinnedRpsWeeks.length})`
                  : ''}
              </span>
            </button>
          </div>

          {/* Active pinned context pills */}
          {(pinnedFiles.length > 0 || pinnedRpsWeeks.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {pinnedFiles.map((file) => (
                <span
                  key={file.id}
                  className="inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-medium max-w-[220px]"
                >
                  <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => onUnpinFile(file.id)}
                    aria-label={`Lepas ${file.name}`}
                    className="p-0.5 rounded-full hover:bg-black/10"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {pinnedRpsWeeks.map((week) => (
                <span
                  key={week}
                  className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-[11px] font-medium"
                >
                  <BookOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>RPS Minggu {week}</span>
                  <button
                    type="button"
                    onClick={() => onUnpinWeek(week)}
                    aria-label={`Lepas RPS Minggu ${week}`}
                    className="p-0.5 rounded-full hover:bg-black/10"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Input box */}
          <div className="flex items-end gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 focus-within:border-[var(--brand-action)] focus-within:ring-2 focus-within:ring-[var(--brand-action)]/20 transition-all">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => onChangeInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={loading || !course}
              placeholder={
                course
                  ? `Tanya atau minta asisten untuk ${course.code}… (Enter kirim, Shift+Enter baris baru)`
                  : 'Pilih kelas terlebih dahulu…'
              }
              className="flex-1 resize-none bg-transparent text-xs sm:text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none py-1 max-h-40"
            />
            <motion.button
              type="button"
              whileTap={reducedMotion ? undefined : { scale: 0.94 }}
              transition={IMESSAGE_MICRO_SPRING}
              disabled={loading || !input.trim() || !course}
              onClick={() => onSend()}
              aria-label="Kirim pesan"
              className="btn-brand w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0 disabled:opacity-45"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
};
