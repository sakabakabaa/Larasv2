import React, { useState } from 'react';
import { BookOpen, Plus, Radio, Users, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';

const COVER_CHOICES = [
  { label: 'Data & Analytics', src: '/src/assets/images/course_data_science_1795599364191.jpg', color: '#3730A3' },
  { label: 'Humanities', src: '/src/assets/images/course_world_history_1795599367208.jpg', color: '#0F766E' },
  { label: 'Cognitive Science', src: '/src/assets/images/course_cognitive_psych_1795599365887.jpg', color: '#7C3AED' },
  { label: 'Economics', src: '/src/assets/images/course_microeconomics_1795599370256.jpg', color: '#B45309' },
];

export const CoursesDirectoryView: React.FC = () => {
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
  } = useLMS();

  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [semester, setSemester] = useState('Ganjil 2026/2027');
  const [scheduleLabel, setScheduleLabel] = useState('Mon, Wed · 09:00 AM');
  const [room, setRoom] = useState('Hall 204');
  const [coverIdx, setCoverIdx] = useState(0);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !title.trim()) return;
    const picked = COVER_CHOICES[coverIdx];
    const created = createCourse({
      code,
      title,
      semester,
      scheduleLabel,
      room,
      accentColor: picked.color,
      coverImage: picked.src,
    });
    setCreateOpen(false);
    setCode('');
    setTitle('');
    navigate({ view: 'course', courseId: created.id, tab: 'overview' });
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Ganjil 2026/2027
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900 mt-1">
            {role === 'dosen' ? 'Courses you teach' : 'Your enrolled courses'}
          </h1>
        </div>
        {role === 'dosen' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            New Course
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {courses.map((course) => {
          const prog = getCourseProgress(course.id);
          const avg = getCourseStudentAverage(course.id);
          const unread = getUnreadCountForCourse(course.id);
          const queueCount = getNeedsGradingQueue(course.id).length;
          const liveNow = liveSessions.find((s) => s.courseId === course.id && s.status === 'live');

          return (
            <div
              key={course.id}
              onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'overview' })}
              className="bg-white border border-gray-200 rounded-xl overflow-hidden hover:border-gray-300 transition-colors cursor-pointer flex flex-col"
            >
              <div className="h-32 relative overflow-hidden bg-gray-100">
                <img src={course.coverImage} alt={course.title} className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-gray-950/75 via-gray-950/20 to-transparent" />
                <div className="absolute top-3 right-3 flex items-center gap-1.5">
                  {liveNow && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-600 text-white">
                      <Radio className="w-3 h-3" />
                      Live Now
                    </span>
                  )}
                  {role === 'mahasiswa' && unread > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-600 text-white">
                      {unread} new
                    </span>
                  )}
                </div>
                <div className="absolute bottom-3 left-4 right-4">
                  <p className="text-[11px] font-mono text-white/85 uppercase tracking-wider">
                    {course.code} · {course.semester}
                  </p>
                  <h2 className="text-lg font-semibold text-white truncate">{course.title}</h2>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-gray-600">
                    <span>{course.scheduleLabel}</span>
                    <span>{course.meeting.room}</span>
                  </div>
                  {role === 'mahasiswa' ? (
                    <>
                      <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${prog.percent}%`, backgroundColor: course.accentColor }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs text-gray-500 tabular-nums">
                        <span>{prog.percent}% complete</span>
                        <span className="font-mono font-medium text-gray-900">
                          {avg !== null ? `Grade: ${avg}%` : 'No grades released'}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-4 text-xs text-gray-600 tabular-nums pt-1">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-gray-400" />
                        {course.enrolledCount} students
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5 text-gray-400" />
                        {course.sections.length} RPS weeks · {course.cpmkOutcomes.length} CPMK
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({ view: 'course', courseId: course.id, tab: 'live' });
                      }}
                      className="px-2.5 py-1 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                    >
                      Live Class
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({ view: 'course', courseId: course.id, tab: 'assignments' });
                      }}
                      className="px-2.5 py-1 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                    >
                      Tugas
                    </button>
                    {role === 'dosen' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate({ view: 'course', courseId: course.id, tab: 'roster' });
                        }}
                        className="px-2.5 py-1 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                      >
                        Roster
                      </button>
                    )}
                  </div>

                  {role === 'dosen' && queueCount > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({ view: 'grading', courseId: course.id });
                      }}
                      className="px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200/80 hover:bg-amber-100 whitespace-nowrap"
                    >
                      Grade ({queueCount})
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create Course Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-900">Create new course</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Course code</label>
                  <input
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="GERM 202"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gray-700 mb-1">Course title</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Academic German & Scientific Reading"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Semester</label>
                  <input
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Schedule</label>
                  <input
                    value={scheduleLabel}
                    onChange={(e) => setScheduleLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Room</label>
                  <input
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1.5">Course thumbnail</label>
                <div className="grid grid-cols-4 gap-2">
                  {COVER_CHOICES.map((ch, idx) => (
                    <button
                      type="button"
                      key={ch.label}
                      onClick={() => setCoverIdx(idx)}
                      className={`rounded-lg overflow-hidden border-2 transition-colors ${
                        coverIdx === idx ? 'border-indigo-700' : 'border-transparent'
                      }`}
                    >
                      <img src={ch.src} alt={ch.label} className="w-full h-14 object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800"
                >
                  Create Course
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
