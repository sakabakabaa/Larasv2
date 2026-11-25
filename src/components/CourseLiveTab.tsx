import React, { useState } from 'react';
import { ArrowRight, Calendar, Plus, Radio, Users, Wrench } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course } from '../types/lms';
import { TODAY_ISO } from '../data/seedData';

export const CourseLiveTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    liveSessions,
    students,
    currentStudent,
    createLiveSession,
    checkInLiveSession,
    navigate,
  } = useLMS();

  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(TODAY_ISO);
  const [startTime, setStartTime] = useState('10:00');

  const courseSessions = liveSessions.filter((s) => s.courseId === course.id);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const created = createLiveSession(course.id, title, date, startTime);
    setCreating(false);
    setTitle('');
    navigate({ view: 'builder', courseId: course.id, sessionId: created.id });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Scheduled Live Classes</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            {role === 'dosen'
              ? 'Build interactive live classes with 15 activity types, bilingual German lines, and live student mirroring.'
              : 'Check in during the join window, work through activities in any order with automatic saving, and review results.'}
          </p>
        </div>
        {role === 'dosen' && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Schedule Live Class
          </button>
        )}
      </div>

      {creating && role === 'dosen' && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-gray-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-gray-700 mb-1">Session title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Week 5 · Regression Diagnostics Workshop"
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Date & start time</label>
            <div className="flex gap-1.5">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-2 py-2 rounded-lg border border-gray-300 text-xs font-mono"
              />
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-24 px-2 py-2 rounded-lg border border-gray-300 text-xs font-mono"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
            >
              Open Builder
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="px-3 py-2 rounded-lg text-xs text-gray-600 hover:bg-gray-100"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {courseSessions.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-10 text-center">
          <Radio className="w-7 h-7 text-gray-400 mx-auto" />
          <p className="text-sm font-medium text-gray-900 mt-2">No live classes scheduled for {course.code}</p>
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
            >
              + Schedule Live Class
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {courseSessions.map((session) => {
            const myAttempt = session.attempts[currentStudent.id];
            const checkedInCount = Object.keys(session.attempts).length;
            const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);

            return (
              <div
                key={session.id}
                className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        session.status === 'live'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80'
                          : session.status === 'scheduled'
                          ? 'bg-indigo-50 text-indigo-800 border border-indigo-200/80'
                          : session.status === 'completed'
                          ? 'bg-gray-100 text-gray-700 border border-gray-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200/80'
                      }`}
                    >
                      {session.status === 'live' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />}
                      {session.status === 'live'
                        ? 'Live · Join Window Open'
                        : session.status.charAt(0).toUpperCase() + session.status.slice(1)}
                    </span>
                    <span className="text-xs font-mono text-gray-500 tabular-nums inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {session.scheduledDate} · {session.startTime}
                    </span>
                    <span className="text-xs text-gray-500 tabular-nums">
                      {session.elements.length} activities · {totalPoints} pts
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-gray-900 truncate">{session.title}</h3>
                  <p className="text-xs text-gray-500 flex items-center gap-3">
                    <span>{session.joinWindowLabel}</span>
                    {role === 'dosen' && (
                      <span className="inline-flex items-center gap-1 text-gray-700 font-medium tabular-nums">
                        <Users className="w-3.5 h-3.5 text-gray-400" />
                        {checkedInCount}/{students.length} checked in
                      </span>
                    )}
                    {role === 'mahasiswa' && myAttempt?.submittedAt && (
                      <span className="text-emerald-700 font-medium tabular-nums">
                        Submitted at {myAttempt.submittedAt}
                        {myAttempt.score !== undefined ? ` · Score: ${myAttempt.score}/${totalPoints}` : ''}
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {role === 'dosen' ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          navigate({ view: 'builder', courseId: course.id, sessionId: session.id })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap shrink-0"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        Edit in Builder
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          navigate({ view: 'live_class', courseId: course.id, sessionId: session.id })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap shrink-0"
                      >
                        Monitor Live
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={session.status === 'draft'}
                      onClick={() => {
                        if (!myAttempt && session.joinWindowOpen) {
                          checkInLiveSession(session.id);
                        }
                        navigate({ view: 'live_class', courseId: course.id, sessionId: session.id });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {myAttempt?.submittedAt
                        ? 'View Results'
                        : myAttempt
                        ? 'Continue Activity'
                        : session.joinWindowOpen
                        ? 'Check In & Start'
                        : 'Open Preview'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
