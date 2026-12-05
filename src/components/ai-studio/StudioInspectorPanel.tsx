import React from 'react';
import {
  Blocks,
  BookOpen,
  Bot,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  Pin,
  Play,
} from 'lucide-react';
import type { ActivityElement, ActivityMeta, AIRecommendation, AgentTask, Course, CourseFile } from '../../types/lms';
import type { ExecutedLecturerActionResult } from '../../shared/lecturerAssistant';
import type { VisualPreviewDrawerRequest } from '../ai/LecturerActionCard';
import type { ProposalTurnItem } from './studioTypes';

export type InspectorTab = 'context' | 'queue';

interface StudioInspectorPanelProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  course: Course | null;
  termLabel: string;
  studentCount: number;
  ungradedCount: number;
  liveSessionCount: number;
  courseFiles: CourseFile[];
  pinnedFileIds: string[];
  onTogglePinFile: (fileId: string) => void;
  pinnedRpsWeeks: number[];
  onTogglePinWeek: (week: number) => void;
  sessionProposals: Array<{ turnId: string; item: ProposalTurnItem }>;
  onOpenExecutedEntity: (result: ExecutedLecturerActionResult) => void;
  onOpenInBuilder: (result: ExecutedLecturerActionResult) => void;
  onOpenPreviewDrawer: (req: VisualPreviewDrawerRequest) => void;
  recommendations: AIRecommendation[];
  onUpdateRecommendation: (recId: string, status: 'approved' | 'dismissed') => void;
  agentTasks: AgentTask[];
  onUpdateAgentTask: (taskId: string, status: 'approved' | 'discarded') => void;
  onRunAgentTask: (title: string, summary: string) => void;
}

