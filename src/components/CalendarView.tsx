import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, Clock, Radio } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { TODAY_ISO } from '../data/seedData';

interface CalItem {
  id: string;
  date: string;
  time: string;
  title: string;
  courseCode: string;
  accentColor: string;
  kind: 'live_class' | 'assignment' | 'exam';
  onClick: () => void;
}

export const CalendarView: React.FC = () => {
  const { courses, assignments, exams, liveSessions, navigate } = useLMS();
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [courseFilter, setCourseFilter] = useState<string>('all');

  const items = useMemo<CalItem[]>(() => {
    const out: CalItem[] = [];
    const courseMap = new Map(courses.map((c) => [c.id, c]));

    for (const ls of liveSessions) {
      const c = courseMap.get(ls.courseId);
      if (!c) continue;
      if (courseFilter !== 'all' && c.id !== courseFilter) continue;
      out.push({
        id: ls.id,
        date: ls.scheduledDate,
        time: ls.startTime,
        title: `Live Class: ${ls.title}`,
        courseCode: c.code,
        accentColor: c.accentColor,
        kind: 'live_class',
        onClick: () => navigate({ view: 'live_class', courseId: c.id, sessionId: ls.id }),
      });
    }

    for (const asg of assignments) {
      const c = courseMap.get(asg.courseId);
      if (!c) continue;
      if (courseFilter !== 'all' && c.id !== courseFilter) continue;
      out.push({
        id: asg.id,
        date: asg.dueDate,
        time: asg.dueTime,
        title: `Due: ${asg.title}`,
        courseCode: c.code,
        accentColor: c.accentColor,
        kind: 'assignment',
        onClick: () => navigate({ view: 'assignment', courseId: c.id, assignmentId: asg.id }),
      });
    }

    for (const ex of exams) {
      const c = courseMap.get(ex.courseId);
      if (!c) continue;
      if (courseFilter !== 'all' && c.id !== courseFilter) continue;
      out.push({
        id: ex.id,
        date: ex.date,
        time: ex.time,
        title: `Exam: ${ex.title} (${ex.room})`,
        courseCode: c.code,
        accentColor: c.accentColor,
        kind: 'exam',
        onClick: () => navigate({ view: 'course', courseId: c.id, tab: 'overview' }),
      });
    }

    return out.sort((a, b) => a.date.localeCompare(b.date));
  }, [courses, assignments, exams, liveSessions, courseFilter, navigate]);

  const weekDays = [
    { iso: '2026-10-12', label: 'Mon, Oct 12' },
    { iso: '2026-10-13', label: 'Tue, Oct 13 (Today)' },
    { iso: '2026-10-14', label: 'Wed, Oct 14' },
    { iso: '2026-10-15', label: 'Thu, Oct 15' },
    { iso: '2026-10-16', label: 'Fri, Oct 16' },
    { iso: '2026-10-17', label: 'Sat, Oct 17' },
    { iso: '2026-10-18', label: 'Sun, Oct 18' },
  ];

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            October 2026 · Kalender
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900 mt-1">
            Scheduled classes & deadlines
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700"
          >
            <option value="all">All courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1 rounded-md font-medium ${
                viewMode === 'week' ? 'bg-indigo-700 text-white' : 'text-gray-600'
              }`}
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1 rounded-md font-medium ${
                viewMode === 'month' ? 'bg-indigo-700 text-white' : 'text-gray-600'
              }`}
            >
              All Upcoming
            </button>
          </div>
        </div>
      </header>

      {viewMode === 'week' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {weekDays.map((day) => {
            const dayItems = items.filter((it) => it.date === day.iso);
            const isToday = day.iso === TODAY_ISO;
            return (
              <div
                key={day.iso}
                className={`bg-white rounded-xl border p-4 space-y-3 ${
                  isToday ? 'border-indigo-300 ring-1 ring-indigo-100' : 'border-gray-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className={`text-xs font-semibold ${isToday ? 'text-indigo-800' : 'text-gray-800'}`}>
                    {day.label}
                  </p>
                  <span className="text-[11px] font-mono text-gray-400 tabular-nums">
                    {dayItems.length}
                  </span>
                </div>

                {dayItems.length === 0 ? (
                  <p className="text-xs text-gray-400 py-2">No scheduled items</p>
                ) : (
                  <div className="space-y-2">
                    {dayItems.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={it.onClick}
                        className="w-full text-left p-2.5 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium text-gray-600">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: it.accentColor }}
                            />
                            {it.courseCode}
                          </span>
                          {it.kind === 'live_class' && (
                            <Radio className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                        </div>
                        <p className="text-xs font-medium text-gray-900 line-clamp-2">{it.title}</p>
                        <p className="text-[11px] text-gray-500 font-mono tabular-nums flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {it.time}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={it.onClick}
              className="w-full text-left px-5 py-3.5 hover:bg-gray-50 transition-colors flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CalendarIcon className="w-4 h-4 text-gray-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{it.title}</p>
                  <p className="text-xs text-gray-500 font-mono tabular-nums mt-0.5">
                    {it.courseCode} · {it.date} · {it.time}
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                  it.kind === 'live_class'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80'
                    : it.kind === 'exam'
                    ? 'bg-rose-50 text-rose-800 border border-rose-200/80'
                    : 'bg-gray-100 text-gray-700 border border-gray-200'
                }`}
              >
                {it.kind === 'live_class' ? 'Live Class' : it.kind === 'exam' ? 'Exam' : 'Tugas'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
