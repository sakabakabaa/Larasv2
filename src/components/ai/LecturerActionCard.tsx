import React, { useState } from 'react';
import {
  ArrowRight,
  Blocks,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Columns2,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Loader2,
  Maximize2,
  Megaphone,
  Radio,
  UserCheck,
  Users,
  WandSparkles,
  X,
} from 'lucide-react';
import type { ActivityElement, ActivityMeta, AttendanceStatus, LessonType } from '../../types/lms';
import type {
  AttendanceChangePreviewRow,
  CreateAnnouncementActionPayload,
  CreateAssignmentActionPayload,
  CreateAttendanceSessionActionPayload,
  CreateCourseWithRpsActionPayload,
  CreateExamActionPayload,
  CreateLessonActionPayload,
  CreateLiveSessionActionPayload,
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerActionProposal,
  LecturerActionType,
  TidyFilesActionPayload,
  UpdateAttendanceCellsActionPayload,
  UpdateRpsWeekActionPayload,
  UpdateVisualBlocksActionPayload,
  VisualBlocksEditMode,
  VisualBuilderTargetType,
} from '../../shared/lecturerAssistant';
import { formatElementTypeLabel } from '../../shared/aiVisualBuilder';
import type { GradeSetupPayload } from '../../shared/gradeSetup';
import { planScoreBatch, type ScoreBatchPayload } from '../../shared/scoreBatch';
import { canUndoGrading, type GradingActionPayload } from '../../shared/gradingAction';
import type { CourseItemChangePayload } from '../../shared/courseItemChange';
import type { PeopleStepPayload } from '../../shared/peopleStep';
import { CourseItemDetails, GradeSetupDetails, TidyFilesDetails, PeopleStepDetails, GradingStepDetails, ScoreBatchDetails, UndoAction } from './GradeActionDetails';
import { VisualBlocksPreviewStage } from './VisualBlocksPreviewStage';
import { useI18n } from '../../i18n';

export type ProposalUiStatus = 'pending' | 'executing' | 'executed' | 'discarded';

export interface VisualPreviewDrawerRequest {
  title: string;
  subtitle?: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
  courseId?: string;
}

interface LecturerActionCardProps {
  proposal: LecturerActionProposal;
  status: ProposalUiStatus;
  executedResult?: ExecutedLecturerActionResult;
  errorMessage?: string;
  /** Set once the saved action was taken back. */
  undone?: { skipped: string[] };
  undoing?: boolean;
  onUndo?: () => void;
  onConfirm: (editedPayload: LecturerActionPayload) => Promise<void>;
  onDiscard: () => void;
  onOpenCreated?: (result: ExecutedLecturerActionResult) => void;
  onOpenInBuilder?: (result: ExecutedLecturerActionResult) => void;
  onOpenPreviewDrawer?: (req: VisualPreviewDrawerRequest) => void;
}

const ACTION_META: Record<
  LecturerActionType,
  { labelId: string; labelEn: string; confirmId: string; confirmEn: string; icon: React.ComponentType<{ className?: string }> }
> = {
  create_course_with_rps: {
    labelId: 'Mata Kuliah Baru + RPS',
    labelEn: 'New Course + Mapped RPS',
    confirmId: 'Buat Mata Kuliah & RPS',
    confirmEn: 'Create Course & Save RPS',
    icon: BookOpen,
  },
  create_lesson: {
    labelId: 'Draf Materi Visual',
    labelEn: 'Interactive Lesson Draft',
    confirmId: 'Buat Materi Visual',
    confirmEn: 'Create Lesson Draft',
    icon: Layers,
  },
  create_assignment: {
    labelId: 'Draf Tugas',
    labelEn: 'Assignment Draft',
    confirmId: 'Buat Draf Tugas',
    confirmEn: 'Create Assignment Draft',
    icon: FileText,
  },
  create_live_session: {
    labelId: 'Draf Kelas Live',
    labelEn: 'Live Class Draft',
    confirmId: 'Buat Draf Live',
    confirmEn: 'Create Live Draft',
    icon: Radio,
  },
  update_visual_blocks: {
    labelId: 'Perbarui Blok Visual',
    labelEn: 'Update Visual Blocks',
    confirmId: 'Terapkan Blok Visual',
    confirmEn: 'Apply Visual Blocks',
    icon: Blocks,
  },
  create_announcement: {
    labelId: 'Pengumuman Kelas',
    labelEn: 'Course Announcement',
    confirmId: 'Kirim Pengumuman',
    confirmEn: 'Post Announcement',
    icon: Megaphone,
  },
  create_exam: {
    labelId: 'Jadwal Ujian',
    labelEn: 'Exam Schedule',
    confirmId: 'Simpan Jadwal Ujian',
    confirmEn: 'Save Exam Schedule',
    icon: Calendar,
  },
  create_attendance_session: {
    labelId: 'Sesi Presensi',
    labelEn: 'Attendance Session',
    confirmId: 'Buat Sesi Presensi',
    confirmEn: 'Create Attendance Session',
    icon: UserCheck,
  },
  update_attendance_cells: {
    labelId: 'Update Presensi Massal',
    labelEn: 'Bulk Attendance Update',
    confirmId: 'Terapkan Presensi',
    confirmEn: 'Apply Attendance',
    icon: Users,
  },
  update_rps_week: {
    labelId: 'Perubahan RPS',
    labelEn: 'RPS Week Update',
    confirmId: 'Simpan RPS',
    confirmEn: 'Save RPS Week',
    icon: BookOpen,
  },
  update_scores: {
    labelId: 'Nilai',
    labelEn: 'Scores',
    confirmId: 'Simpan nilai',
    confirmEn: 'Save scores',
    icon: ClipboardCheck,
  },
  update_grade_setup: {
    labelId: 'Tabel nilai',
    labelEn: 'Grade table',
    confirmId: 'Simpan perubahan',
    confirmEn: 'Save changes',
    icon: Columns2,
  },
  change_course_item: {
    labelId: 'Perubahan',
    labelEn: 'Change',
    confirmId: 'Simpan perubahan',
    confirmEn: 'Save changes',
    icon: ClipboardCheck,
  },
  people_step: {
    labelId: 'Mahasiswa',
    labelEn: 'Students',
    confirmId: 'Konfirmasi',
    confirmEn: 'Confirm',
    icon: Users,
  },
  tidy_files: {
    labelId: 'Rapikan file',
    labelEn: 'Tidy files',
    confirmId: 'Pindahkan',
    confirmEn: 'Move files',
    icon: WandSparkles,
  },
  grading_step: {
    labelId: 'Penilaian',
    labelEn: 'Grading',
    confirmId: 'Konfirmasi',
    confirmEn: 'Confirm',
    icon: ClipboardCheck,
  },
};

