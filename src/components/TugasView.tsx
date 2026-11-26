import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  GraduationCap,
  Plus,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { AssignmentCategory } from '../types/lms';
import { api } from '../data/api';
import {
  formatDueLabel,
  getEffectiveScore,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { GradingQueueView } from './GradingQueueView';
import { GlobalGradesView } from './GlobalGradesView';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from './states';

interface TugasViewProps {
  initialTab?: 'semua' | 'perlu_dinilai' | 'nilai';
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
}

export const TugasView: React.FC<TugasViewProps> = ({
  initialTab = 'semua',
  initialCourseId,
  initialAssignmentId,
  initialSubmissionId,
}) => {
  const {
    role,
    courses,
    assignments,
    submissions,
    getCourseById,
    getStudentSubmission,
    getNeedsGradingQueue,
    addAssignment,
    navigate,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
  } = useLMS();

  const [activeTab, setActiveTab] = useState<'semua' | 'perlu_dinilai' | 'nilai'>(
    role === 'dosen' && initialTab === 'perlu_dinilai'
      ? 'perlu_dinilai'
      : role === 'mahasiswa' && initialTab === 'nilai'
      ? 'nilai'
      : 'semua'
  );
  const [courseFilter, setCourseFilter] = useState<string>(initialCourseId ?? 'all');

  // Quick Create Assignment modal for dosen
  const [createOpen, setCreateOpen] = useState(false);
  const [targetCourseId, setTargetCourseId] = useState<string>(
    initialCourseId ?? courses[0]?.id ?? 'data-101'
  );
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AssignmentCategory>('Assignments');
  const [dueDate, setDueDate] = useState(() => api.schedule.getTodayIso());
  const [dueTime, setDueTime] = useState('23:59');
  const [points, setPoints] = useState(100);
  const [brief, setBrief] = useState('');

  useEffect(() => {
    if (role === 'dosen' && initialTab === 'perlu_dinilai') {
      setActiveTab('perlu_dinilai');
    } else if (role === 'mahasiswa' && initialTab === 'nilai') {
      setActiveTab('nilai');
    } else if (activeTab === 'perlu_dinilai' && role !== 'dosen') {
      setActiveTab('semua');
    }
  }, [initialTab, role]);

  useEffect(() => {
    if (initialCourseId) {
      setCourseFilter(initialCourseId);
      setTargetCourseId(initialCourseId);
    }
  }, [initialCourseId]);

  const queueTotal = getNeedsGradingQueue(
    courseFilter === 'all' ? undefined : courseFilter
  ).length;

  const filteredAssignments = useMemo(() => {
    return assignments
      .filter((a) => courseFilter === 'all' || a.courseId === courseFilter)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [assignments, courseFilter]);

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !targetCourseId) return;
    const created = await addAssignment(targetCourseId, {
      title: title.trim(),
      category,
      dueDate,
      dueTime,
      points,
      allowedAttempts: 2,
      brief: brief.trim() || 'Selesaikan tugas sesuai panduan di kelas.',
      instructions: [],
      criteria: [
        { title: 'Ketepatan Konsep', maxPoints: Math.round(points * 0.5) },
        { title: 'Analisis & Kejelasan', maxPoints: points - Math.round(points * 0.5) },
      ],
    });
    if (!created) return;
    setCreateOpen(false);
    setTitle('');
    setBrief('');
    navigate({ view: 'assignment', courseId: created.courseId, assignmentId: created.id });
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-5 pb-12 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--text-ink-3)]">
            {role === 'dosen' ? 'Semua Kelas · Tugas & Penilaian' : 'Semua Kelas · Tugas & Nilai'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-ink)] mt-0.5">
            Tugas
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Tampilan Tugas"
            className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'semua'}
              onClick={() => setActiveTab('semua')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'semua'
                  ? 'bg-[var(--brand-action)] text-white'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Semua Tugas ({filteredAssignments.length})</span>
            </button>

            {role === 'dosen' ? (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'perlu_dinilai'}
                onClick={() => setActiveTab('perlu_dinilai')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'perlu_dinilai'
                    ? 'bg-[var(--brand-action)] text-white'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Perlu dinilai</span>
                {queueTotal > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold ${
                      activeTab === 'perlu_dinilai'
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    }`}
                  >
                    {queueTotal}
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'nilai'}
                onClick={() => setActiveTab('nilai')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'nilai'
                    ? 'bg-[var(--brand-action)] text-white'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>Ringkasan Nilai</span>
              </button>
            )}
          </div>

          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white shadow-[0_8px_20px_rgba(179,38,30,0.24)] transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Buat Tugas</span>
            </button>
          )}
        </div>
      </header>

      {/* Course Filter Pills */}
      {activeTab !== 'nilai' && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setCourseFilter('all')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
              courseFilter === 'all'
                ? 'bg-[var(--brand-action)] text-white shadow-sm'
                : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border border-[var(--border-subtle)] hover:text-[var(--text-ink)]'
            }`}
          >
            Semua Kelas ({assignments.length})
          </button>
          {courses.map((course) => {
            const active = courseFilter === course.id;
            return (
              <button
                key={course.id}
                type="button"
                onClick={() => setCourseFilter(course.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--control-dark)] text-[var(--on-control-dark)] border border-[var(--border-strong)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border border-[var(--border-subtle)] hover:text-[var(--text-ink)]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: course.accentColor }}
                />
                <span>{course.code}</span>
              </button>
            );
          })}
        </div>
      )}

      {activeTab === 'perlu_dinilai' && role === 'dosen' ? (
        workspaceLoading && assignments.length === 0 ? (
          <LoadingSkeleton variant="list" count={3} label="Memuat antrean penilaian..." />
        ) : workspaceError && assignments.length === 0 ? (
          workspaceError.code === 'FORBIDDEN' ? (
            <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
          ) : (
            <ErrorState
              error={workspaceError}
              contextLabel="antrean penilaian"
              onRetry={refreshWorkspace}
            />
          )
        ) : (
          <GradingQueueView
            initialCourseId={courseFilter === 'all' ? undefined : courseFilter}
            initialAssignmentId={initialAssignmentId}
            initialSubmissionId={initialSubmissionId}
          />
        )
      ) : activeTab === 'nilai' && role === 'mahasiswa' ? (
        <GlobalGradesView />
      ) : workspaceLoading && assignments.length === 0 ? (
        <LoadingSkeleton variant="card-grid" count={4} label="Memuat daftar tugas..." />
      ) : workspaceError && assignments.length === 0 ? (
        workspaceError.code === 'FORBIDDEN' ? (
          <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
        ) : (
          <ErrorState
            error={workspaceError}
            contextLabel="daftar tugas"
            onRetry={refreshWorkspace}
          />
        )
      ) : filteredAssignments.length === 0 ? (
        <EmptyState
          title="Belum ada tugas pada filter ini"
          description={
            role === 'dosen'
              ? 'Pilih kelas lain atau buat tugas baru untuk mulai menerima pengumpulan mahasiswa.'
              : 'Belum ada tugas yang tersedia untuk kelas yang dipilih.'
          }
          icon={FileText}
          action={
            role === 'dosen'
              ? { label: 'Buat Tugas Baru', onClick: () => setCreateOpen(true) }
              : courseFilter !== 'all'
              ? { label: 'Tampilkan Semua Kelas', onClick: () => setCourseFilter('all') }
              : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAssignments.map((asg) => {
            const course = getCourseById(asg.courseId);
            const sub = role === 'mahasiswa' ? getStudentSubmission(asg.id) : undefined;
            const studentStatus =
              role === 'mahasiswa' ? getStudentAssignmentStatus(asg, sub) : null;
            const asgQueueCount =
              role === 'dosen' ? getNeedsGradingQueue(asg.courseId, asg.id).length : 0;
            const totalSubmitted =
              role === 'dosen'
                ? submissions.filter(
                    (s) =>
                      s.assignmentId === asg.id &&
                      (s.status === 'submitted' || s.status === 'graded')
                  ).length
                : 0;
            const effectiveScore = sub?.released ? getEffectiveScore(sub) : undefined;
            const isHiddenGraded = Boolean(sub?.status === 'graded' && !sub.released);

            return (
              <div
                key={asg.id}
                onClick={() =>
                  navigate({ view: 'assignment', courseId: asg.courseId, assignmentId: asg.id })
                }
                className="bento-card p-5 hover:shadow-[0_14px_34px_rgba(15,23,42,0.09)] hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-ink-3)]">
                      {course && (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: course.accentColor }}
                        />
                      )}
                      <span>{course?.code ?? asg.courseId}</span>
                      <span>·</span>
                      <span>{asg.category}</span>
                    </span>

                    {role === 'dosen' ? (
                      asgQueueCount > 0 ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCourseFilter(asg.courseId);
                            setActiveTab('perlu_dinilai');
                          }}
                          className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:opacity-90"
                        >
                          {asgQueueCount} perlu dinilai
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                          <CheckCircle2 className="w-3 h-3" />
                          Selesai dinilai
                        </span>
                      )
                    ) : (
                      studentStatus && (
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${getStatusPillClasses(
                            studentStatus.tone
                          )}`}
                        >
                          {studentStatus.label}
                        </span>
                      )
                    )}
                  </div>

                  <h2 className="text-base font-bold text-[var(--text-ink)] leading-snug">
                    {asg.title}
                  </h2>
                  <p className="text-xs text-[var(--text-ink-3)] line-clamp-2">{asg.brief}</p>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-ink-3)] font-medium">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatDueLabel(asg.dueDate, asg.dueTime)}</span>
                  </span>

                  {role === 'dosen' ? (
                    <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">
                      {totalSubmitted} terkumpul · {asg.points} poin
                    </span>
                  ) : (
                    <span className="font-mono-tabular font-semibold text-[var(--text-ink)]">
                      {effectiveScore !== undefined
                        ? `${effectiveScore}/${asg.points}`
                        : isHiddenGraded
                        ? 'Menunggu rilis nilai'
                        : `${asg.points} poin`}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Create Assignment Modal (Dosen) */}
      {createOpen && role === 'dosen' && (
        <div className="fixed inset-0 z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAssignment}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--text-ink)]">Buat Tugas Baru</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Tutup modal"
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  Kelas
                </label>
                <select
                  value={targetCourseId}
                  onChange={(e) => setTargetCourseId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  Kategori
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AssignmentCategory)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
                >
                  <option value="Assignments">Tugas</option>
                  <option value="Labs">Praktikum</option>
                  <option value="Quizzes">Kuis</option>
                  <option value="Exams">Ujian</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                Judul tugas
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Analisis Kasus Minggu 5"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  Tenggat tanggal
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular text-[var(--text-ink)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  Jam
                </label>
                <input
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular text-[var(--text-ink)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  Poin
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={points}
                  onChange={(e) => setPoints(Number(e.target.value) || 100)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular text-[var(--text-ink)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                Ringkasan instruksi
              </label>
              <textarea
                rows={3}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="Tuliskan tujuan tugas dan berkas yang harus dikumpulkan mahasiswa."
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white"
              >
                Simpan Tugas
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
