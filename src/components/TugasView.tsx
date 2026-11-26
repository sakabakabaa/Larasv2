import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  FileText,
  GraduationCap,
  Plus,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { AssignmentCategory } from '../types/lms';
import { api } from '../data/api';
import {
  getEffectiveScore,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { GradingQueueView } from './GradingQueueView';
import { TugasList, type TugasListItem } from './TugasList';
import { daysUntil } from '../shared/tugasList';
import { GlobalGradesView } from './GlobalGradesView';
import { ErrorState, ForbiddenState, LoadingSkeleton } from './states';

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
    route,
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

  // Re-sync the tab and class filter on every navigation to this view, including
  // clicking "Tugas" in the sidebar while a different tab is open. Depending on
  // `route` (a new object per navigation) instead of the initial* props means the
  // sidebar always lands on the default list, not the last tab the user left open.
  useEffect(() => {
    setActiveTab(
      role === 'dosen' && initialTab === 'perlu_dinilai'
        ? 'perlu_dinilai'
        : role === 'mahasiswa' && initialTab === 'nilai'
        ? 'nilai'
        : 'semua'
    );
    setCourseFilter(initialCourseId ?? 'all');
    if (initialCourseId) setTargetCourseId(initialCourseId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, role]);

  const queueTotal = getNeedsGradingQueue(
    courseFilter === 'all' ? undefined : courseFilter
  ).length;

  const todayIso = api.schedule.getTodayIso();

  const listItems = useMemo<TugasListItem[]>(() => {
    return assignments.map((asg) => {
      const course = getCourseById(asg.courseId);
      const base = {
        id: asg.id,
        courseId: asg.courseId,
        courseCode: course?.code ?? asg.courseId,
        accentColor: course?.accentColor,
        title: asg.title,
        category: asg.category,
        dueDate: asg.dueDate,
        dueTime: asg.dueTime,
        points: asg.points,
      };

      if (role === 'dosen') {
        const needsGrading = getNeedsGradingQueue(asg.courseId, asg.id).length;
        const submitted = submissions.filter(
          (s) =>
            s.assignmentId === asg.id && (s.status === 'submitted' || s.status === 'graded')
        ).length;
        return {
          ...base,
          needsGrading,
          submitted,
          enrolled: Math.max(course?.enrolledCount ?? 0, submitted),
          attention: needsGrading > 0,
          done: needsGrading === 0 && asg.dueDate < todayIso,
        };
      }

      const sub = getStudentSubmission(asg.id);
      const status = getStudentAssignmentStatus(asg, sub);
      const effectiveScore = sub?.released ? getEffectiveScore(sub) : undefined;
      const isHiddenGraded = Boolean(sub?.status === 'graded' && !sub.released);
      const done = sub?.status === 'submitted' || sub?.status === 'graded';
      return {
        ...base,
        needsGrading: 0,
        submitted: 0,
        enrolled: 0,
        attention: !done && daysUntil(todayIso, asg.dueDate) <= 1,
        done,
        statusLabel: status.label,
        statusTone: status.tone,
        scoreLabel:
          effectiveScore !== undefined
            ? `${effectiveScore}/${asg.points}`
            : isHiddenGraded
            ? 'Menunggu rilis'
            : `${asg.points} poin`,
      };
    });
  }, [assignments, role, submissions, todayIso, getCourseById, getStudentSubmission, getNeedsGradingQueue]);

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

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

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
              <span>Semua Tugas ({listItems.length})</span>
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

      {/* Course Filter Pills (grading queue only; the list has its own filter bar) */}
      {activeTab === 'perlu_dinilai' && (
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
        <LoadingSkeleton variant="list" count={6} label="Memuat daftar tugas..." />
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
      ) : (
        <TugasList
          items={listItems}
          role={role === 'dosen' ? 'dosen' : 'mahasiswa'}
          courses={courses.map((c) => ({ id: c.id, code: c.code }))}
          courseFilter={courseFilter}
          onCourseFilterChange={setCourseFilter}
          todayIso={todayIso}
          onOpen={(item) =>
            navigate({ view: 'assignment', courseId: item.courseId, assignmentId: item.id })
          }
          onCreate={role === 'dosen' ? () => setCreateOpen(true) : undefined}
        />
      )}

      {/* Quick Create Assignment Modal (Dosen) */}
      {createOpen && role === 'dosen' && (
        <div className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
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