const STATUS_BADGE: Record<AttendanceStatus, { label: string; cls: string }> = {
  present: {
    label: 'Hadir',
    cls: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]',
  },
  late: {
    label: 'Terlambat',
    cls: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]',
  },
  absent: {
    label: 'Alpa',
    cls: 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]',
  },
  excused: {
    label: 'Izin',
    cls: 'bg-[var(--brand-tint)] text-[var(--brand-text)]',
  },
};

function targetTypeLabel(type: VisualBuilderTargetType, isEn: boolean): string {
  if (type === 'lesson') return isEn ? 'Lesson' : 'Materi';
  if (type === 'assignment') return isEn ? 'Assignment' : 'Tugas';
  return isEn ? 'Live Class' : 'Kelas Live';
}

export const LecturerActionCard: React.FC<LecturerActionCardProps> = ({
  proposal,
  status,
  executedResult,
  errorMessage,
  undone,
  undoing = false,
  onUndo,
  onConfirm,
  onDiscard,
  onOpenCreated,
  onOpenInBuilder,
  onOpenPreviewDrawer,
}) => {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const langKey: 'id' | 'en' = isEn ? 'en' : 'id';

  const [draftPayload, setDraftPayload] = useState<Record<string, unknown>>(
    () => ({ ...(proposal.payload as unknown as Record<string, unknown>) })
  );
  const [editing, setEditing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const meta = ACTION_META[proposal.actionType] ?? {
    labelId: 'Tindakan AI',
    labelEn: 'AI Action',
    confirmId: 'Konfirmasi',
    confirmEn: 'Confirm',
    icon: ClipboardCheck,
  };
  const Icon = meta.icon;

  const isLocked = status === 'executing' || status === 'executed' || status === 'discarded';

  const handleField = (key: string, value: unknown) => {
    setDraftPayload((prev) => ({ ...prev, [key]: value }));
  };

  const renderVisualBlocksSection = (
    elements: ActivityElement[] | undefined,
    activities: ActivityMeta[] | undefined,
    previewTitle: string,
    previewSubtitle?: string,
    requireAtLeastOne = false
  ) => {
    if (!Array.isArray(elements) || elements.length === 0) return null;

    const actTitleById = new Map((activities ?? []).map((a) => [a.id, a.title]));
    const totalPoints = elements.reduce((sum, el) => sum + (el.points ?? 0), 0);

    const handleRemoveElement = (elId: string) => {
      if (requireAtLeastOne && elements.length <= 1) return;
      const nextElements = elements.filter((el) => el.id !== elId);
      handleField('elements', nextElements);
      if (activities && activities.length > 0) {
        const remainingActIds = new Set(nextElements.map((e) => e.activityId).filter(Boolean));
        const nextActs = activities.filter((a) => remainingActIds.has(a.id));
        handleField('activities', nextActs.length > 0 ? nextActs : undefined);
      }
    };

    return (
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-[var(--text-ink-2)] font-mono-tabular">
            {t('aiStudio.visualBuilder.blocksOutlineHeading', { count: elements.length })}
            {totalPoints > 0 ? ` · ${totalPoints} ${isEn ? 'pts' : 'poin'}` : ''}
            {activities && activities.length > 1
              ? ` · ${activities.length} ${isEn ? 'parts' : 'bagian'}`
              : ''}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                previewOpen
                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              {previewOpen ? (
                <EyeOff className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Eye className="w-3 h-3" aria-hidden="true" />
              )}
              <span>
                {previewOpen
                  ? t('aiStudio.visualBuilder.hidePreview')
                  : t('aiStudio.visualBuilder.previewInteractive')}
              </span>
            </button>
            {onOpenPreviewDrawer && (
              <button
                type="button"
                onClick={() =>
                  onOpenPreviewDrawer({
                    title: previewTitle,
                    subtitle: previewSubtitle,
                    elements,
                    activities,
                    courseId: proposal.courseId,
                  })
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors"
              >
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                <span>{t('aiStudio.visualBuilder.expandPreview')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact outline rows */}
        <div className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--bg-canvas)] max-h-44 overflow-y-auto">
          {elements.map((el, idx) => {
            const partLabel = el.activityId ? actTitleById.get(el.activityId) : undefined;
            return (
              <div
                key={el.id}
                className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="font-mono-tabular text-[10px] text-[var(--text-ink-3)] w-4 shrink-0">
                    {idx + 1}.
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text-ink)] truncate">{el.title}</p>
                    <p className="text-[10px] text-[var(--text-ink-3)] truncate">
                      {formatElementTypeLabel(el.type, langKey)}
                      {partLabel ? ` · ${partLabel}` : ''}
                      {el.points > 0 ? ` · ${el.points} ${isEn ? 'pts' : 'poin'}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {el.layoutWidth === 'half' && (
                    <span
                      title={isEn ? 'Half width (2-column)' : 'Setengah lebar (2 kolom)'}
                      className="inline-flex items-center gap-0.5 text-[10px] font-mono-tabular text-[var(--text-ink-3)]"
                    >
                      <Columns2 className="w-3 h-3" aria-hidden="true" />
                      1/2
                    </span>
                  )}
                  {editing && (!requireAtLeastOne || elements.length > 1) && (
                    <button
                      type="button"
                      onClick={() => handleRemoveElement(el.id)}
                      aria-label={isEn ? 'Remove block' : 'Hapus blok'}
                      className="p-0.5 text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Inline interactive sandbox preview */}
        {previewOpen && (
          <VisualBlocksPreviewStage
            elements={elements}
            activities={activities}
            courseId={proposal.courseId}
            compact={true}
          />
        )}
      </div>
    );
  };

  const scoreBatch = proposal.actionType === 'update_scores' ? (draftPayload as unknown as ScoreBatchPayload) : null;
  const gradeSetup = proposal.actionType === 'update_grade_setup' ? (draftPayload as unknown as GradeSetupPayload) : null;
  const grading = proposal.actionType === 'grading_step' ? (draftPayload as unknown as GradingActionPayload) : null;
  const itemChange = proposal.actionType === 'change_course_item' ? (draftPayload as unknown as CourseItemChangePayload) : null;
  const people = proposal.actionType === 'people_step' ? (draftPayload as unknown as PeopleStepPayload) : null;
  const tidy = proposal.actionType === 'tidy_files' ? (draftPayload as unknown as TidyFilesActionPayload) : null;
  const showsResults = itemChange?.changes.some((c) => c.field === 'results') ?? false;
  const gradingCount = grading ? grading.readCount ?? grading.rows.filter((r) => r.include).length : 0;
  const scoresToSave = scoreBatch ? planScoreBatch(scoreBatch).saveCount : 0;
  const deletes = (gradeSetup?.remove.length ?? 0) > 0 || Boolean(itemChange?.remove) || people?.kind === 'remove_students';
  const confirmLabel = tidy
    ? t('files.tidy.apply')
    : scoreBatch
    ? t('aiStudio.scores.confirm', { count: scoresToSave })
    : people
      ? t(`aiStudio.people.confirm.${people.kind}`)
    : itemChange
      ? t(deletes ? 'aiStudio.item.confirmDelete' : 'aiStudio.gradeTable.confirm')
    : grading
      ? t(`aiStudio.grading.confirm.${grading.kind}`, { count: gradingCount })
    : gradeSetup
      ? t(deletes ? 'aiStudio.gradeTable.confirmDelete' : 'aiStudio.gradeTable.confirm')
      : isEn
        ? meta.confirmEn
        : meta.confirmId;

  const renderDetails = () => {
    if (scoreBatch) {
      return (
        <ScoreBatchDetails
          payload={scoreBatch}
          editing={editing}
          readOnly={isLocked}
          saved={status === 'executed'}
          onChange={(next) => setDraftPayload(next as unknown as Record<string, unknown>)}
        />
      );
    }
    if (people) {
      return (
        <PeopleStepDetails
          payload={people}
          readOnly={isLocked}
          onChange={(next) => setDraftPayload(next as unknown as Record<string, unknown>)}
        />
      );
    }
    if (tidy) return <TidyFilesDetails payload={tidy} courseId={proposal.courseId} canOpen={status === 'pending'} />;
    if (itemChange) return <CourseItemDetails payload={itemChange} />;
    if (grading) {
      return (
        <GradingStepDetails
          payload={grading}
          readOnly={isLocked}
          onChange={(next) => setDraftPayload(next as unknown as Record<string, unknown>)}
        />
      );
    }
    if (gradeSetup) return <GradeSetupDetails payload={gradeSetup} />;
    if (proposal.actionType === 'create_course_with_rps') {
      const p = draftPayload as unknown as CreateCourseWithRpsActionPayload;
      const plan = p.plan;
      const sections = plan?.sections ?? [];
      const cplCount = plan?.cplOutcomes?.length ?? 0;
      const cpmkCount = plan?.cpmkOutcomes?.length ?? 0;
      const subCount = plan?.subCpmkOutcomes?.length ?? 0;
      const assessments = plan?.assessmentComponents ?? [];
      const taskCount = assessments.filter((a) => a.kind === 'task').length;
      const compCount = assessments.filter((a) => a.kind === 'component').length;
      const workloadTotal = plan?.courseDetails?.workload?.total;

      return (
        <div className="space-y-2.5 text-xs">
          {editing ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Course Code' : 'Kode Mata Kuliah'}
                </span>
                <input
                  value={p.code ?? ''}
                  onChange={(e) => handleField('code', e.target.value.toUpperCase())}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-mono text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Course Title' : 'Nama Mata Kuliah'}
                </span>
                <input
                  value={p.title ?? ''}
                  onChange={(e) => handleField('title', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">SKS</span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={p.credits ?? ''}
                  onChange={(e) =>
                    handleField('credits', e.target.value === '' ? null : Number(e.target.value))
                  }
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Curriculum Semester (1-8)' : 'Semester Kurikulum (1-8)'}
                </span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={p.curriculumSemester ?? ''}
                  onChange={(e) =>
                    handleField(
                      'curriculumSemester',
                      e.target.value === '' ? null : Number(e.target.value)
                    )
                  }
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Term / Semester Label' : 'Periode Semester'}
                </span>
                <input
                  value={p.semester ?? p.termLabel ?? ''}
                  onChange={(e) => handleField('semester', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Room (optional)' : 'Ruang (opsional)'}
                </span>
                <input
                  value={p.room ?? ''}
                  onChange={(e) => handleField('room', e.target.value)}
                  placeholder="Hall 101"
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono-tabular font-semibold text-[11px]">
                  {p.code}
                </span>
                <p className="font-semibold text-sm text-[var(--text-ink)]">{p.title}</p>
              </div>
              <p className="text-[11px] text-[var(--text-ink-3)] font-mono-tabular">
                {[
                  p.credits ? `${p.credits} SKS` : null,
                  p.curriculumSemester ? `Semester ${p.curriculumSemester}` : null,
                  p.semester || p.termLabel || null,
                  workloadTotal ? `${workloadTotal} ${isEn ? 'hrs workload' : 'jam workload'}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>

              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] font-medium">
                  {cplCount} CPL
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] font-medium">
                  {cpmkCount} CPMK
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] font-medium">
                  {subCount} Sub-CPMK
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium">
                  {sections.length} {isEn ? 'weeks' : 'minggu'}
                </span>
                {compCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] font-medium">
                    {compCount} {isEn ? 'assessments' : 'penilaian'}
                  </span>
                )}
                {taskCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] font-medium">
                    {taskCount} {isEn ? 'project/task design' : 'rancangan tugas'}
                  </span>
                )}
              </div>

              {sections.length > 0 && (
                <div className="space-y-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                  >
                    {previewOpen ? (
                      <EyeOff className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <Eye className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {previewOpen
                        ? isEn
                          ? 'Hide weekly RPS preview'
                          : 'Sembunyikan rincian minggu RPS'
                        : isEn
                          ? `Preview ${sections.length} mapped RPS weeks`
                          : `Lihat ${sections.length} minggu RPS yang dipetakan`}
                    </span>
                  </button>
                  {previewOpen && (
                    <div className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--bg-canvas)] max-h-56 overflow-y-auto">
                      {sections.map((sec) => (
                        <div
                          key={sec.id}
                          className="px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[var(--text-ink)]">
                              <span className="font-mono-tabular text-[var(--text-ink-3)] mr-1.5">
                                W{sec.week}
                              </span>
                              {sec.title}
                              {sec.specialWeek === 'uts' && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[10px] font-semibold">
                                  UTS
                                </span>
                              )}
                              {sec.specialWeek === 'uas' && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] text-[10px] font-semibold">
                                  UAS
                                </span>
                              )}
                            </p>
                            {sec.topic && sec.topic !== sec.title && (
                              <p className="text-[10.5px] text-[var(--text-ink-3)] line-clamp-1">
                                {sec.topic}
                              </p>
                            )}
                          </div>
                          <div className="text-right shrink-0 font-mono-tabular text-[10px] text-[var(--text-ink-3)]">
                            {sec.date && <p>{sec.date}</p>}
                            {sec.details?.assessmentWeight !== undefined && (
                              <p className="text-[var(--brand-text)] font-semibold">
                                {sec.details.assessmentWeight}%
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    if (proposal.actionType === 'create_lesson') {
      const p = draftPayload as unknown as CreateLessonActionPayload;
      return (
        <div className="space-y-2.5 text-xs">
          {editing ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="sm:col-span-2 block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Lesson Title' : 'Judul Materi'}
                </span>
                <input
                  value={p.title ?? ''}
                  onChange={(e) => handleField('title', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Topic' : 'Topik'}
                </span>
                <input
                  value={p.topic ?? ''}
                  onChange={(e) => handleField('topic', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[11px] text-[var(--text-ink-3)]">
                    {isEn ? 'Week' : 'Minggu'}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={p.week ?? 1}
                    onChange={(e) => handleField('week', Number(e.target.value) || 1)}
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[var(--text-ink-3)]">
                    {isEn ? 'Type' : 'Format'}
                  </span>
                  <select
                    value={p.type ?? 'reading'}
                    onChange={(e) => handleField('type', e.target.value as LessonType)}
                    className="mt-0.5 w-full px-2 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                  >
                    <option value="reading">Reading</option>
                    <option value="slides">Slides</option>
                    <option value="video">Video</option>
                    <option value="lab">Lab</option>
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Duration' : 'Durasi'}
                </span>
                <input
                  value={p.duration ?? '20 min'}
                  onChange={(e) => handleField('duration', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="sm:col-span-2 block">
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {isEn ? 'Summary' : 'Ringkasan'}
                </span>
                <textarea
                  rows={2}
                  value={p.summary ?? ''}
                  onChange={(e) => handleField('summary', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          ) : (
            <>
              <p className="font-semibold text-sm text-[var(--text-ink)]">{p.title}</p>
              <p className="text-[11px] text-[var(--text-ink-3)] font-mono-tabular">
                {isEn ? `Week ${p.week}` : `Minggu ${p.week}`} · {p.topic} · {p.duration} · {p.type}
              </p>
              {p.summary && <p className="text-[var(--text-ink-2)] leading-relaxed">{p.summary}</p>}
            </>
          )}
          {renderVisualBlocksSection(
            p.elements,
            p.activities,
            p.title,
            `${isEn ? 'Lesson Draft' : 'Draf Materi'} · ${isEn ? `Week ${p.week}` : `Minggu ${p.week}`}`,
            true
          )}
        </div>
      );
    }

    if (proposal.actionType === 'update_visual_blocks') {
      const p = draftPayload as unknown as UpdateVisualBlocksActionPayload;
      const mode: VisualBlocksEditMode = p.mode === 'replace' ? 'replace' : 'append';
      const targetLabel = targetTypeLabel(p.targetType, isEn);
      return (
        <div className="space-y-2.5 text-xs">
          <div>
            <p className="font-semibold text-sm text-[var(--text-ink)]">
              {targetLabel}: {p.targetTitle}
            </p>
            <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
              {mode === 'append'
                ? t('aiStudio.visualBuilder.diffAppendSummary', {
                    added: p.elements?.length ?? 0,
                    existing: p.existingElementCount ?? 0,
                  })
                : t('aiStudio.visualBuilder.diffReplaceSummary', {
                    existing: p.existingElementCount ?? 0,
                    next: p.elements?.length ?? 0,
                  })}
            </p>
          </div>

          {p.changeSummary && (
            <p className="text-[var(--text-ink-2)] leading-relaxed">{p.changeSummary}</p>
          )}

          {/* Append vs Replace toggle */}
          {status === 'pending' && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="text-[11px] font-medium text-[var(--text-ink-3)]">
                {t('aiStudio.visualBuilder.editModeLabel')}:
              </span>
              <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                <button
                  type="button"
                  onClick={() => handleField('mode', 'append')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    mode === 'append'
                      ? 'bg-[var(--brand-action)] text-white'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {t('aiStudio.visualBuilder.modeAppend')}
                </button>
                <button
                  type="button"
                  onClick={() => handleField('mode', 'replace')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    mode === 'replace'
                      ? 'bg-[var(--brand-action)] text-white'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {t('aiStudio.visualBuilder.modeReplace')}
                </button>
              </div>
              {mode === 'replace' && (p.existingElementCount ?? 0) > 0 && (
                <span className="text-[11px] text-[var(--semantic-warning)]">
                  {t('aiStudio.visualBuilder.versionSnapshotNote')}
                </span>
              )}
            </div>
          )}

          {renderVisualBlocksSection(
            p.elements,
            p.activities,
            p.targetTitle,
            `${targetLabel} · ${mode === 'append' ? t('aiStudio.visualBuilder.modeAppend') : t('aiStudio.visualBuilder.modeReplace')}`,
            true
          )}
        </div>
      );
    }

    if (proposal.actionType === 'create_assignment') {
      const p = draftPayload as unknown as CreateAssignmentActionPayload;
      return (
        <div className="space-y-2.5 text-xs">
          {p.className && <p className="text-[var(--text-ink-2)]">{t('aiStudio.gradeTable.onlyClass', { name: p.className })}</p>}
          {editing ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="sm:col-span-2 block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Judul Tugas</span>
                <input
                  value={p.title ?? ''}
                  onChange={(e) => handleField('title', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Tenggat (YYYY-MM-DD)</span>
                <input
                  type="date"
                  value={p.dueDate ?? ''}
                  onChange={(e) => handleField('dueDate', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Poin</span>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={p.points ?? 100}
                  onChange={(e) => handleField('points', Number(e.target.value) || 100)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="sm:col-span-2 block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Ringkasan / Brief</span>
                <textarea
                  rows={2}
                  value={p.brief ?? ''}
                  onChange={(e) => handleField('brief', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          ) : (
            <>
              <p className="font-semibold text-sm text-[var(--text-ink)]">{p.title}</p>
              <p className="text-[11px] text-[var(--text-ink-3)] font-mono-tabular">
                {p.category} · {p.points} {isEn ? 'pts' : 'poin'} · {isEn ? 'Due' : 'Tenggat'}{' '}
                {p.dueDate} {p.dueTime} ·{' '}
                <span className="text-[var(--semantic-warning)] font-medium">
                  {isEn ? 'Draft' : 'Draf'}
                </span>
              </p>
              {p.brief && <p className="text-[var(--text-ink-2)] leading-relaxed">{p.brief}</p>}
              {Array.isArray(p.instructions) && p.instructions.length > 0 && (
                <ol className="list-decimal pl-4 space-y-0.5 text-[var(--text-ink-2)]">
                  {p.instructions.slice(0, 4).map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              )}
              {Array.isArray(p.criteria) && p.criteria.length > 0 && (
                <div className="pt-0.5 text-[11px] text-[var(--text-ink-3)]">
                  Rubrik: {p.criteria.map((c) => `${c.title} (${c.maxPoints})`).join(' · ')}
                </div>
              )}
            </>
          )}
          {renderVisualBlocksSection(
            p.elements,
            p.activities,
            p.title,
            `${isEn ? 'Assignment Draft' : 'Draf Tugas'} · ${p.points} ${isEn ? 'pts' : 'poin'}`
          )}
        </div>
      );
    }

    if (proposal.actionType === 'create_live_session') {
      const p = draftPayload as unknown as CreateLiveSessionActionPayload;
      return (
        <div className="space-y-2.5 text-xs">
          {p.className && <p className="text-[var(--text-ink-2)]">{t('aiStudio.gradeTable.onlyClass', { name: p.className })}</p>}
          {editing ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="sm:col-span-3 block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Judul Sesi Live</span>
                <input
                  value={p.title ?? ''}
                  onChange={(e) => handleField('title', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Tanggal</span>
                <input
                  type="date"
                  value={p.scheduledDate ?? ''}
                  onChange={(e) => handleField('scheduledDate', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Jam Mulai</span>
                <input
                  value={p.startTime ?? '09:00'}
                  onChange={(e) => handleField('startTime', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Durasi (menit)</span>
                <input
                  type="number"
                  min={15}
                  max={240}
                  value={p.durationMinutes ?? 60}
                  onChange={(e) => handleField('durationMinutes', Number(e.target.value) || 60)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          ) : (
            <>
              <p className="font-semibold text-sm text-[var(--text-ink)]">{p.title}</p>
              <p className="text-[11px] text-[var(--text-ink-3)] font-mono-tabular">
                {p.scheduledDate} · {p.startTime} · {p.durationMinutes} {isEn ? 'min' : 'menit'}
                {p.rpsWeek ? ` · ${isEn ? `RPS Week ${p.rpsWeek}` : `Minggu RPS ${p.rpsWeek}`}` : ''} ·{' '}
                <span className="text-[var(--semantic-warning)] font-medium">
                  {isEn ? 'Draft' : 'Draf'}
                </span>
              </p>
              {(!p.elements || p.elements.length === 0) &&
                Array.isArray(p.starterElements) &&
                p.starterElements.length > 0 && (
                  <div className="text-[11px] text-[var(--text-ink-3)]">
                    Aktivitas awal ({p.starterElements.length}):{' '}
                    {p.starterElements.map((el) => `${el.title} [${el.type}]`).join(' · ')}
                  </div>
                )}
            </>
          )}
          {renderVisualBlocksSection(
            p.elements,
            p.activities,
            p.title,
            `${isEn ? 'Live Class Draft' : 'Draf Kelas Live'} · ${p.scheduledDate} ${p.startTime}`
          )}
        </div>
      );
    }

    if (proposal.actionType === 'create_announcement') {
      const p = draftPayload as unknown as CreateAnnouncementActionPayload;
      return (
        <div className="space-y-2 text-xs">
          {editing ? (
            <div className="space-y-2">
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Judul</span>
                <input
                  value={p.title ?? ''}
                  onChange={(e) => handleField('title', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Isi Pengumuman</span>
                <textarea
                  rows={3}
                  value={p.body ?? ''}
                  onChange={(e) => handleField('body', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          ) : (
            <>
              <p className="font-semibold text-sm text-[var(--text-ink)]">{p.title}</p>
              <p className="text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">{p.body}</p>
            </>
          )}
        </div>
      );
    }

    if (proposal.actionType === 'create_exam') {
      const p = draftPayload as unknown as CreateExamActionPayload;
      return (
        <div className="space-y-2 text-xs">
          {editing ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="sm:col-span-3 block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Judul Ujian</span>
                <input
                  value={p.title ?? ''}
                  onChange={(e) => handleField('title', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Tanggal</span>
                <input
                  type="date"
                  value={p.date ?? ''}
                  onChange={(e) => handleField('date', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Waktu</span>
                <input
                  value={p.time ?? ''}
                  onChange={(e) => handleField('time', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Ruang</span>
                <input
                  value={p.room ?? ''}
                  onChange={(e) => handleField('room', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          ) : (
            <>
              <p className="font-semibold text-sm text-[var(--text-ink)]">{p.title}</p>
              <p className="text-[var(--text-ink-2)]">
                {p.date} · {p.time} · Ruang {p.room}
              </p>
            </>
          )}
        </div>
      );
    }

    if (proposal.actionType === 'update_attendance_cells') {
      const p = draftPayload as unknown as UpdateAttendanceCellsActionPayload;
      const changes: AttendanceChangePreviewRow[] = Array.isArray(p.changes) ? p.changes : [];
      const counts = changes.reduce<Record<AttendanceStatus, number>>(
        (acc, row) => {
          acc[row.status] = (acc[row.status] ?? 0) + 1;
          return acc;
        },
        { present: 0, late: 0, absent: 0, excused: 0 }
      );

      const handleRowStatusChange = (studentId: string, nextStatus: AttendanceStatus) => {
        const nextChanges = changes.map((row) =>
          row.studentId === studentId ? { ...row, status: nextStatus } : row
        );
        handleField('changes', nextChanges);
      };

      const handleRemoveRow = (studentId: string) => {
        const nextChanges = changes.filter((row) => row.studentId !== studentId);
        handleField('changes', nextChanges);
      };

      return (
        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-sm text-[var(--text-ink)]">
              {p.sessionTitle} · {p.sessionDate}
            </p>
            <span className="text-[11px] text-[var(--text-ink-3)]">
              {changes.length} perubahan
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(Object.entries(counts) as Array<[AttendanceStatus, number]>)
              .filter(([, count]) => count > 0)
              .map(([st, count]) => (
                <span
                  key={st}
                  className={`px-2 py-0.5 rounded-full font-medium ${STATUS_BADGE[st].cls}`}
                >
                  {count} {STATUS_BADGE[st].label}
                </span>
              ))}
          </div>

          <div className="max-h-48 overflow-y-auto rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {changes.slice(0, 40).map((row) => (
              <div
                key={row.studentId}
                className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-[var(--bg-surface-2)]/50"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text-ink)] truncate">
                    {row.studentName}
                    {row.studentNim ? (
                      <span className="ml-1.5 font-mono text-[10px] text-[var(--text-ink-3)]">
                        {row.studentNim}
                      </span>
                    ) : null}
                  </p>
                  {row.note ? (
                    <p className="text-[10px] text-[var(--text-ink-3)] truncate">{row.note}</p>
                  ) : null}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {row.previousStatus ? (
                    <>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] opacity-75 ${STATUS_BADGE[row.previousStatus].cls}`}
                      >
                        {STATUS_BADGE[row.previousStatus].label}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[var(--text-ink-3)]" aria-hidden="true" />
                    </>
                  ) : null}

                  {editing ? (
                    <>
                      <select
                        value={row.status}
                        onChange={(e) =>
                          handleRowStatusChange(row.studentId, e.target.value as AttendanceStatus)
                        }
                        className="px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-ink)]"
                      >
                        <option value="present">Hadir</option>
                        <option value="late">Terlambat</option>
                        <option value="absent">Alpa</option>
                        <option value="excused">Izin</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.studentId)}
                        aria-label="Hapus baris"
                        className="text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${STATUS_BADGE[row.status].cls}`}>
                      {STATUS_BADGE[row.status].label}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {changes.length > 40 && (
              <div className="px-2.5 py-1.5 text-[11px] text-[var(--text-ink-3)]">
                +{changes.length - 40} mahasiswa lainnya
              </div>
            )}
          </div>
        </div>
      );
    }

    if (proposal.actionType === 'update_rps_week') {
      const p = draftPayload as unknown as UpdateRpsWeekActionPayload;
      return (
        <div className="space-y-2 text-xs">
          {editing ? (
            <div className="grid grid-cols-1 gap-2">
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Judul Minggu {p.week}</span>
                <input
                  value={p.title ?? ''}
                  onChange={(e) => handleField('title', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Topik</span>
                <input
                  value={p.topic ?? ''}
                  onChange={(e) => handleField('topic', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Aktivitas Pembelajaran</span>
                <input
                  value={p.learningActivity ?? ''}
                  onChange={(e) => handleField('learningActivity', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--text-ink-3)]">Catatan Penilaian</span>
                <input
                  value={p.assessmentNote ?? ''}
                  onChange={(e) => handleField('assessmentNote', e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-sm text-[var(--text-ink)]">
                  Minggu {p.week}: {p.title}
                </p>
                <span className="text-[11px] font-medium text-[var(--brand-text)]">
                  {p.isNew ? 'Minggu baru' : 'Perbarui minggu'}
                </span>
              </div>
              {p.before && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-2.5 space-y-1 text-[11px] text-[var(--text-ink-3)]">
                  <p className="font-semibold text-[var(--text-ink-2)]">Sebelum:</p>
                  <p className="line-through opacity-80">
                    {p.before.title} — {p.before.topic}
                  </p>
                  {p.before.learningActivity && (
                    <p className="line-through opacity-80">Aktivitas: {p.before.learningActivity}</p>
                  )}
                </div>
              )}
              <div className="rounded-lg border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)]/40 p-2.5 space-y-1 text-[11px] text-[var(--text-ink-2)]">
                <p className="font-semibold text-[var(--text-ink)]">Sesudah:</p>
                <p>
                  <span className="font-medium">Topik:</span> {p.topic}
                </p>
                {p.learningActivity && (
                  <p>
                    <span className="font-medium">Aktivitas:</span> {p.learningActivity}
                  </p>
                )}
                {p.assessmentNote && (
                  <p>
                    <span className="font-medium">Penilaian:</span> {p.assessmentNote}
                  </p>
                )}
                {Array.isArray(p.cpmkCodes) && p.cpmkCodes.length > 0 && (
                  <p>
                    <span className="font-medium">CPMK:</span> {p.cpmkCodes.join(', ')}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      );
    }

    const p = draftPayload as unknown as CreateAttendanceSessionActionPayload;
    return (
      <div className="space-y-2 text-xs">
          {p.className && <p className="text-[var(--text-ink-2)]">{t('aiStudio.gradeTable.onlyClass', { name: p.className })}</p>}
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="sm:col-span-2 block">
              <span className="text-[11px] text-[var(--text-ink-3)]">Judul Pertemuan</span>
              <input
                value={p.title ?? ''}
                onChange={(e) => handleField('title', e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[var(--text-ink-3)]">Tanggal</span>
              <input
                type="date"
                value={p.date ?? ''}
                onChange={(e) => handleField('date', e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[var(--text-ink-3)]">Isi Awal</span>
              <select
                value={p.prefill ?? 'present'}
                onChange={(e) => handleField('prefill', e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
              >
                <option value="present">Tandai semua hadir</option>
                <option value="none">Kosongkan dulu</option>
              </select>
            </label>
          </div>
        ) : (
          <>
            <p className="font-semibold text-sm text-[var(--text-ink)]">{p.title}</p>
            <p className="text-[var(--text-ink-2)]">
              Tanggal {p.date} · {p.prefill === 'none' ? 'Kosong (belum diisi)' : 'Otomatis tandai semua hadir'}
            </p>
          </>
        )}
      </div>
    );
  };

  const canConfirm =
    !isLocked &&
    (!scoreBatch || scoresToSave > 0) &&
    (!grading || gradingCount > 0) &&
    (people?.kind !== 'answer_question' || Boolean(people.answer?.trim())) &&
    (proposal.actionType !== 'create_course_with_rps' ||
      (typeof (draftPayload as { code?: unknown }).code === 'string' &&
        String((draftPayload as { code?: unknown }).code).trim().length > 0 &&
        typeof (draftPayload as { title?: unknown }).title === 'string' &&
        String((draftPayload as { title?: unknown }).title).trim().length > 0)) &&
    (proposal.actionType !== 'update_attendance_cells' ||
      (Array.isArray((draftPayload as { changes?: unknown }).changes) &&
        ((draftPayload as { changes?: unknown[] }).changes?.length ?? 0) > 0)) &&
    ((proposal.actionType !== 'create_lesson' && proposal.actionType !== 'update_visual_blocks') ||
      (Array.isArray((draftPayload as { elements?: unknown }).elements) &&
        ((draftPayload as { elements?: unknown[] }).elements?.length ?? 0) > 0));

  const hasBuilderTarget =
    !grading &&
    !itemChange &&
    !people &&
    Boolean(
      executedResult?.builderTarget ||
        executedResult?.entityKind === 'lesson' ||
        executedResult?.entityKind === 'assignment' ||
        executedResult?.entityKind === 'live_session'
    );

  return (
    <div className="mt-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 space-y-3 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--brand-text)]">
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{tidy ? t('files.tidy.title') : scoreBatch ? t('aiStudio.scores.label') : itemChange ? t(`aiStudio.item.kind.${itemChange.kind}`) : people ? t(people.kind === 'answer_question' ? 'aiStudio.people.question' : people.kind === 'remind_students' ? 'aiStudio.people.reminder' : 'aiStudio.people.students') : grading ? t('aiStudio.grading.label') : gradeSetup ? t('aiStudio.gradeTable.label') : isEn ? meta.labelEn : meta.labelId}</span>
        </div>

        {status === 'pending' && !gradeSetup && !grading && !itemChange && !people && !tidy && (
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="text-[11px] font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] underline underline-offset-2"
          >
            {editing
              ? isEn
                ? 'Done editing'
                : 'Selesai ubah'
              : isEn
                ? 'Quick edit'
                : 'Ubah cepat'}
          </button>
        )}

        {status === 'executed' && !undone && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-success)]">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            {isEn ? 'Saved' : 'Berhasil disimpan'}
          </span>
        )}

        {status === 'discarded' && (
          <span className="text-[11px] font-medium text-[var(--text-ink-3)]">
            {isEn ? 'Cancelled' : 'Dibatalkan'}
          </span>
        )}
      </div>

      {renderDetails()}

      {errorMessage && (
        <p className="text-[11px] text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-2.5 py-1.5 rounded-lg">
          {errorMessage}
        </p>
      )}

      {status === 'pending' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => {
              setEditing(false);
              void onConfirm(draftPayload as unknown as LecturerActionPayload);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-50 ${
              deletes
                ? 'bg-[var(--semantic-danger)] hover:opacity-90'
                : 'bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            {confirmLabel}
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={onDiscard}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            {isEn ? 'Cancel' : 'Batalkan'}
          </button>
        </div>
      )}

      {status === 'executing' && (
        <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-ink-3)]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          {isEn ? 'Saving…' : 'Menyimpan…'}
        </div>
      )}

      {(scoreBatch || gradeSetup || itemChange || people || tidy || (grading && canUndoGrading(grading.kind))) && status === 'pending' && (
        <p className="text-[11px] text-[var(--text-ink-3)]">
          {t(tidy ? 'files.tidy.undoHint' : grading?.kind === 'share' || showsResults ? 'aiStudio.grading.shareUndoHint' : 'aiStudio.undo.hint')}
        </p>
      )}

      {status === 'executed' && (executedResult?.failed?.length ?? 0) > 0 && (
        <p className="text-xs text-[var(--semantic-warning)]">
          {t('aiStudio.grading.failed', { names: executedResult!.failed!.join(', ') })}
        </p>
      )}

      {status === 'executed' && executedResult?.undo && onUndo && (
        <UndoAction expiresAt={executedResult.undo.expiresAt} undone={undone} busy={undoing} onUndo={onUndo} />
      )}

      {status === 'executed' && executedResult && (onOpenInBuilder || onOpenCreated) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {hasBuilderTarget && onOpenInBuilder && (
            <button
              type="button"
              onClick={() => onOpenInBuilder(executedResult)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
            >
              <Blocks className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('aiStudio.visualBuilder.openInBuilder')}</span>
            </button>
          )}
          {onOpenCreated && !itemChange?.remove && (
            <button
              type="button"
              onClick={() => onOpenCreated(executedResult)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)]"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {executedResult.entityKind === 'gradebook'
                  ? t('aiStudio.scores.openGrades')
                  : tidy
                  ? t('files.tidy.openFiles')
                  : `${isEn ? 'View' : 'Buka'} ${executedResult.title}`}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
