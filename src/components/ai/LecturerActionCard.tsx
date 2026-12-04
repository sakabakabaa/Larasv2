import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Loader2,
  Megaphone,
  Radio,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { AttendanceStatus } from '../../types/lms';
import type {
  AttendanceChangePreviewRow,
  CreateAnnouncementActionPayload,
  CreateAssignmentActionPayload,
  CreateAttendanceSessionActionPayload,
  CreateExamActionPayload,
  CreateLiveSessionActionPayload,
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerActionProposal,
  LecturerActionType,
  UpdateAttendanceCellsActionPayload,
  UpdateRpsWeekActionPayload,
} from '../../shared/lecturerAssistant';

export type ProposalUiStatus = 'pending' | 'executing' | 'executed' | 'discarded';

interface LecturerActionCardProps {
  proposal: LecturerActionProposal;
  status: ProposalUiStatus;
  executedResult?: ExecutedLecturerActionResult;
  errorMessage?: string;
  onConfirm: (editedPayload: LecturerActionPayload) => Promise<void>;
  onDiscard: () => void;
  onOpenCreated?: (result: ExecutedLecturerActionResult) => void;
}

const ACTION_META: Record<
  LecturerActionType,
  { label: string; confirmLabel: string; icon: React.ComponentType<{ className?: string }> }
> = {
  create_assignment: {
    label: 'Draf Tugas',
    confirmLabel: 'Buat Draf Tugas',
    icon: FileText,
  },
  create_live_session: {
    label: 'Draf Kelas Live',
    confirmLabel: 'Buat Draf Live',
    icon: Radio,
  },
  create_announcement: {
    label: 'Pengumuman Kelas',
    confirmLabel: 'Kirim Pengumuman',
    icon: Megaphone,
  },
  create_exam: {
    label: 'Jadwal Ujian',
    confirmLabel: 'Simpan Jadwal Ujian',
    icon: Calendar,
  },
  create_attendance_session: {
    label: 'Sesi Presensi',
    confirmLabel: 'Buat Sesi Presensi',
    icon: UserCheck,
  },
  update_attendance_cells: {
    label: 'Update Presensi Massal',
    confirmLabel: 'Terapkan Presensi',
    icon: Users,
  },
  update_rps_week: {
    label: 'Perubahan RPS',
    confirmLabel: 'Simpan RPS',
    icon: BookOpen,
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

export const LecturerActionCard: React.FC<LecturerActionCardProps> = ({
  proposal,
  status,
  executedResult,
  errorMessage,
  onConfirm,
  onDiscard,
  onOpenCreated,
}) => {
  const [draftPayload, setDraftPayload] = useState<Record<string, unknown>>(
    () => ({ ...(proposal.payload as unknown as Record<string, unknown>) })
  );
  const [editing, setEditing] = useState(false);

  const meta = ACTION_META[proposal.actionType] ?? {
    label: 'Tindakan AI',
    confirmLabel: 'Konfirmasi',
    icon: ClipboardCheck,
  };
  const Icon = meta.icon;

  const isLocked = status === 'executing' || status === 'executed' || status === 'discarded';

  const handleField = (key: string, value: unknown) => {
    setDraftPayload((prev) => ({ ...prev, [key]: value }));
  };

  const renderDetails = () => {
    if (proposal.actionType === 'create_assignment') {
      const p = draftPayload as unknown as CreateAssignmentActionPayload;
      return (
        <div className="space-y-2 text-xs">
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
              <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--text-ink-3)]">
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]">
                  {p.category}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]">
                  {p.points} poin
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]">
                  Tenggat {p.dueDate} · {p.dueTime}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                  Status: Draf
                </span>
              </div>
              {p.brief && <p className="text-[var(--text-ink-2)] leading-relaxed">{p.brief}</p>}
              {Array.isArray(p.instructions) && p.instructions.length > 0 && (
                <ol className="list-decimal pl-4 space-y-0.5 text-[var(--text-ink-2)]">
                  {p.instructions.slice(0, 4).map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              )}
              {Array.isArray(p.criteria) && p.criteria.length > 0 && (
                <div className="pt-1 text-[11px] text-[var(--text-ink-3)]">
                  Rubrik: {p.criteria.map((c) => `${c.title} (${c.maxPoints})`).join(' · ')}
                </div>
              )}
            </>
          )}
        </div>
      );
    }

    if (proposal.actionType === 'create_live_session') {
      const p = draftPayload as unknown as CreateLiveSessionActionPayload;
      return (
        <div className="space-y-2 text-xs">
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
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]">
                  {p.scheduledDate} · {p.startTime}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]">
                  {p.durationMinutes} menit
                </span>
                {p.rpsWeek ? (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]">
                    Minggu RPS {p.rpsWeek}
                  </span>
                ) : null}
                <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                  Status: Draf
                </span>
              </div>
              {Array.isArray(p.starterElements) && p.starterElements.length > 0 && (
                <div className="text-[11px] text-[var(--text-ink-3)]">
                  Aktivitas awal ({p.starterElements.length}):{' '}
                  {p.starterElements.map((el) => `${el.title} [${el.type}]`).join(' · ')}
                </div>
              )}
            </>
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
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--brand-tint)] text-[var(--brand-text)]">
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
    (proposal.actionType !== 'update_attendance_cells' ||
      (Array.isArray((draftPayload as { changes?: unknown }).changes) &&
        ((draftPayload as { changes?: unknown[] }).changes?.length ?? 0) > 0));

  return (
    <div className="mt-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 space-y-3 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--brand-text)]">
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{meta.label}</span>
        </div>

        {status === 'pending' && (
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="text-[11px] font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] underline underline-offset-2"
          >
            {editing ? 'Selesai ubah' : 'Ubah cepat'}
          </button>
        )}

        {status === 'executed' && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-success)]">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            Berhasil disimpan
          </span>
        )}

        {status === 'discarded' && (
          <span className="text-[11px] font-medium text-[var(--text-ink-3)]">Dibatalkan</span>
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            {meta.confirmLabel}
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={onDiscard}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Batalkan
          </button>
        </div>
      )}

      {status === 'executing' && (
        <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-ink-3)]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          Menyimpan...
        </div>
      )}

      {status === 'executed' && executedResult && onOpenCreated && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => onOpenCreated(executedResult)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--brand-action)]/30 bg-[var(--brand-tint-soft)] text-[var(--brand-text)] hover:bg-[var(--brand-tint)]"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Buka {executedResult.title}
          </button>
        </div>
      )}
    </div>
  );
};
