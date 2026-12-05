import React, { useMemo, useState } from 'react';
import {
  Blocks,
  BookOpen,
  Bot,
  ChevronDown,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  Pin,
  Play,
  Search,
  X,
} from 'lucide-react';
import type {
  ActivityElement,
  ActivityMeta,
  AIRecommendation,
  AgentTask,
  Course,
  CourseFile,
} from '../../types/lms';
import type { ExecutedLecturerActionResult } from '../../shared/lecturerAssistant';
import type { VisualPreviewDrawerRequest } from '../ai/LecturerActionCard';
import { AnimatedAccordion, SlidingTabIndicator } from '../motion';
import { useI18n } from '../../i18n';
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
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [contextFilter, setContextFilter] = useState('');
  const [filesOpen, setFilesOpen] = useState(true);
  const [rpsOpen, setRpsOpen] = useState(true);

  const pendingRecs = recommendations.filter((r) => r.status === 'pending');
  const pendingTasks = agentTasks.filter(
    (task) => task.status === 'awaiting_approval' || task.status === 'running'
  );
  const pendingProposals = sessionProposals.filter((p) => p.item.status === 'pending');
  const queueBadgeCount = pendingProposals.length + pendingRecs.length + pendingTasks.length;

  const rpsSections = course?.sections ?? [];
  const pinnedFileSet = new Set(pinnedFileIds);
  const pinnedWeekSet = new Set(pinnedRpsWeeks);

  const filteredFiles = useMemo(() => {
    const q = contextFilter.trim().toLowerCase();
    if (!q) return courseFiles;
    return courseFiles.filter((f) => f.name.toLowerCase().includes(q));
  }, [courseFiles, contextFilter]);

  const filteredRps = useMemo(() => {
    const q = contextFilter.trim().toLowerCase();
    if (!q) return rpsSections;
    return rpsSections.filter(
      (sec) =>
        `m${sec.week}`.includes(q) ||
        `week ${sec.week}`.includes(q) ||
        (sec.title ?? '').toLowerCase().includes(q) ||
        (sec.topic ?? '').toLowerCase().includes(q)
    );
  }, [rpsSections, contextFilter]);

  const showContextFilter = courseFiles.length + rpsSections.length > 6;

  return (
    <aside className="h-full flex flex-col bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] overflow-hidden">
      {/* Tab switcher */}
      <div className="p-2.5 border-b border-[var(--border-subtle)] shrink-0">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)]">
          <button
            type="button"
            onClick={() => onChangeTab('context')}
            className={`relative inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'context'
                ? 'text-[var(--text-ink)]'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            {activeTab === 'context' && (
              <SlidingTabIndicator
                layoutId="studio-inspector-tab"
                className="rounded-lg bg-[var(--bg-surface)] shadow-xs"
              />
            )}
            <Layers className="relative z-10 w-3.5 h-3.5" aria-hidden="true" />
            <span className="relative z-10">{isEn ? 'Context' : 'Konteks'}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('queue')}
            className={`relative inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'queue'
                ? 'text-[var(--text-ink)]'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            {activeTab === 'queue' && (
              <SlidingTabIndicator
                layoutId="studio-inspector-tab"
                className="rounded-lg bg-[var(--bg-surface)] shadow-xs"
              />
            )}
            <Bot className="relative z-10 w-3.5 h-3.5" aria-hidden="true" />
            <span className="relative z-10">{isEn ? 'Queue' : 'Antrean'}</span>
            {queueBadgeCount > 0 && (
              <span className="relative z-10 px-1.5 py-0.2 rounded-full bg-[var(--brand-action)] text-white text-[10px] font-mono-tabular">
                {queueBadgeCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Single continuous scroll body (no scroll-within-scroll) */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {activeTab === 'context' ? (
          <>
            {/* Flattened Active Course Snapshot */}
            {course && (
              <section className="pb-3.5 border-b border-[var(--border-subtle)] space-y-1.5">
                <p className="text-[11px] font-mono-tabular font-semibold text-[var(--brand-text)]">
                  {course.code}
                  {termLabel ? ` · ${termLabel}` : ''}
                </p>
                <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                  {course.title}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-[var(--text-ink-3)]">
                  <span>
                    <strong className="font-mono-tabular text-[var(--text-ink)]">{studentCount}</strong>{' '}
                    {isEn ? 'students' : 'mhs'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="font-mono-tabular text-[var(--text-ink)]">{ungradedCount}</strong>{' '}
                    {isEn ? 'ungraded' : 'perlu nilai'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="font-mono-tabular text-[var(--text-ink)]">{liveSessionCount}</strong>{' '}
                    {isEn ? 'live' : 'live'}
                  </span>
                </div>
              </section>
            )}

            {/* Shared Context Filter */}
            {showContextFilter && (
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={contextFilter}
                  onChange={(e) => setContextFilter(e.target.value)}
                  placeholder={isEn ? 'Filter files & RPS weeks…' : 'Cari berkas & minggu RPS…'}
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:border-[var(--brand-action)]"
                />
                {contextFilter && (
                  <button
                    type="button"
                    onClick={() => setContextFilter('')}
                    aria-label={isEn ? 'Clear filter' : 'Hapus filter'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {/* Collapsible Course Files */}
            <section className="space-y-1.5">
              <button
                type="button"
                onClick={() => setFilesOpen((v) => !v)}
                aria-expanded={filesOpen}
                className="w-full flex items-center justify-between py-0.5 text-left"
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {isEn ? 'Pin Files' : 'Sematkan Berkas'} ({pinnedFileIds.length}/8)
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[var(--text-ink-3)] transition-transform ${
                    filesOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              <AnimatedAccordion open={filesOpen}>
                {filteredFiles.length === 0 ? (
                  <p className="text-xs text-[var(--text-ink-3)] py-1">
                    {contextFilter
                      ? isEn
                        ? 'No matching files.'
                        : 'Tidak ada berkas yang cocok.'
                      : isEn
                        ? 'No files in this course yet.'
                        : 'Belum ada berkas di kelas ini.'}
                  </p>
                ) : (
                  <div className="space-y-1">
                    {filteredFiles.map((file) => {
                      const pinned = pinnedFileSet.has(file.id);
                      return (
                        <button
                          key={file.id}
                          type="button"
                          onClick={() => onTogglePinFile(file.id)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                            pinned
                              ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium'
                              : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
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
              </AnimatedAccordion>
            </section>

            {/* Collapsible RPS Weeks */}
            <section className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setRpsOpen((v) => !v)}
                aria-expanded={rpsOpen}
                className="w-full flex items-center justify-between py-0.5 text-left"
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {isEn ? 'Pin RPS Weeks' : 'Sematkan Minggu RPS'} ({pinnedRpsWeeks.length}/8)
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[var(--text-ink-3)] transition-transform ${
                    rpsOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              <AnimatedAccordion open={rpsOpen}>
                {filteredRps.length === 0 ? (
                  <p className="text-xs text-[var(--text-ink-3)] py-1">
                    {contextFilter
                      ? isEn
                        ? 'No matching RPS weeks.'
                        : 'Tidak ada minggu RPS yang cocok.'
                      : isEn
                        ? 'No RPS weeks configured yet.'
                        : 'Belum ada minggu RPS.'}
                  </p>
                ) : (
                  <div className="space-y-1">
                    {filteredRps.map((sec) => {
                      const pinned = pinnedWeekSet.has(sec.week);
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => onTogglePinWeek(sec.week)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                            pinned
                              ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium'
                              : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {isEn ? `W${sec.week}` : `M${sec.week}`}: {sec.title || sec.topic}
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
              </AnimatedAccordion>
            </section>
          </>
        ) : (
          <>
            {/* Session Proposals */}
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                {isEn ? 'Session Proposals' : 'Usulan Aksi Sesi Ini'} ({sessionProposals.length})
              </p>
              {sessionProposals.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">
                  {isEn
                    ? 'No assignment, live class, or announcement proposals in this chat yet.'
                    : 'Belum ada usulan tugas, sesi live, atau pengumuman di obrolan ini.'}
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
                        className="rounded-xl bg-[var(--bg-canvas)] p-3 space-y-1.5"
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
                              ? isEn
                                ? 'Done'
                                : 'Selesai'
                              : item.status === 'discarded'
                              ? isEn
                                ? 'Discarded'
                                : 'Batal'
                              : isEn
                              ? 'Pending'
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
                              <span>
                                {isEn ? 'Preview' : 'Pratinjau'} ({visualElements.length})
                              </span>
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
                              <span>
                                {isEn ? 'Open' : 'Buka'} {item.executedResult.title}
                              </span>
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
            <section className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                {isEn ? 'Class Recommendations' : 'Rekomendasi Kelas'} ({pendingRecs.length})
              </p>
              {recommendations.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">
                  {isEn
                    ? 'No AI recommendations for this course.'
                    : 'Tidak ada rekomendasi AI untuk kelas ini.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {recommendations.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-xl bg-[var(--bg-canvas)] p-3 space-y-2"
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
                            {isEn ? 'Approve' : 'Setujui'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateRecommendation(rec.id, 'dismissed')}
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] text-[11px] font-semibold"
                          >
                            {isEn ? 'Dismiss' : 'Abaikan'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Agent Tasks */}
            <section className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {isEn ? 'Agent Tasks' : 'Tugas Agen'} ({agentTasks.length})
                </p>
                {course && (
                  <button
                    type="button"
                    onClick={() =>
                      onRunAgentTask(
                        isEn ? `Weekly Audit ${course.code}` : `Audit Mingguan ${course.code}`,
                        isEn
                          ? 'Analyze ungraded submissions, attendance trends, and suggested next steps.'
                          : 'Analisis tugas belum dinilai, tren kehadiran, dan usulan tindak lanjut.'
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                  >
                    <Play className="w-3 h-3" />
                    <span>{isEn ? 'Run' : 'Jalankan'}</span>
                  </button>
                )}
              </div>
              {agentTasks.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)]">
                  {isEn ? 'No agent tasks yet.' : 'Belum ada tugas agen.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {agentTasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-xl bg-[var(--bg-canvas)] p-3 space-y-1.5"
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
                            {isEn ? 'Approve' : 'Setujui'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateAgentTask(task.id, 'discarded')}
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] text-[11px] font-semibold"
                          >
                            {isEn ? 'Discard' : 'Buang'}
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
