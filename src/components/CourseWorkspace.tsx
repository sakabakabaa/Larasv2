import React from 'react';
import { ArrowLeft, ClipboardCheck, Sparkles } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { CourseTab } from '../types/lms';
import { CourseOverviewTab } from './CourseOverviewTab';
import { CourseLiveTab } from './CourseLiveTab';
import { CourseAssignmentsTab } from './CourseAssignmentsTab';
import { CourseGradesTab } from './CourseGradesTab';
import { CourseRosterTab } from './CourseRosterTab';
import { CourseFilesView } from './CourseFilesView';
import { CourseQATab } from './CourseQATab';

interface CourseWorkspaceProps {
  courseId: string;
  activeTab: CourseTab;
  openLessonId?: string;
}

export const CourseWorkspace: React.FC<CourseWorkspaceProps> = ({
  courseId,
  activeTab,
  openLessonId,
}) => {
  const {
    role,
    getCourseById,
    getCourseProgress,
    getNeedsGradingQueue,
    liveSessions,
    navigate,
  } = useLMS();

  const course = getCourseById(courseId);
  if (!course) {
    return (
      <div className="max-w-5xl mx-auto px-6 py-12 text-center">
        <p className="text-sm text-gray-600">Course not found.</p>
        <button
          type="button"
          onClick={() => navigate({ view: 'courses' })}
          className="mt-4 px-4 py-2 rounded-lg text-sm font-medium bg-indigo-700 text-white"
        >
          Back to Courses
        </button>
      </div>
    );
  }

  const prog = getCourseProgress(course.id);
  const queueCount = getNeedsGradingQueue(course.id).length;
  const liveCount = liveSessions.filter((s) => s.courseId === course.id && s.status === 'live').length;

  const tabs: { id: CourseTab; label: string; badge?: number; dosenOnly?: boolean }[] = [
    { id: 'overview', label: 'Overview & RPS' },
    { id: 'live', label: 'Live Class', badge: liveCount > 0 ? liveCount : undefined },
    { id: 'assignments', label: 'Tugas' },
    { id: 'grades', label: 'Grades' },
    { id: 'roster', label: 'Roster & Attendance', dosenOnly: true },
    { id: 'files', label: 'Berkas' },
    { id: 'qa', label: 'Q&A' },
  ];

  const visibleTabs = tabs.filter((t) => !t.dosenOnly || role === 'dosen');

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 space-y-6">
      {/* Compact Course Header */}
      <header className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="h-32 sm:h-36 relative overflow-hidden bg-gray-100">
          <img src={course.coverImage} alt={course.title} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-gray-950/80 via-gray-950/35 to-gray-950/15" />

          <div className="absolute top-3 left-4">
            <button
              type="button"
              onClick={() => navigate({ view: 'courses' })}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-white/90 text-gray-800 hover:bg-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Courses
            </button>
          </div>

          <div className="absolute bottom-3.5 left-4 right-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-mono text-white/85 uppercase tracking-wider">
                {course.code} · {course.semester} · {course.scheduleLabel} ({course.meeting.room})
              </p>
              <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight truncate mt-0.5">
                {course.title}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {role === 'dosen' ? (
                <button
                  type="button"
                  onClick={() => navigate({ view: 'grading', courseId: course.id })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-gray-900 hover:bg-gray-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-indigo-700" />
                  Grade ({queueCount})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate({ view: 'practice', courseId: course.id })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-gray-900 hover:bg-gray-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-700" />
                  Course AI Assistant
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="px-4 flex items-center justify-between gap-4 border-t border-gray-100 overflow-x-auto">
          <nav className="flex items-center gap-1 -mb-px">
            {visibleTabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigate({ view: 'course', courseId: course.id, tab: tab.id })}
                  className={`inline-flex items-center gap-1.5 px-3 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-indigo-700 text-indigo-800'
                      : 'border-transparent text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {tab.label}
                  {tab.badge !== undefined && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-100 text-emerald-800">
                      LIVE
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {role === 'mahasiswa' && (
            <div className="hidden md:flex items-center gap-2 shrink-0 py-2">
              <div className="w-24 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${prog.percent}%`, backgroundColor: course.accentColor }}
                />
              </div>
              <span className="text-xs font-mono text-gray-600 tabular-nums">{prog.percent}%</span>
            </div>
          )}
        </div>
      </header>

      {/* Active Tab Body */}
      <div>
        {activeTab === 'overview' && (
          <CourseOverviewTab course={course} initialOpenLessonId={openLessonId} />
        )}
        {activeTab === 'live' && <CourseLiveTab course={course} />}
        {activeTab === 'assignments' && <CourseAssignmentsTab course={course} />}
        {activeTab === 'grades' && <CourseGradesTab course={course} />}
        {activeTab === 'roster' && role === 'dosen' && <CourseRosterTab course={course} />}
        {activeTab === 'files' && <CourseFilesView filterCourseId={course.id} embedded />}
        {activeTab === 'qa' && <CourseQATab course={course} />}
      </div>
    </div>
  );
};