export const StudioInspectorPanel: React.FC<StudioInspectorPanelProps> = ({
  activeTab,
  onChangeTab,
  course,
  termLabel,
  studentCount,
  ungradedCount,
  liveSessionCount,
  courseFiles,
  pinnedFileIds,
  onTogglePinFile,
  pinnedRpsWeeks,
  onTogglePinWeek,
  sessionProposals,
  onOpenExecutedEntity,
  onOpenInBuilder,
  onOpenPreviewDrawer,
  recommendations,
  onUpdateRecommendation,
  agentTasks,
  onUpdateAgentTask,
  onRunAgentTask,
}) => {
  const pendingRecs = recommendations.filter((r) => r.status === 'pending');
  const pendingTasks = agentTasks.filter(
    (task) => task.status === 'awaiting_approval' || task.status === 'running'
  );
  const pendingProposals = sessionProposals.filter((p) => p.item.status === 'pending');
  const queueBadgeCount = pendingProposals.length + pendingRecs.length + pendingTasks.length;

  const rpsSections = course?.sections ?? [];
  const pinnedFileSet = new Set(pinnedFileIds);
  const pinnedWeekSet = new Set(pinnedRpsWeeks);

  return (
    <aside className="h-full flex flex-col bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] overflow-hidden">
      {/* Tab switcher */}
      <div className="p-2.5 border-b border-[var(--border-subtle)] shrink-0">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)]">
          <button
            type="button"
            onClick={() => onChangeTab('context')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'context'
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Konteks</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('queue')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'queue'
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <Bot className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Antrean</span>
            {queueBadgeCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[var(--brand-action)] text-white text-[10px] font-mono-tabular">
                {queueBadgeCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
        {activeTab === 'context' ? (
          <>
            {/* Live Course Snapshot */}
            {course && (
              <section className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  Ringkasan Kelas Aktif
                </p>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2">
                  <div>
                    <p className="text-[11px] font-mono-tabular font-semibold text-[var(--brand-text)]">
                      {course.code}
                      {termLabel ? ` · ${termLabel}` : ''}
                    </p>
                    <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                      {course.title}
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 text-center">
                      <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)]">
                        {studentCount}
                      </p>
                      <p className="text-[10px] text-[var(--text-ink-3)]">Mhs</p>
                    </div>
                    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 text-center">
                      <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)]">
                        {ungradedCount}
                      </p>
                      <p className="text-[10px] text-[var(--text-ink-3)]">Perlu Nilai</p>
                    </div>
                    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 text-center">
                      <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)]">
                        {liveSessionCount}
                      </p>
                      <p className="text-[10px] text-[var(--text-ink-3)]">Live</p>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Pin Course Files */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  Sematkan Berkas ({pinnedFileIds.length})
                </p>
                <span className="text-[10px] text-[var(--text-ink-3)]">Maks. 8</span>
              </div>
              {courseFiles.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">
                  Belum ada berkas di kelas ini.
                </p>
              ) : (
                <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                  {courseFiles.map((file) => {
                    const pinned = pinnedFileSet.has(file.id);
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => onTogglePinFile(file.id)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left text-xs transition-colors ${
                          pinned
                            ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{file.name}</span>
                        </span>
                        <Pin
                          className={`w-3 h-3 shrink-0 ${pinned ? 'opacity-100' : 'opacity-35'}`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Pin RPS Weeks */}
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                Sematkan Minggu RPS ({pinnedRpsWeeks.length})
              </p>
              {rpsSections.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">Belum ada minggu RPS.</p>
              ) : (
                <div className="space-y-1 max-h-60 overflow-y-auto pr-0.5">
                  {rpsSections.map((sec) => {
                    const pinned = pinnedWeekSet.has(sec.week);
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => onTogglePinWeek(sec.week)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left text-xs transition-colors ${
                          pinned
                            ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            M{sec.week}: {sec.title || sec.topic}
                          </span>
                        </span>
                        <Pin
                          className={`w-3 h-3 shrink-0 ${pinned ? 'opacity-100' : 'opacity-35'}`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : (
          <>
            {/* Session Proposals */}
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                Usulan Aksi Sesi Ini ({sessionProposals.length})
              </p>
              {sessionProposals.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">
                  Belum ada usulan tugas, sesi live, atau pengumuman di obrolan ini.
                </p>
              ) : (
                <div className="space-y-2">
                  {sessionProposals.map(({ item }) => {
                    const payloadRec = item.proposal.payload as unknown as {
                      title?: string;
                      targetTitle?: string;
                      elements?: ActivityElement[];
                      activities?: ActivityMeta[];
                    };
                    const visualElements = Array.isArray(payloadRec?.elements)
                      ? payloadRec.elements
                      : [];
                    const hasBuilder = Boolean(
                      item.executedResult?.builderTarget ||
                        item.executedResult?.entityKind === 'lesson' ||
                        item.executedResult?.entityKind === 'assignment' ||
                        item.executedResult?.entityKind === 'live_session'
                    );
                    return (
                      <div
                        key={item.proposal.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[var(--text-ink)] truncate">
                            {item.proposal.summary}
                          </span>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                              item.status === 'executed'
                                ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                : item.status === 'discarded'
                                ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
                                : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                            }`}
                          >
                            {item.status === 'executed'
                              ? 'Selesai'
                              : item.status === 'discarded'
                              ? 'Batal'
                              : 'Menunggu'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                          {visualElements.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPreviewDrawer({
                                  title:
                                    payloadRec.title ||
                                    payloadRec.targetTitle ||
                                    item.proposal.summary,
                                  elements: visualElements,
                                  activities: payloadRec.activities,
                                  courseId: item.proposal.courseId,
                                })
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Pratinjau ({visualElements.length})</span>
                            </button>
                          )}
                          {item.executedResult && hasBuilder && (
                            <button
                              type="button"
                              onClick={() => onOpenInBuilder(item.executedResult!)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                            >
                              <Blocks className="w-3 h-3" />
                              <span>Visual Builder</span>
                            </button>
                          )}
                          {item.executedResult && (
                            <button
                              type="button"
                              onClick={() => onOpenExecutedEntity(item.executedResult!)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:underline"
                            >
                              <span>Buka {item.executedResult.title}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* AI Recommendations */}
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                Rekomendasi Kelas ({pendingRecs.length})
              </p>
              {recommendations.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">
                  Tidak ada rekomendasi AI untuk kelas ini.
                </p>
              ) : (
                <div className="space-y-2">
                  {recommendations.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[var(--text-ink)]">{rec.title}</p>
                        {rec.status !== 'pending' && (
                          <span className="text-[10px] text-[var(--text-ink-3)] capitalize">
                            {rec.status}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-ink-3)] leading-relaxed">
                        {rec.detail}
                      </p>
                      {rec.status === 'pending' && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => onUpdateRecommendation(rec.id, 'approved')}
                            className="px-2.5 py-1 rounded-lg bg-[var(--brand-action)] text-white text-[11px] font-semibold"
                          >
                            Setujui
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateRecommendation(rec.id, 'dismissed')}
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] text-[11px] font-semibold"
                          >
                            Abaikan
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Agent Tasks */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  Tugas Agen ({agentTasks.length})
                </p>
                {course && (
                  <button
                    type="button"
                    onClick={() =>
                      onRunAgentTask(
                        `Audit Mingguan ${course.code}`,
                        'Analisis tugas belum dinilai, tren kehadiran, dan usulan tindak lanjut.'
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                  >
                    <Play className="w-3 h-3" />
                    <span>Jalankan</span>
                  </button>
                )}
              </div>
              {agentTasks.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">Belum ada tugas agen.</p>
              ) : (
                <div className="space-y-2">
                  {agentTasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-ink)] truncate">
                          {task.title}
                        </span>
                        <span className="text-[10px] text-[var(--text-ink-3)]">
                          {task.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-ink-3)]">{task.summary}</p>
                      {task.status === 'awaiting_approval' && (
                        <div className="flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => onUpdateAgentTask(task.id, 'approved')}
                            className="px-2.5 py-1 rounded-lg bg-[var(--brand-action)] text-white text-[11px] font-semibold"
                          >
                            Setujui
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateAgentTask(task.id, 'discarded')}
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] text-[11px] font-semibold"
                          >
                            Buang
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </aside>
  );
};
