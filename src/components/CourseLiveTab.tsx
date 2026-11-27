import React, { useState } from 'react';
import { ArrowRight, Calendar, Plus, Radio, Users, Wrench } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course } from '../types/lms';
import { api } from '../data/api';
import { useT } from '../i18n';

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
  const t = useT();

  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => api.schedule.getTodayIso());
  const [startTime, setStartTime] = useState('10:00');

  const courseSessions = liveSessions.filter((s) => s.courseId === course.id);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const created = await createLiveSession(course.id, title, date, startTime);
    if (!created) return;
    setCreating(false);
    setTitle('');
    navigate({ view: 'builder', courseId: course.id, sessionId: created.id });
  };

  if (role === 'admin') {
    return null;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('courseLive.title')}</h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            {role === 'dosen'
              ? t('courseLive.introLecturer')
              : t('courseLive.introStudent')}
          </p>
        </div>
        {role === 'dosen' && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {t('courseLive.schedule')}
          </button>
        )}
      </div>

      {creating && role === 'dosen' && (
        <form
          onSubmit={handleCreate}
          className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseLive.sessionTitle')}</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Woche 5 · Hörverstehen & Dialog am Bahnhof"
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseLive.dateTime')}</label>
            <div className="flex gap-1.5">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
              />
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-24 px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
            >
              {t('courseLive.openBuilder')}
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="px-3 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      )}

      {courseSessions.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center">
          <Radio className="w-7 h-7 text-[var(--text-ink-3)] mx-auto" />
          <p className="text-sm font-medium text-[var(--text-ink)] mt-2">{t('courseLive.emptyForCourse', { code: course.code })}</p>
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
            >
              {t('courseLive.scheduleFirst')}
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
                className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        session.status === 'live'
                          ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30/80'
                          : session.status === 'scheduled'
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25/80'
                          : session.status === 'completed'
                          ? 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]'
                          : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30/80'
                      }`}
                    >
                      {session.status === 'live' && <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]" />}
                      {session.status === 'live'
                        ? t('courseLive.statusLive')
                        : session.status === 'draft'
                        ? t('courseLive.status.draft')
                        : session.status === 'scheduled'
                        ? t('courseLive.status.scheduled')
                        : t('courseLive.status.completed')}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {session.scheduledDate} · {session.startTime}
                    </span>
                    <span className="text-xs text-[var(--text-ink-3)] tabular-nums">
                      {t('courseLive.activities', { count: session.elements.length, points: totalPoints })}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-[var(--text-ink)] truncate">{session.title}</h3>
                  <p className="text-xs text-[var(--text-ink-3)] flex items-center gap-3">
                    <span>{session.joinWindowLabel}</span>
                    {role === 'dosen' && (
                      <span className="inline-flex items-center gap-1 text-[var(--text-ink-2)] font-medium tabular-nums">
                        <Users className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                        {t('courseLive.checkedIn', { checked: checkedInCount, total: students.length })}
                      </span>
                    )}
                    {role === 'mahasiswa' && myAttempt?.submittedAt && (
                      <span className="text-[var(--semantic-success)] font-medium tabular-nums">
                        {t('courseLive.submittedAt', { time: myAttempt.submittedAt })}
                        {myAttempt.score !== undefined
                          ? ` ${t('courseLive.score', { score: myAttempt.score, total: totalPoints })}`
                          : ''}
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
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap shrink-0"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        {t('courseLive.editBuilder')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          navigate({ view: 'live_class', courseId: course.id, sessionId: session.id })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap shrink-0"
                      >
                        {t('courseLive.monitor')}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={session.status === 'draft'}
                      onClick={() => {
                        if (!myAttempt && session.status === 'live' && session.joinWindowOpen) {
                          checkInLiveSession(session.id);
                        }
                        navigate({ view: 'live_class', courseId: course.id, sessionId: session.id });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {myAttempt?.submittedAt
                        ? t('courseLive.viewResults')
                        : myAttempt
                        ? t('courseLive.continueActivity')
                        : session.status === 'live' && session.joinWindowOpen
                        ? t('courseLive.checkInStart')
                        : t('courseLive.openPreview')}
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
