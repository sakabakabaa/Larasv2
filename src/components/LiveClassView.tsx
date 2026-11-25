import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Pencil,
  RefreshCw,
  Save,
  Send,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { ActivityElementRenderer } from './ActivityElementRenderer';
import { groupElementsIntoRows } from '../data/builderCatalog';

interface LiveClassViewProps {
  courseId: string;
  sessionId: string;
}

export const LiveClassView: React.FC<LiveClassViewProps> = ({ courseId, sessionId }) => {
  const {
    role,
    liveSessions,
    students,
    currentStudent,
    getCourseById,
    checkInLiveSession,
    saveLiveAnswer,
    submitLiveSession,
    gradeLiveAttempt,
    navigate,
    pushToast,
  } = useLMS();

  const course = getCourseById(courseId);
  const session = liveSessions.find((s) => s.id === sessionId);

  const [offlineSim, setOfflineSim] = useState(false);
  const [hasRecoverableDraft, setHasRecoverableDraft] = useState(false);

  // Lecturer monitoring states
  const [lecturerTab, setLecturerTab] = useState<'monitor' | 'student_mirror'>('monitor');
  const [mirrorStudentId, setMirrorStudentId] = useState<string>('stu-chloe');
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [scoreDraft, setScoreDraft] = useState('35');

  useEffect(() => {
    if (role !== 'mahasiswa' || !session) return;
    try {
      const saved = window.localStorage.getItem(
        `alder-live-draft:${session.id}:${currentStudent.id}`
      );
      if (saved && !session.attempts[currentStudent.id]?.submittedAt) {
        setHasRecoverableDraft(true);
      }
    } catch {
      // ignore
    }
  }, [currentStudent.id, role, session]);

  if (!course || !session) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-10">
        <button
          onClick={() => navigate({ view: 'home' })}
          className="inline-flex items-center gap-2 text-sm text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>
        <p className="mt-4 text-sm text-[var(--text-ink-3)]">Live class session not found.</p>
      </div>
    );
  }

  const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);
  const myAttempt = session.attempts[currentStudent.id];
  const isSubmitted = Boolean(myAttempt?.submittedAt);

  const handleRecoverDraft = () => {
    try {
      const raw = window.localStorage.getItem(
        `alder-live-draft:${session.id}:${currentStudent.id}`
      );
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        checkInLiveSession(session.id);
        Object.entries(parsed).forEach(([elId, val]) => saveLiveAnswer(session.id, elId, val));
        setHasRecoverableDraft(false);
        pushToast('Recovered unsaved answers from local backup', 'success');
      }
    } catch {
      pushToast('No backup answers found', 'info');
    }
  };

  // ==========================================
  // LECTURER LIVE MONITOR + READ-ONLY STUDENT MIRROR
  // ==========================================
  if (role === 'dosen') {
    const attemptList = Object.values(session.attempts);
    const activeMirrorAttempt = session.attempts[mirrorStudentId];
    const mirrorStudent = students.find((s) => s.id === mirrorStudentId);

    return (
      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'live' })}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{course.code} · Live Classes</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => navigate({ view: 'builder', courseId: course.id, sessionId: session.id })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-lg"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit in Builder
            </button>
          </div>
        </div>

        <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-[var(--text-ink-3)]">
              {course.code} · {session.scheduledDate} · {session.joinWindowLabel}
            </p>
            <h1 className="text-xl font-bold text-[var(--text-ink)]">{session.title}</h1>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg">
            <button
              onClick={() => setLecturerTab('monitor')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                lecturerTab === 'monitor'
                  ? 'bg-[#14181f] dark:bg-[#272e38] dark:border dark:border-[var(--border-strong)] text-white'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Live Answers ({attemptList.length})
            </button>
            <button
              onClick={() => setLecturerTab('student_mirror')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                lecturerTab === 'student_mirror'
                  ? 'bg-[#14181f] dark:bg-[#272e38] dark:border dark:border-[var(--border-strong)] text-white'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              View as Student (Read-Only)
            </button>
          </div>
        </header>

        {lecturerTab === 'monitor' ? (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl divide-y divide-[var(--border-subtle)]">
            {students.map((stu) => {
              const att = session.attempts[stu.id];
              const answeredCount = att ? Object.keys(att.answers).length : 0;
              return (
                <div
                  key={stu.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold flex items-center justify-center shrink-0">
                      {stu.initials}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[var(--text-ink)]">
                        {stu.name}{' '}
                        <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">({stu.nim})</span>
                      </p>
                      <p className="text-xs text-[var(--text-ink-3)]">
                        {att
                          ? att.submittedAt
                            ? `Submitted ${att.submittedAt} · ${answeredCount} answers`
                            : `Checked in ${att.checkedInAt} · Last autosave ${att.lastSavedAt}`
                          : 'Not checked in yet'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {att?.score !== undefined && (
                      <span className="font-mono-tabular text-xs font-semibold text-[var(--semantic-success)]">
                        {att.score} / {totalPoints} pts
                      </span>
                    )}
                    {att && (
                      <button
                        onClick={() => {
                          setMirrorStudentId(stu.id);
                          setFeedbackDraft(att.feedback ?? '');
                          setScoreDraft(String(att.score ?? Math.round(totalPoints * 0.9)));
                          setLecturerTab('student_mirror');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] hover:bg-[var(--brand-tint)] rounded-lg"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Inspect Read-Only View
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-5">
            {/* Read-only Student Selector & Feedback bar */}
            <div className="bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-warning)]">
                  <Eye className="w-4 h-4" />
                  Read-Only Mirror:
                </span>
                <select
                  value={mirrorStudentId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setMirrorStudentId(id);
                    const att = session.attempts[id];
                    setFeedbackDraft(att?.feedback ?? '');
                    setScoreDraft(String(att?.score ?? Math.round(totalPoints * 0.9)));
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/30 rounded-lg"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.nim}) {session.attempts[s.id] ? '· Checked in' : '· Not joined'}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-[var(--semantic-warning)]">
                  Showing exact screen seen by {mirrorStudent?.name} (editing disabled)
                </span>
              </div>

              {activeMirrorAttempt && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    gradeLiveAttempt(session.id, mirrorStudentId, Number(scoreDraft) || 0, feedbackDraft);
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="number"
                    min={0}
                    max={totalPoints}
                    value={scoreDraft}
                    onChange={(e) => setScoreDraft(e.target.value)}
                    className="w-16 px-2 py-1.5 text-xs font-mono-tabular bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/30 rounded-lg"
                  />
                  <input
                    type="text"
                    value={feedbackDraft}
                    onChange={(e) => setFeedbackDraft(e.target.value)}
                    placeholder="Short feedback for student..."
                    className="w-52 px-2.5 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/30 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium bg-[#14181f] dark:bg-[#272e38] dark:border dark:border-[var(--border-strong)] text-white rounded-lg"
                  >
                    Save Feedback
                  </button>
                </form>
              )}
            </div>

            <div className="space-y-4">
              {groupElementsIntoRows(session.elements).map((row) => (
                <div
                  key={row.id}
                  className={
                    row.isTwoCol
                      ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch'
                      : 'grid grid-cols-1 gap-4'
                  }
                >
                  {row.items.map(({ element: el, index: idx }) => (
                    <ActivityElementRenderer
                      key={el.id}
                      element={el}
                      index={idx}
                      value={activeMirrorAttempt?.answers[el.id]}
                      readOnly
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // STUDENT LIVE CLASS VIEW
  // ==========================================
  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'live' })}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{course.code} · Live Classes</span>
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setOfflineSim((o) => !o)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${
              offlineSim
                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30'
                : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            {offlineSim ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-[var(--semantic-success)]" />}
            <span>{offlineSim ? 'Offline (Drafts queued locally)' : 'Connected · Autosaving'}</span>
          </button>
        </div>
      </div>

      {/* Session Header */}
      <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-[var(--text-ink-3)]">
            {course.code} · {session.joinWindowLabel} · Complete activities in any order
          </p>
          <h1 className="text-xl font-bold text-[var(--text-ink)]">{session.title}</h1>
        </div>

        {!myAttempt ? (
          <button
            onClick={() => checkInLiveSession(session.id)}
            className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg whitespace-nowrap"
          >
            Check In & Start
          </button>
        ) : isSubmitted ? (
          <div className="text-right">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-success)] bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 px-3 py-1 rounded-full">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Submitted {myAttempt.submittedAt}
            </p>
            {myAttempt.score !== undefined && (
              <p className="font-mono-tabular text-sm font-bold text-[var(--text-ink)] mt-1">
                Result: {myAttempt.score} / {totalPoints} pts
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-ink-3)] font-mono-tabular">
              <Save className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
              Saved {myAttempt.lastSavedAt}
            </span>
            <button
              onClick={() => submitLiveSession(session.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Submit Class Work
            </button>
          </div>
        )}
      </header>

      {/* Autosave Draft Recovery Banner */}
      {hasRecoverableDraft && !isSubmitted && (
        <div className="p-4 bg-[var(--brand-tint)] border border-[var(--brand-action)]/25 rounded-xl flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--text-ink)]">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
            <span>Autosaved answers from a previous connection or tab were detected.</span>
          </div>
          <button
            onClick={handleRecoverDraft}
            className="px-3 py-1.5 text-xs font-medium bg-[var(--brand-action)] text-white rounded-lg"
          >
            Recover Answers
          </button>
        </div>
      )}

      {/* Post-class Lecturer Feedback */}
      {isSubmitted && myAttempt?.feedback && (
        <div className="p-4 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-xl text-sm text-emerald-950">
          <p className="text-xs font-semibold text-[var(--semantic-success)]">Lecturer Feedback</p>
          <p className="mt-1">{myAttempt.feedback}</p>
        </div>
      )}

      {/* Quick Jump Bar (work in any order!) */}
      {myAttempt && (
        <div className="flex flex-wrap items-center gap-1.5">
          {session.elements.map((el, idx) => {
            const answered = myAttempt.answers[el.id] !== undefined && myAttempt.answers[el.id] !== '';
            return (
              <a
                key={el.id}
                href={`#live-el-${el.id}`}
                className={`px-2.5 py-1 rounded-md text-xs font-mono-tabular border transition-colors ${
                  answered
                    ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/30 text-[var(--semantic-success)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                {idx + 1}
              </a>
            );
          })}
        </div>
      )}

      {/* Activity Canvas */}
      {!myAttempt ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center space-y-3">
          <p className="text-base font-semibold text-[var(--text-ink)]">
            Join window is open ({session.elements.length} activities · {totalPoints} pts)
          </p>
          <p className="text-sm text-[var(--text-ink-3)] max-w-md mx-auto">
            Check in to record your attendance and unlock all interactive elements with automatic
            saving.
          </p>
          <button
            onClick={() => checkInLiveSession(session.id)}
            className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg"
          >
            Check In Now
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {groupElementsIntoRows(session.elements).map((row) => (
            <div
              key={row.id}
              className={
                row.isTwoCol
                  ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch'
                  : 'grid grid-cols-1 gap-4'
              }
            >
              {row.items.map(({ element: el, index: idx }) => (
                <div key={el.id} id={`live-el-${el.id}`} className="min-w-0">
                  <ActivityElementRenderer
                    element={el}
                    index={idx}
                    value={myAttempt.answers[el.id]}
                    onChange={(val) => saveLiveAnswer(session.id, el.id, val)}
                    showResults={isSubmitted}
                  />
                </div>
              ))}
            </div>
          ))}

          {!isSubmitted && (
            <div className="pt-2 flex justify-end">
              <button
                onClick={() => submitLiveSession(session.id)}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg"
              >
                <Send className="w-4 h-4" />
                Submit Live Class Work
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
