import React from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FilePlus2,
  FolderOpen,
  Radio,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { TODAY_ISO } from '../data/seedData';
import {
  daysBetween,
  formatDueLabel,
  getEffectiveScore,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';

export const HomeDashboard: React.FC = () => {
  const {
    authUser,
    role,
    courses,
    assignments,
    submissions,
    liveSessions,
    recommendations,
    agentTasks,
    students,
    currentStudent,
    navigate,
    getCourseById,
    getStudentSubmission,
    getCourseProgress,
    getCourseStudentAverage,
    getUnreadCountForCourse,
    getNeedsGradingQueue,
    updateRecommendationStatus,
    updateAgentTaskStatus,
    checkInLiveSession,
  } = useLMS();

  const firstName = (authUser?.name ?? 'User').split(' ')[0];

  // Live sessions sorted with 'live' first, then 'scheduled'
  const activeLiveSessions = [...liveSessions]
    .filter((s) => s.status === 'live' || s.status === 'scheduled')
    .sort((a, b) => (a.status === 'live' ? -1 : b.status === 'live' ? 1 : a.scheduledDate.localeCompare(b.scheduledDate)));

  const nextLiveClass = activeLiveSessions[0];

  // ==========================================
  // DOSEN (LECTURER) HOME DASHBOARD
  // ==========================================
  if (role === 'dosen') {
    const gradingQueue = getNeedsGradingQueue();
    const pendingRecs = recommendations.filter((r) => r.status === 'pending');
    const pendingTasks = agentTasks.filter((t) => t.status === 'awaiting_approval');
    const unreleasedGradedCount = submissions.filter((s) => s.status === 'graded' && !s.released).length;

    return (
      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-8">
        {/* Header & Quick Actions */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
              Tuesday, October 13 · Lecturer Dashboard
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900 mt-1">
              Good morning, {authUser?.name}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {nextLiveClass && (
              <button
                type="button"
                onClick={() =>
                  navigate({ view: 'builder', courseId: nextLiveClass.courseId, sessionId: nextLiveClass.id })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Wrench className="w-4 h-4 shrink-0" />
                Activity Builder
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate({ view: 'grading' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-white text-gray-800 border border-gray-200 hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="w-4 h-4 shrink-0 text-indigo-700" />
              Grade ({gradingQueue.length})
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'files' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-white text-gray-800 border border-gray-200 hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-4 h-4 shrink-0 text-gray-600" />
              Berkas
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'ai_hub' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-white text-gray-800 border border-gray-200 hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4 shrink-0 text-indigo-700" />
              AI Studio
            </button>
          </div>
        </header>

        {/* Next Class Highlight Banner */}
        {nextLiveClass && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-200/80 flex items-center justify-center shrink-0">
                <Radio className="w-5 h-5 text-indigo-700" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/80 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                    {nextLiveClass.status === 'live' ? 'Next Class · Live Now' : 'Next Scheduled Class'}
                  </span>
                  <span className="text-xs font-mono text-gray-500 tabular-nums">
                    {getCourseById(nextLiveClass.courseId)?.code} · {nextLiveClass.startTime}
                  </span>
                  <span className="text-xs text-gray-500">
                    {Object.keys(nextLiveClass.attempts).length} / {students.length} checked in
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-semibold text-gray-900 mt-1 truncate">
                  {nextLiveClass.title}
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  {nextLiveClass.joinWindowLabel} · {nextLiveClass.elements.length} activities ready
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  navigate({ view: 'builder', courseId: nextLiveClass.courseId, sessionId: nextLiveClass.id })
                }
                className="px-3.5 py-2 rounded-lg text-sm font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0"
              >
                Edit Activities
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate({ view: 'live_class', courseId: nextLiveClass.courseId, sessionId: nextLiveClass.id })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0"
              >
                Monitor Live Class
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </section>
        )}

        {/* Two-column operational zone: Grading Queue + AI Drafts Waiting for Approval */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Work Waiting to Be Graded */}
          <section className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-gray-900">Work waiting to be graded</h2>
                <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                  {gradingQueue.length} items in queue
                  {unreleasedGradedCount > 0 ? ` · ${unreleasedGradedCount} graded awaiting release` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate({ view: 'grading' })}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap shrink-0"
              >
                Open queue →
              </button>
            </div>

            <div className="divide-y divide-gray-100 flex-1">
              {gradingQueue.length === 0 ? (
                <div className="p-8 text-center">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                  <p className="text-sm font-medium text-gray-900 mt-2">All work graded & released</p>
                </div>
              ) : (
                gradingQueue.slice(0, 5).map((sub) => {
                  const asg = assignments.find((a) => a.id === sub.assignmentId);
                  const course = getCourseById(sub.courseId);
                  const stu = students.find((s) => s.id === sub.studentId);
                  if (!asg || !course) return null;
                  const isUnreleased = sub.status === 'graded' && !sub.released;
                  return (
                    <div
                      key={sub.id}
                      onClick={() =>
                        navigate({
                          view: 'grading',
                          courseId: sub.courseId,
                          assignmentId: sub.assignmentId,
                          submissionId: sub.id,
                        })
                      }
                      className="px-5 py-3.5 hover:bg-gray-50/80 transition-colors cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: course.accentColor }}
                          />
                          <p className="text-sm font-medium text-gray-900 truncate">{asg.title}</p>
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5 truncate">
                          {stu?.name} ({stu?.nim}) · {course.code}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 ${
                          isUnreleased
                            ? 'bg-indigo-50 text-indigo-800 border border-indigo-200/80'
                            : 'bg-amber-50 text-amber-800 border border-amber-200/80'
                        }`}
                      >
                        {isUnreleased ? 'Ready to release' : 'Needs grading'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* AI Drafts & Recommendations Waiting for Approval */}
          <section className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-gray-900">AI drafts waiting for approval</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Nothing is published to students until you approve it
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate({ view: 'ai_hub' })}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap shrink-0"
              >
                AI Studio →
              </button>
            </div>

            <div className="divide-y divide-gray-100 flex-1">
              {pendingTasks.map((task) => (
                <div key={task.id} className="px-5 py-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-indigo-50 text-indigo-800 border border-indigo-200/80">
                          Agent Draft
                        </span>
                        <span className="text-xs font-mono text-gray-500">
                          {getCourseById(task.courseId)?.code}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-gray-900 mt-1">{task.title}</p>
                      <p className="text-xs text-gray-600 mt-0.5 line-clamp-2">{task.summary}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateAgentTaskStatus(task.id, 'approved')}
                      className="px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 transition-colors whitespace-nowrap"
                    >
                      Approve Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => updateAgentTaskStatus(task.id, 'discarded')}
                      className="px-2.5 py-1 rounded-md text-xs font-medium border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap"
                    >
                      Discard
                    </button>
                  </div>
                </div>
              ))}

              {pendingRecs.slice(0, 2).map((rec) => (
                <div key={rec.id} className="px-5 py-3.5 space-y-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200/80">
                        Recommendation
                      </span>
                      <span className="text-xs font-mono text-gray-500">
                        {getCourseById(rec.courseId)?.code}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-gray-900 mt-1">{rec.title}</p>
                    <p className="text-xs text-gray-600 mt-0.5">{rec.detail}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateRecommendationStatus(rec.id, 'approved')}
                      className="px-2.5 py-1 rounded-md text-xs font-medium bg-gray-900 text-white hover:bg-gray-800 transition-colors whitespace-nowrap"
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRecommendationStatus(rec.id, 'dismissed')}
                      className="px-2.5 py-1 rounded-md text-xs font-medium border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}

              {pendingTasks.length === 0 && pendingRecs.length === 0 && (
                <div className="p-8 text-center">
                  <Sparkles className="w-6 h-6 text-gray-400 mx-auto" />
                  <p className="text-sm font-medium text-gray-900 mt-2">No pending AI drafts</p>
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'ai_hub' })}
                    className="mt-3 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
                  >
                    Open AI Studio
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Course Health Summary */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">Your courses · Health summary</h2>
            <button
              type="button"
              onClick={() => navigate({ view: 'courses' })}
              className="text-xs font-medium text-indigo-700 hover:text-indigo-800"
            >
              Manage all courses →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courses.map((course) => {
              const queueCount = getNeedsGradingQueue(course.id).length;
              const courseSubs = submissions.filter((s) => s.courseId === course.id);
              const missingCount = courseSubs.filter((s) => s.status === 'missing').length;
              const courseLive = liveSessions.find((ls) => ls.courseId === course.id && ls.status === 'live');
              return (
                <div
                  key={course.id}
                  onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'overview' })}
                  className="bg-white border border-gray-200 rounded-xl overflow-hidden hover:border-gray-300 transition-colors cursor-pointer flex flex-col"
                >
                  <div className="h-28 relative overflow-hidden bg-gray-100">
                    <img src={course.coverImage} alt={course.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-gray-950/75 via-gray-950/20 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-mono text-white/85 uppercase tracking-wider">
                          {course.code} · {course.semester}
                        </p>
                        <h3 className="text-base font-semibold text-white truncate">{course.title}</h3>
                      </div>
                      {courseLive && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500 text-white whitespace-nowrap shrink-0">
                          Live Now
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-4 flex items-center justify-between gap-3 text-xs text-gray-600">
                    <div className="flex items-center gap-4 tabular-nums">
                      <span>{course.enrolledCount} students</span>
                      <span>{course.sections.length} RPS weeks</span>
                      {missingCount > 0 && (
                        <span className="text-rose-700 font-medium">{missingCount} missing</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {queueCount > 0 ? (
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
                      ) : (
                        <span className="text-emerald-700 font-medium">All graded</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // ==========================================
  // MAHASISWA (STUDENT) HOME DASHBOARD
  // ==========================================
  const upcomingAssignments = assignments
    .map((asg) => ({ asg, sub: getStudentSubmission(asg.id) }))
    .filter(({ sub }) => !sub || sub.status === 'not_started' || sub.status === 'missing')
    .sort((a, b) => a.asg.dueDate.localeCompare(b.asg.dueDate));

  const recentReleased = submissions
    .filter((s) => s.studentId === currentStudent.id && s.status === 'graded' && s.released)
    .slice(0, 4);

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-8">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Tuesday, October 13 · NIM {currentStudent.nim}
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900 mt-1">
            Welcome back, {firstName}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate({ view: 'practice' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            Practice & AI
          </button>
          <button
            type="button"
            onClick={() => navigate({ view: 'calendar' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-white text-gray-800 border border-gray-200 hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Clock className="w-4 h-4 shrink-0 text-gray-500" />
            Kalender
          </button>
        </div>
      </header>

      {/* Next Live Class Highlight */}
      {nextLiveClass && (
        <section className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5 text-emerald-700" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                  {nextLiveClass.joinWindowOpen ? 'Check-In Window Open' : 'Next Scheduled Class'}
                </span>
                <span className="text-xs font-mono text-gray-500 tabular-nums">
                  {getCourseById(nextLiveClass.courseId)?.code} · {nextLiveClass.startTime}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-semibold text-gray-900 mt-1 truncate">
                {nextLiveClass.title}
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {nextLiveClass.joinWindowLabel} · Answers autosave across tabs & reconnects
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!nextLiveClass.attempts[currentStudent.id] && nextLiveClass.joinWindowOpen) {
                checkInLiveSession(nextLiveClass.id);
              }
              navigate({ view: 'live_class', courseId: nextLiveClass.courseId, sessionId: nextLiveClass.id });
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0"
          >
            {nextLiveClass.attempts[currentStudent.id]?.submittedAt
              ? 'View Live Results'
              : nextLiveClass.attempts[currentStudent.id]
              ? 'Continue Live Class'
              : 'Check In & Join'}
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </section>
      )}

      {/* Two-column: Up Next Assignments + Recent Released Grades & Practice Suggestion */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Up Next Assignments */}
        <section className="lg:col-span-2 bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-base font-semibold text-gray-900">Up Next · Tugas</h2>
            <span className="text-xs font-mono text-gray-500 tabular-nums">
              {upcomingAssignments.length} remaining
            </span>
          </div>

          <div className="divide-y divide-gray-100">
            {upcomingAssignments.length === 0 ? (
              <div className="p-8 text-center">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                <p className="text-sm font-medium text-gray-900 mt-2">All caught up on assignments</p>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'practice' })}
                  className="mt-3 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
                >
                  Start a practice session
                </button>
              </div>
            ) : (
              upcomingAssignments.map(({ asg, sub }) => {
                const course = getCourseById(asg.courseId);
                if (!course) return null;
                const status = getStudentAssignmentStatus(asg, sub);
                const diff = daysBetween(TODAY_ISO, asg.dueDate);
                return (
                  <div
                    key={asg.id}
                    onClick={() => navigate({ view: 'assignment', courseId: asg.courseId, assignmentId: asg.id })}
                    className="px-5 py-3.5 hover:bg-gray-50/80 transition-colors cursor-pointer flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: course.accentColor }}
                        />
                        <p className="text-sm font-medium text-gray-900 truncate">{asg.title}</p>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                        {course.code} · {formatDueLabel(asg.dueDate, asg.dueTime)} · {asg.points} pts
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${getStatusPillClasses(
                          status.tone
                        )}`}
                      >
                        {status.label}
                      </span>
                      <span className="text-xs font-medium text-indigo-700 hidden sm:inline">
                        {diff < 0 ? 'Hand In Late →' : 'Hand In →'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: Recent Released Grades + Practice Suggestion */}
        <div className="space-y-6">
          <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-900">Recent grades & feedback</h2>
              <button
                type="button"
                onClick={() => navigate({ view: 'grades' })}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-800"
              >
                All grades
              </button>
            </div>
            <div className="divide-y divide-gray-100">
              {recentReleased.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500">No released grades yet.</div>
              ) : (
                recentReleased.map((sub) => {
                  const asg = assignments.find((a) => a.id === sub.assignmentId);
                  const course = getCourseById(sub.courseId);
                  const eff = getEffectiveScore(sub);
                  if (!asg || !course || eff === undefined) return null;
                  const pct = Math.round((eff / asg.points) * 100);
                  return (
                    <div
                      key={sub.id}
                      onClick={() => navigate({ view: 'assignment', courseId: sub.courseId, assignmentId: asg.id })}
                      className="px-5 py-3 hover:bg-gray-50 cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{asg.title}</p>
                        <p className="text-xs text-gray-500 flex items-center gap-1.5 mt-0.5">
                          <span>{course.code}</span>
                          {!sub.feedbackReadAt && sub.feedback && (
                            <span className="inline-flex items-center gap-1 text-indigo-700 font-medium">
                              · Unread feedback
                            </span>
                          )}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-emerald-700 tabular-nums shrink-0">
                        {pct}%
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-indigo-700">
              <Sparkles className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-semibold text-gray-900">Practice suggestion</h2>
            </div>
            <p className="text-xs text-gray-600 leading-relaxed">
              Review <strong>Missing Data & Imputation</strong> (DATA 201) with a 3-question bilingual quiz or practice speaking your oral summary.
            </p>
            <button
              type="button"
              onClick={() => navigate({ view: 'practice', courseId: 'crs-data' })}
              className="w-full py-2 px-3 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-800 border border-indigo-200/80 hover:bg-indigo-100 transition-colors"
            >
              Open Practice & AI →
            </button>
          </section>
        </div>
      </div>

      {/* Your Courses */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">Your courses</h2>
          <button
            type="button"
            onClick={() => navigate({ view: 'courses' })}
            className="text-xs font-medium text-indigo-700 hover:text-indigo-800"
          >
            View all →
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {courses.map((course) => {
            const prog = getCourseProgress(course.id);
            const avg = getCourseStudentAverage(course.id);
            const unread = getUnreadCountForCourse(course.id);
            return (
              <div
                key={course.id}
                onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'overview' })}
                className="bg-white border border-gray-200 rounded-xl overflow-hidden hover:border-gray-300 transition-colors cursor-pointer"
              >
                <div className="h-28 relative overflow-hidden bg-gray-100">
                  <img src={course.coverImage} alt={course.title} className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-gray-950/75 via-gray-950/20 to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono text-white/85 uppercase tracking-wider">
                        {course.code} · {course.instructor}
                      </p>
                      <h3 className="text-base font-semibold text-white truncate">{course.title}</h3>
                    </div>
                    {unread > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-600 text-white whitespace-nowrap shrink-0">
                        {unread} new
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-gray-600">
                    <span className="truncate">{course.nextClassLabel}</span>
                    <span className="font-mono font-medium text-gray-900 tabular-nums shrink-0">
                      {avg !== null ? `${avg}% avg` : `${prog.percent}% done`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${prog.percent}%`, backgroundColor: course.accentColor }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-gray-500 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5" />
                      {prog.completed}/{prog.total} items completed
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({ view: 'practice', courseId: course.id });
                      }}
                      className="text-indigo-700 hover:underline font-medium inline-flex items-center gap-1"
                    >
                      <FilePlus2 className="w-3 h-3" />
                      Course AI
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
