import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Calendar as CalendarIcon, Compass, LayoutGrid, Plus, Radio, Users, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { CalendarView } from './CalendarView';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  NotFoundState,
} from './states';
import { useT } from '../i18n';
import { CourseCoverImage } from './course/CourseCoverImage';
import { CourseCatalogPanel } from './courses/CourseCatalogPanel';

const COVER_CHOICES = [
  {
    label: 'Deutsch A1 (Grundstufe)',
    src: '/src/assets/images/course_data_science_1795599364191.jpg',
    color: '#b3261e',
  },
  {
    label: 'Landeskunde & B2',
    src: '/src/assets/images/course_world_history_1795599367208.jpg',
    color: '#0F766E',
  },
  {
    label: 'Grammatik B1',
    src: '/src/assets/images/course_cognitive_psych_1795599365887.jpg',
    color: '#8B5CF6',
  },
  {
    label: 'Alltag & Beruf A2',
    src: '/src/assets/images/course_microeconomics_1795599370256.jpg',
    color: '#F59E0B',
  },
];

export const CoursesDirectoryView: React.FC<{ initialShowCalendar?: boolean }> = ({
  initialShowCalendar = false,
}) => {
  const {
    role,
    courses,
    liveSessions,
    navigate,
    getCourseProgress,
    getCourseStudentAverage,
    getUnreadCountForCourse,
    getNeedsGradingQueue,
    createCourse,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
  } = useLMS();
  const t = useT();

  const [showCalendar, setShowCalendar] = useState(initialShowCalendar);
  const [studentTab, setStudentTab] = useState<'mine' | 'browse'>('mine');
  const [filterId, setFilterId] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [semester, setSemester] = useState('Fall 2026');
  const [scheduleLabel, setScheduleLabel] = useState('Mon, Wed · 09:00 AM');
  const [room, setRoom] = useState('Hall 204');
  const [coverIdx, setCoverIdx] = useState(0);

  useEffect(() => {
    setShowCalendar(Boolean(initialShowCalendar));
  }, [initialShowCalendar]);

  const visibleCourses = useMemo(
    () => (filterId === 'all' ? courses : courses.filter((c) => c.id === filterId)),
    [courses, filterId]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !title.trim()) return;
    const picked = COVER_CHOICES[coverIdx];
    const created = await createCourse({
      code,
      title,
      semester,
      scheduleLabel,
      room,
      accentColor: picked.color,
      coverImage: picked.src,
    });
    if (!created) return;
    setCreateOpen(false);
    setCode('');
    setTitle('');
    navigate({ view: 'course', courseId: created.id, tab: 'ringkasan' });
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
          <p className="text-xs font-semibold text-[var(--text-ink-3)]">{t('coursesDir.semester')}</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-ink)] mt-0.5">
            {role === 'dosen' ? t('coursesDir.titleLecturer') : t('coursesDir.titleStudent')}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label={t('coursesDir.viewMode')}
            className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              onClick={() => setShowCalendar(false)}
              aria-pressed={!showCalendar}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                !showCalendar
                  ? 'bg-[var(--brand-action)] text-white'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{t('coursesDir.list')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'jadwal' })}
              aria-pressed={showCalendar}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                showCalendar
                  ? 'bg-[var(--brand-action)] text-white'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>{t('coursesDir.calendar')}</span>
            </button>
          </div>

          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white shadow-[0_10px_24px_rgba(37,99,235,0.28)] transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t('coursesDir.newCourse')}</span>
            </button>
          )}
        </div>
      </header>

      {role === 'mahasiswa' && !showCalendar && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label={t('coursesDir.studentViewGroup')}
            className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              onClick={() => setStudentTab('mine')}
              aria-pressed={studentTab === 'mine'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 ${
                studentTab === 'mine'
                  ? 'bg-[var(--brand-action)] text-white'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('coursesDir.tab.mine')}</span>
            </button>
            <button
              type="button"
              onClick={() => setStudentTab('browse')}
              aria-pressed={studentTab === 'browse'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 ${
                studentTab === 'browse'
                  ? 'bg-[var(--brand-action)] text-white'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('coursesDir.tab.browse')}</span>
            </button>
          </div>
          {studentTab === 'browse' && (
            <p className="text-xs text-[var(--text-ink-3)]">{t('coursesDir.browseHint')}</p>
          )}
        </div>
      )}

      {role === 'mahasiswa' && !showCalendar && studentTab === 'browse' ? (
        <CourseCatalogPanel />
      ) : workspaceLoading && courses.length === 0 ? (
        <LoadingSkeleton variant="course-list" count={4} label={t('coursesDir.loading')} />
      ) : workspaceError && courses.length === 0 ? (
        workspaceError.code === 'FORBIDDEN' ? (
          <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
        ) : workspaceError.code === 'NOT_FOUND' ? (
          <NotFoundState onBack={() => void refreshWorkspace()} actionLabel={t('coursesDir.reloadCourses')} />
        ) : (
          <ErrorState
            error={workspaceError}
            contextLabel={t('coursesDir.contextLabel')}
            onRetry={refreshWorkspace}
          />
        )
      ) : showCalendar ? (
        <CalendarView embedded />
      ) : courses.length === 0 ? (
        <EmptyState
          title={t('coursesDir.emptyTitle')}
          description={
            role === 'dosen'
              ? t('coursesDir.emptyLecturer')
              : t('coursesDir.emptyStudent')
          }
          icon={BookOpen}
          action={
            role === 'dosen'
              ? { label: t('coursesDir.emptyCreate'), onClick: () => setCreateOpen(true) }
              : { label: t('common.backToHome'), onClick: () => navigate({ view: 'beranda' }) }
          }
        />
      ) : (
        <>

      {/* Horizontal Filter Pills */}
      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setFilterId('all')}
          className={`px-4 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
            filterId === 'all'
              ? 'bg-[var(--brand-action)] text-white shadow-[0_6px_16px_rgba(37,99,235,0.28)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] shadow-[0_6px_18px_rgba(15,23,42,0.05)] hover:text-[var(--text-ink)]'
          }`}
        >
          {t('coursesDir.all', { count: courses.length })}
        </button>
        {courses.map((course) => {
          const active = filterId === course.id;
          return (
            <button
              key={course.id}
              type="button"
              onClick={() => setFilterId(course.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] shadow-[0_6px_16px_rgba(15,23,42,0.2)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] shadow-[0_6px_18px_rgba(15,23,42,0.05)] hover:text-[var(--text-ink)]'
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

      {/* Photo-Forward Floating Bento Course Cards */}
      {visibleCourses.length === 0 ? (
        <EmptyState
          compact
          title={t('coursesDir.noMatchTitle')}
          description={t('coursesDir.noMatchDesc')}
          icon={BookOpen}
          action={{ label: t('coursesDir.showAll'), onClick: () => setFilterId('all') }}
        />
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {visibleCourses.map((course) => {
          const prog = getCourseProgress(course.id);
          const avg = getCourseStudentAverage(course.id);
          const unread = getUnreadCountForCourse(course.id);
          const queueCount = getNeedsGradingQueue(course.id).length;
          const liveNow = liveSessions.find(
            (s) => s.courseId === course.id && s.status === 'live'
          );

          return (
            <div
              key={course.id}
              onClick={() =>
                navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' })
              }
              className="group bento-card p-4 hover:shadow-[0_18px_42px_rgba(15,23,42,0.1)] hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col gap-4"
            >
              {/* Inset Rounded Photo */}
              <div className="relative h-44 rounded-[18px] overflow-hidden bg-[var(--bg-surface-3)]">
                <CourseCoverImage
                  src={course.coverImage}
                  alt={course.title}
                  code={course.code}
                  accentColor={course.accentColor}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

                <div className="absolute top-3 right-3 flex items-center gap-2">
                  {liveNow && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] shadow-sm">
                      <Radio className="w-3 h-3" />
                      {t('coursesDir.live')}
                    </span>
                  )}
                  {role === 'mahasiswa' && unread > 0 && (
                    <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-surface)]/95 text-[var(--brand-text)] shadow-sm">
                      {t('coursesDir.newCount', { count: unread })}
                    </span>
                  )}
                </div>

                <div className="absolute bottom-3.5 left-4 right-4 flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-white/80">
                      {course.code} · {course.meeting.room}
                    </p>
                    <h2 className="text-lg font-bold text-white tracking-tight truncate mt-0.5">
                      {course.title}
                    </h2>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-[var(--bg-surface)]/95 text-[var(--text-ink)] font-mono-tabular text-xs font-bold shrink-0">
                    {prog.percent}%
                  </span>
                </div>
              </div>

              {/* Clean Meta & Quick Pill Links */}
              <div className="px-1 flex-1 flex flex-col justify-between gap-3.5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-[var(--text-ink-3)] font-medium">
                    <span>{course.scheduleLabel}</span>
                    {role === 'mahasiswa' ? (
                      <span className="font-mono-tabular font-semibold text-[var(--text-ink)]">
                        {avg !== null ? t('coursesDir.gradeAvg', { avg }) : t('coursesDir.percentDone', { percent: prog.percent })}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-3 font-mono-tabular text-[var(--text-ink-3)]">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                          {course.enrolledCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                          {t('coursesDir.weeks', { count: course.sections.length })}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="h-2 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${prog.percent}%`,
                        backgroundColor: course.accentColor,
                      }}
                    />
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({ view: 'course', courseId: course.id, tab: 'jadwal' });
                      }}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--brand-tint)] hover:text-[var(--brand-text)] transition-colors whitespace-nowrap"
                    >
                      {t('coursesDir.schedule')}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({
                          view: 'tugas',
                          tab: 'semua',
                          courseId: course.id,
                        });
                      }}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--brand-tint)] hover:text-[var(--brand-text)] transition-colors whitespace-nowrap"
                    >
                      {t('coursesDir.assignments')}
                    </button>
                    {role === 'dosen' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate({ view: 'course', courseId: course.id, tab: 'mahasiswa' });
                        }}
                        className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--brand-tint)] hover:text-[var(--brand-text)] transition-colors whitespace-nowrap"
                      >
                        {t('coursesDir.students')}
                      </button>
                    )}
                  </div>

                  {role === 'dosen' && queueCount > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id });
                      }}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning-tint)] transition-colors whitespace-nowrap"
                    >
                      {t('coursesDir.grading', { count: queueCount })}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}
        </>
      )}

      {/* Create Course Modal */}
      {createOpen && (
        <div className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] rounded-[28px] shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--text-ink)]">{t('coursesDir.createHeading')}</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label={t('common.close')}
                className="w-8 h-8 rounded-full bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-ink-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.code')}
                  </label>
                  <input
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="DAF 202"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.courseTitle')}
                  </label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Deutsch A2 – Konversation"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.term')}
                  </label>
                  <input
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.scheduleLabel')}
                  </label>
                  <input
                    value={scheduleLabel}
                    onChange={(e) => setScheduleLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.room')}
                  </label>
                  <input
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-2">
                  {t('coursesDir.cover')}
                </label>
                <div className="grid grid-cols-4 gap-2.5">
                  {COVER_CHOICES.map((ch, idx) => (
                    <button
                      type="button"
                      key={ch.label}
                      onClick={() => setCoverIdx(idx)}
                      className={`rounded-xl overflow-hidden ring-2 transition-all ${
                        coverIdx === idx ? 'ring-[var(--brand-action)] scale-[1.02]' : 'ring-transparent'
                      }`}
                    >
                      <img
                        src={ch.src}
                        alt={ch.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-14 object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                >
                  {t('coursesDir.create')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
