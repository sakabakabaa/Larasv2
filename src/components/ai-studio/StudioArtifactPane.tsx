import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Blocks,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  List,
  Loader2,
  Maximize2,
  Megaphone,
  Minimize2,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  CreateAnnouncementActionPayload,
  CreateAssignmentActionPayload,
  CreateAttendanceSessionActionPayload,
  CreateExamActionPayload,
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerAssistantToolAction,
  UpdateAttendanceCellsActionPayload,
  UpdateRpsWeekActionPayload,
} from '../../shared/lecturerAssistant';
import { formatElementTypeLabel } from '../../shared/aiVisualBuilder';
import { VisualBlocksPreviewStage } from '../ai/VisualBlocksPreviewStage';
import { AnimatedPopover } from '../motion';
import { useI18n } from '../../i18n';
import { StudioChartRenderer } from './StudioChartRenderer';
import type { StudioArtifact } from './studioArtifacts';

interface StudioArtifactPaneProps {
  artifacts: StudioArtifact[];
  activeArtifact: StudioArtifact;
  onSelectArtifact: (artifactId: string) => void;
  onClose: () => void;
  wide: boolean;
  onToggleWide: () => void;
  showWidthToggle?: boolean;
  onConfirmProposal: (
    turnId: string,
    proposalId: string,
    payload: LecturerActionPayload
  ) => Promise<void>;
  onDiscardProposal: (turnId: string, proposalId: string) => void;
  onOpenExecutedEntity: (result: ExecutedLecturerActionResult) => void;
  onOpenInBuilder: (result: ExecutedLecturerActionResult) => void;
  onRefineInChat: (prompt: string, mode: LecturerAssistantToolAction) => void;
}

function getArtifactBadge(artifact: StudioArtifact, isEn: boolean) {
  if (artifact.kind === 'chart') {
    return { label: isEn ? 'Chart' : 'Grafik', icon: BarChart3 };
  }
  if (artifact.kind === 'svg') {
    return { label: isEn ? 'Diagram' : 'Diagram', icon: Sparkles };
  }
  if (artifact.kind === 'visual_activity') {
    return {
      label: isEn ? 'Interactive Activity' : 'Aktivitas Interaktif',
      icon: Layers,
    };
  }
  switch (artifact.actionType) {
    case 'update_rps_week':
      return { label: 'RPS', icon: BookOpen };
    case 'create_announcement':
      return { label: isEn ? 'Announcement' : 'Pengumuman', icon: Megaphone };
    case 'create_exam':
      return { label: isEn ? 'Exam' : 'Ujian', icon: Calendar };
    case 'create_attendance_session':
    case 'update_attendance_cells':
      return { label: isEn ? 'Attendance' : 'Presensi', icon: UserCheck };
    default:
      return { label: isEn ? 'Draft' : 'Draf', icon: FileText };
  }
}

export const StudioArtifactPane: React.FC<StudioArtifactPaneProps> = ({
  artifacts,
  activeArtifact,
  onSelectArtifact,
  onClose,
  wide,
  onToggleWide,
  showWidthToggle = true,
  onConfirmProposal,
  onDiscardProposal,
  onOpenExecutedEntity,
  onOpenInBuilder,
  onRefineInChat,
}) => {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const langKey: 'en' | 'id' = isEn ? 'en' : 'id';

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [activityTab, setActivityTab] = useState<'preview' | 'outline'>('preview');
  const [copiedSvg, setCopiedSvg] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActivityTab('preview');
  }, [activeArtifact.id]);

  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [switcherOpen]);

  const badge = getArtifactBadge(activeArtifact, isEn);
  const BadgeIcon = badge.icon;

  const proposalItem =
    activeArtifact.kind === 'visual_activity' || activeArtifact.kind === 'course_draft'
      ? activeArtifact.proposalItem
      : null;

  const hasBuilderTarget = Boolean(
    proposalItem?.executedResult?.builderTarget ||
      proposalItem?.executedResult?.entityKind === 'lesson' ||
      proposalItem?.executedResult?.entityKind === 'assignment' ||
      proposalItem?.executedResult?.entityKind === 'live_session'
  );

  const handleRefine = () => {
    const mode: LecturerAssistantToolAction =
      activeArtifact.kind === 'visual_activity'
        ? 'build_visual'
        : activeArtifact.kind === 'course_draft' && activeArtifact.actionType === 'update_rps_week'
          ? 'draft_rps'
          : 'chat';
    const prefix = isEn
      ? `Refine "${activeArtifact.title}": `
      : `Perbarui "${activeArtifact.title}": `;
    onRefineInChat(prefix, mode);
  };

  const handleCopySvg = async (svg: string) => {
    try {
      await navigator.clipboard.writeText(svg);
      setCopiedSvg(true);
      setTimeout(() => setCopiedSvg(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadSvg = (svg: string, title: string) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'diagram'}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderCourseDraftBody = () => {
    if (activeArtifact.kind !== 'course_draft') return null;
    const { actionType, proposalItem: item } = activeArtifact;
    const payload = item.proposal.payload as unknown as Record<string, unknown>;

    if (actionType === 'update_rps_week') {
      const p = payload as unknown as UpdateRpsWeekActionPayload;
      return (
        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] font-semibold text-[var(--brand-text)]">
                {isEn ? `Week ${p.week}` : `Minggu ${p.week}`}
              </span>
              <span className="text-[11px] text-[var(--text-ink-3)]">
                {p.isNew ? (isEn ? 'New week' : 'Minggu baru') : isEn ? 'Update' : 'Pembaruan'}
              </span>
            </div>
            <h3 className="text-sm font-bold text-[var(--text-ink)]">{p.title}</h3>
            {p.before && (
              <div className="rounded-lg bg-[var(--bg-surface-2)]/70 p-3 space-y-1 text-[11px] text-[var(--text-ink-3)]">
                <p className="font-semibold text-[var(--text-ink-2)]">
                  {isEn ? 'Before' : 'Sebelum'}
                </p>
                <p className="line-through">
                  {p.before.title} — {p.before.topic}
                </p>
                {p.before.learningActivity && (
                  <p className="line-through">{p.before.learningActivity}</p>
                )}
              </div>
            )}
            <div className="rounded-lg border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)]/35 p-3 space-y-1.5 text-[11px] text-[var(--text-ink-2)]">
              <p className="font-semibold text-[var(--text-ink)]">
                {isEn ? 'Proposed' : 'Usulan Baru'}
              </p>
              <p>
                <strong className="text-[var(--text-ink)]">{isEn ? 'Topic:' : 'Topik:'}</strong>{' '}
                {p.topic}
              </p>
              {p.learningActivity && (
                <p>
                  <strong className="text-[var(--text-ink)]">
                    {isEn ? 'Activity:' : 'Aktivitas:'}
                  </strong>{' '}
                  {p.learningActivity}
                </p>
              )}
              {p.assessmentNote && (
                <p>
                  <strong className="text-[var(--text-ink)]">
                    {isEn ? 'Assessment:' : 'Penilaian:'}
                  </strong>{' '}
                  {p.assessmentNote}
                </p>
              )}
              {Array.isArray(p.cpmkCodes) && p.cpmkCodes.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {p.cpmkCodes.map((code) => (
                    <span
                      key={code}
                      className="px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-mono-tabular font-semibold text-[var(--text-ink)]"
                    >
                      {code}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (actionType === 'create_announcement') {
      const p = payload as unknown as CreateAnnouncementActionPayload;
      return (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3 shadow-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold">
            <Megaphone className="w-3 h-3" />
            {isEn ? 'Student Feed Preview' : 'Pratinjau Tampilan Mahasiswa'}
          </span>
          <h3 className="text-base font-bold text-[var(--text-ink)]">{p.title}</h3>
          <p className="text-xs sm:text-sm text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
            {p.body}
          </p>
        </div>
      );
    }

    if (actionType === 'create_exam') {
      const p = payload as unknown as CreateExamActionPayload;
      return (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2 shadow-xs">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--brand-text)]">
            <Calendar className="w-3.5 h-3.5" />
            {isEn ? 'Exam Schedule Preview' : 'Pratinjau Jadwal Ujian'}
          </span>
          <h3 className="text-base font-bold text-[var(--text-ink)]">{p.title}</h3>
          <p className="text-xs font-mono-tabular text-[var(--text-ink-2)]">
            {p.date} · {p.time} · {isEn ? 'Room' : 'Ruang'} {p.room}
          </p>
        </div>
      );
    }

    if (actionType === 'update_attendance_cells') {
      const p = payload as unknown as UpdateAttendanceCellsActionPayload;
      const rows = Array.isArray(p.changes) ? p.changes : [];
      return (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--text-ink)]">
              {p.sessionTitle} · {p.sessionDate}
            </span>
            <span className="font-mono-tabular text-[var(--text-ink-3)]">
              {rows.length} {isEn ? 'rows' : 'baris'}
            </span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {rows.map((row) => (
              <div
                key={row.studentId}
                className="px-4 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-medium text-[var(--text-ink)] truncate">
                  {row.studentName}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[11px] font-semibold text-[var(--text-ink-2)] capitalize">
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (actionType === 'create_attendance_session') {
      const p = payload as unknown as CreateAttendanceSessionActionPayload;
      return (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2">
          <h3 className="text-sm font-bold text-[var(--text-ink)]">{p.title}</h3>
          <p className="text-xs text-[var(--text-ink-2)]">
            {p.date} ·{' '}
            {p.prefill === 'none'
              ? isEn
                ? 'Empty sheet'
                : 'Kosong'
              : isEn
                ? 'Prefilled present'
                : 'Otomatis hadir semua'}
          </p>
        </div>
      );
    }

    // Fallback: create_assignment without visual blocks
    const p = payload as unknown as CreateAssignmentActionPayload;
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3 text-xs">
        <div>
          <h3 className="text-base font-bold text-[var(--text-ink)]">{p.title}</h3>
          <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] mt-0.5">
            {p.category} · {p.points} {isEn ? 'pts' : 'poin'} · {p.dueDate} {p.dueTime}
          </p>
        </div>
        {p.brief && <p className="text-[var(--text-ink-2)] leading-relaxed">{p.brief}</p>}
        {Array.isArray(p.instructions) && p.instructions.length > 0 && (
          <div className="space-y-1">
            <p className="font-semibold text-[var(--text-ink)]">
              {isEn ? 'Instructions' : 'Instruksi'}
            </p>
            <ol className="list-decimal pl-4 space-y-1 text-[var(--text-ink-2)]">
              {p.instructions.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </div>
        )}
        {Array.isArray(p.criteria) && p.criteria.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
            <p className="font-semibold text-[var(--text-ink)]">
              {isEn ? 'Grading Rubric' : 'Rubrik Penilaian'}
            </p>
            <div className="space-y-1">
              {p.criteria.map((c, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)]"
                >
                  <span className="font-medium text-[var(--text-ink)]">{c.title}</span>
                  <span className="font-mono-tabular text-[var(--text-ink-3)]">
                    {c.maxPoints} {isEn ? 'pts' : 'poin'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col bg-[var(--bg-surface)] overflow-hidden">
      {/* Header with Artifact Switcher */}
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
            <BadgeIcon className="w-3.5 h-3.5" aria-hidden="true" />
          </span>

          <div ref={switcherRef} className="min-w-0 flex-1 relative">
            {artifacts.length > 1 ? (
              <button
                type="button"
                onClick={() => setSwitcherOpen((v) => !v)}
                className="max-w-full inline-flex items-center gap-1.5 text-left group"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs sm:text-sm font-bold text-[var(--text-ink)] truncate">
                      {activeArtifact.title}
                    </h2>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0 transition-transform ${
                        switcherOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                    {badge.label} · {artifacts.findIndex((a) => a.id === activeArtifact.id) + 1}/
                    {artifacts.length}
                  </p>
                </div>
              </button>
            ) : (
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-bold text-[var(--text-ink)] truncate">
                  {activeArtifact.title}
                </h2>
                <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                  {badge.label}
                  {activeArtifact.subtitle ? ` · ${activeArtifact.subtitle}` : ''}
                </p>
              </div>
            )}

            <AnimatedPopover
              open={switcherOpen}
              placement="bottom-left"
              role="menu"
              className="absolute top-full left-0 mt-1.5 w-72 max-w-[80vw] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl p-1.5 z-40 space-y-0.5 max-h-64 overflow-y-auto"
            >
              {artifacts.map((art, idx) => {
                const b = getArtifactBadge(art, isEn);
                const ArtIcon = b.icon;
                const active = art.id === activeArtifact.id;
                return (
                  <button
                    key={art.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectArtifact(art.id);
                      setSwitcherOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                      active
                        ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                        : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    <ArtIcon className="w-3.5 h-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{art.title}</p>
                      <p className="text-[10px] text-[var(--text-ink-3)]">
                        #{idx + 1} · {b.label}
                      </p>
                    </div>
                  </button>
                );
              })}
            </AnimatedPopover>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {showWidthToggle && (
            <button
              type="button"
              onClick={onToggleWide}
              aria-label={
                wide
                  ? isEn
                    ? 'Narrow preview'
                    : 'Perkecil pratinjau'
                  : isEn
                    ? 'Expand preview'
                    : 'Perlebar pratinjau'
              }
              title={
                wide
                  ? isEn
                    ? 'Split view'
                    : 'Tampilan bagi'
                  : isEn
                    ? 'Wide preview'
                    : 'Pratinjau lebar'
              }
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              {wide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close preview' : 'Tutup pratinjau'}
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Artifact Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[var(--bg-canvas)] space-y-4">
        {activeArtifact.kind === 'chart' && (
          <StudioChartRenderer spec={activeArtifact.spec} />
        )}

        {activeArtifact.kind === 'svg' && (
          <div className="space-y-3">
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopySvg(activeArtifact.svg)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
              >
                {copiedSvg ? (
                  <>
                    <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                    <span>{isEn ? 'Copied' : 'Disalin'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>SVG</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSvg(activeArtifact.svg, activeArtifact.title)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
              >
                <Download className="w-3 h-3" />
                <span>{isEn ? 'Download' : 'Unduh'}</span>
              </button>
            </div>
            <div
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-center justify-center overflow-auto"
              dangerouslySetInnerHTML={{ __html: activeArtifact.svg }}
            />
          </div>
        )}

        {activeArtifact.kind === 'visual_activity' && (
          <div className="space-y-3">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-surface-2)]">
              <button
                type="button"
                onClick={() => setActivityTab('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  activityTab === 'preview'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>{isEn ? 'Student View' : 'Pratinjau Mahasiswa'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActivityTab('outline')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  activityTab === 'outline'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                <List className="w-3 h-3" />
                <span>
                  {isEn ? 'Outline' : 'Struktur'} ({activeArtifact.elements.length})
                </span>
              </button>
            </div>

            {activityTab === 'preview' ? (
              <VisualBlocksPreviewStage
                elements={activeArtifact.elements}
                activities={activeArtifact.activities}
                courseId={activeArtifact.courseId}
                compact={false}
              />
            ) : (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
                {activeArtifact.elements.map((el, idx) => (
                  <div
                    key={el.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-ink)] truncate">
                        {idx + 1}. {el.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-ink-3)]">
                        {formatElementTypeLabel(el.type, langKey)}
                        {el.points > 0 ? ` · ${el.points} ${isEn ? 'pts' : 'poin'}` : ''}
                        {el.plannedMinutes ? ` · ~${el.plannedMinutes} min` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeArtifact.kind === 'course_draft' && renderCourseDraftBody()}
      </div>

      {/* Sticky Action Footer */}
      <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={handleRefine}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" />
          <span>{isEn ? 'Refine in chat' : 'Perbaiki di chat'}</span>
        </button>

        {proposalItem && (
          <div className="flex items-center gap-2">
            {proposalItem.status === 'pending' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onDiscardProposal(activeArtifact.turnId, proposalItem.proposal.id)
                  }
                  className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  {isEn ? 'Discard' : 'Batalkan'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onConfirmProposal(
                      activeArtifact.turnId,
                      proposalItem.proposal.id,
                      proposalItem.proposal.payload
                    )
                  }
                  className="btn-brand inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Save Draft' : 'Simpan Draf'}</span>
                </button>
              </>
            )}

            {proposalItem.status === 'executing' && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-ink-3)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{isEn ? 'Saving…' : 'Menyimpan…'}</span>
              </span>
            )}

            {proposalItem.status === 'executed' && proposalItem.executedResult && (
              <>
                {hasBuilderTarget && (
                  <button
                    type="button"
                    onClick={() => onOpenInBuilder(proposalItem.executedResult!)}
                    className="btn-brand inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
                  >
                    <Blocks className="w-3.5 h-3.5" />
                    <span>{t('aiStudio.visualBuilder.openInBuilder')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenExecutedEntity(proposalItem.executedResult!)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
                >
                  <span>{isEn ? 'Open' : 'Buka'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
