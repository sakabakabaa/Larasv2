import React, { useEffect, useRef, useState } from 'react';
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
import { createAutosaver } from '../utils/autosave';
import { liveDraftKey, readLiveDraft, writeLiveDraft, clearLiveDraft } from '../utils/liveDraft';
import { classifySaveError } from '../utils/saveError';
import { liveAnswerIssue } from '../utils/answerCompleteness';
import { apiRequest, subscribeAuthSync } from '../utils/apiClient';
import { scoreLiveAnswers } from '../shared/liveScoring';

interface LiveClassViewProps {
  courseId: string;
  sessionId: string;
}

function localStorageOrNull(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export const LiveClassView: React.FC<LiveClassViewProps> = ({ courseId, sessionId }) => {
  const {
    role,
    liveSessions,
    students,
    currentStudent,
    authUser,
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
  const totalPoints = session?.elements.reduce((acc, el) => acc + el.points, 0) ?? 0;
  const myAttempt = session?.attempts[currentStudent.id];
  const isSubmitted = Boolean(myAttempt?.submittedAt);
  const clientScore = session && myAttempt ? scoreLiveAnswers(session.elements, myAttempt.answers) : undefined;

  const [offlineSim, setOfflineSim] = useState(false);
  const [hasRecoverableDraft, setHasRecoverableDraft] = useState(false);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, unknown>>({});
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved' | 'offline' | 'expired' | 'conflict' | 'closed' | 'final' | 'server'>('saved');
  const [submitting, setSubmitting] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [editingElsewhere, setEditingElsewhere] = useState(false);
  const [conflictDraft, setConflictDraft] = useState<{ current: Record<string, unknown>; submitted: Record<string, unknown>; revision: number } | null>(null);
  const autosaverRef = useRef<ReturnType<typeof createAutosaver> | null>(null);
  const draftKey = liveDraftKey(authUser?.id || currentStudent.id, sessionId);

  // Lecturer monitoring states
  const [lecturerTab, setLecturerTab] = useState<'monitor' | 'student_mirror'>('monitor');
  const [mirrorStudentId, setMirrorStudentId] = useState<string>('stu-chloe');
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [scoreDraft, setScoreDraft] = useState('35');

  useEffect(() => {
    if (role !== 'dosen' || lecturerTab !== 'student_mirror' || !session || !mirrorStudentId || !session.attempts[mirrorStudentId]) return;
    void apiRequest(`/api/live-sessions/${encodeURIComponent(session.id)}/view-as/${encodeURIComponent(mirrorStudentId)}`, { method: 'POST' }).catch(() => undefined);
  }, [lecturerTab, mirrorStudentId, role, session?.id]);

  useEffect(() => {
    if (role !== 'mahasiswa' || !session) return;
    if (!draftKey) return;
    if (session.attempts[currentStudent.id]?.submittedAt) {
      clearLiveDraft(localStorageOrNull(), draftKey);
      setDraftAnswers(session.attempts[currentStudent.id].answers);
      setHasRecoverableDraft(false);
      return;
    }
    const saved = readLiveDraft(localStorageOrNull(), draftKey);
    if (saved && !session.attempts[currentStudent.id]?.submittedAt) {
      setDraftAnswers(saved.answers);
      setHasRecoverableDraft(true);
    }
  }, [currentStudent.id, draftKey, role, session]);

  useEffect(() => subscribeAuthSync((event) => {
    if (event.type === 'login' && event.userId === authUser?.id && autosaverRef.current) {
      setSaveState('unsaved');
      setSaveMessage('Belum tersimpan.');
      autosaverRef.current.reconnect();
    }
  }), [authUser?.id]);

  useEffect(() => {
    if (role !== 'mahasiswa' || !session || !myAttempt || !draftKey) return;
    if (myAttempt.submittedAt) {
      clearLiveDraft(localStorageOrNull(), draftKey);
      setDraftAnswers(myAttempt.answers);
      setHasRecoverableDraft(false);
      return;
    }
    const autosaver = createAutosaver({
      save: async (payload) => {
        try {
          const result = await saveLiveAnswer(session.id, payload.answers, payload.baseRevision, payload.requestId);
          autosaver.setRevision(result.revision ?? payload.baseRevision + 1);
          const stored = readLiveDraft(localStorageOrNull(), draftKey);
          const savedCurrentDraft = stored?.pendingRequestId === payload.requestId
            && JSON.stringify(stored.answers) === JSON.stringify(payload.answers);
          if (savedCurrentDraft) {
            clearLiveDraft(localStorageOrNull(), draftKey);
            setSaveState('saved');
            setSaveMessage('');
          }
          return result;
        } catch (error) {
          const classified = classifySaveError(error);
          setSaveState(classified.kind);
          setSaveMessage(classified.message);
          if (classified.kind === 'conflict') {
            const payload = (error as { payload?: { currentAnswers?: Record<string, unknown>; submittedAnswers?: Record<string, unknown>; currentRevision?: number } }).payload;
            if (payload?.currentAnswers) setConflictDraft({ current: payload.currentAnswers, submitted: payload.submittedAnswers ?? payload.currentAnswers, revision: payload.currentRevision ?? 0 });
          }
          const pending = autosaver.getPending();
          if (pending?.requestId === payload.requestId) writeLiveDraft(localStorageOrNull(), draftKey, { answers: payload.answers, baseRevision: payload.baseRevision, pendingRequestId: payload.requestId, updatedAt: Date.now() });
          throw error;
        }
      },
      delayMs: 700,
    });
    autosaver.setRevision(myAttempt.revision ?? 0);
    const saved = readLiveDraft(localStorageOrNull(), draftKey);
    const initial = saved?.answers ?? myAttempt.answers;
    setDraftAnswers(initial);
    if (saved?.pendingRequestId) {
      autosaver.restore(saved.answers, saved.baseRevision, saved.pendingRequestId);
      setSaveState('unsaved');
      if (navigator.onLine) autosaver.reconnect();
    }
    autosaverRef.current = autosaver;
    const onOnline = () => { autosaver.reconnect(); };
    const onStorage = (event: StorageEvent) => { if (event.key === draftKey && event.newValue) setEditingElsewhere(true); };
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`alder-live:${draftKey}`) : null;
    channel?.postMessage({ type: 'editing', at: Date.now() });
    if (channel) channel.onmessage = (event) => { if (event.data?.type === 'editing') setEditingElsewhere(true); };
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', onStorage);
    return () => { autosaver.dispose(); autosaverRef.current = null; channel?.close(); window.removeEventListener('online', onOnline); window.removeEventListener('storage', onStorage); };
  }, [draftKey, myAttempt?.studentId, myAttempt?.submittedAt, role, saveLiveAnswer, session?.id]);

  useEffect(() => {
    if (!myAttempt || myAttempt.submittedAt) return;
    const saver = autosaverRef.current;
    if (saver && Number.isInteger(myAttempt.revision) && saver.getRevision() !== myAttempt.revision) saver.setRevision(myAttempt.revision ?? 0);
  }, [myAttempt?.revision, myAttempt?.submittedAt]);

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

  const handleRecoverDraft = () => {
    if (!myAttempt) return;
    const saver = autosaverRef.current;
    saver?.edit(draftAnswers, saver.getRevision());
    setHasRecoverableDraft(false);
    void saver?.flush().then((ok) => {
      if (ok) pushToast('Draf dipulihkan dan disimpan.', 'success');
      else { setSaveState('server'); setSaveMessage('Draf belum tersimpan. Coba lagi.'); }
    });
  };

  const handleSubmit = async () => {
    if (submitting || !session || !myAttempt) return;
    const issue = liveAnswerIssue(session.elements, draftAnswers);
    if (issue) {
      setSaveMessage(issue === 'too_long' ? 'Jawaban terlalu panjang. Maksimal 20.000 karakter.' : 'Lengkapi semua jawaban wajib sebelum mengumpulkan.');
      setSaveState('unsaved');
      return;
    }
    setSubmitting(true);
    try {
      const flushed = await autosaverRef.current?.flush();
      if (flushed === false) {
        setSaveMessage('Jawaban belum tersimpan. Perbaiki koneksi atau konflik sebelum mengumpulkan.');
        setSaveState((state) => state === 'conflict' || state === 'expired' ? state : 'server');
        return;
      }
      const submitted = await submitLiveSession(session.id);
      if (submitted) {
        autosaverRef.current?.finalize();
        if (draftKey) clearLiveDraft(localStorageOrNull(), draftKey);
        setSaveState('final');
      }
    } finally { setSubmitting(false); }
  };

  const handleAnswerChange = (elementId: string, value: unknown) => {
    if (!session || !myAttempt || !draftKey) return;
    const next = { ...myAttempt.answers, ...draftAnswers, [elementId]: value };
    setDraftAnswers(next);
    writeLiveDraft(localStorageOrNull(), draftKey, { answers: next, baseRevision: autosaverRef.current?.getRevision() ?? myAttempt.revision ?? 0, updatedAt: Date.now() });
    const issue = liveAnswerIssue(session.elements, next);
    if (issue === 'too_long') {
      autosaverRef.current?.hold();
      setSaveState('unsaved');
      setSaveMessage('Jawaban terlalu panjang. Maksimal 20.000 karakter. Jawaban tersimpan di perangkat, tetapi belum dikirim.');
      return;
    }
    const saver = autosaverRef.current;
    saver?.edit(next);
    const pending = saver?.getPending();
    if (pending) writeLiveDraft(localStorageOrNull(), draftKey, { answers: next, baseRevision: pending.baseRevision, pendingRequestId: pending.requestId, updatedAt: Date.now() });
    setSaveState('unsaved');
    setSaveMessage('Belum tersimpan.');
  };
  const checkInClosed = Boolean(session && (session.status !== 'live' || session.joinWindowOpen !== true));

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
                  ? 'bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)]'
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
                  ? 'bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)]'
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
                    className="px-3 py-1.5 text-xs font-medium bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] hover:bg-[var(--control-dark-hover)] rounded-lg"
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
            disabled={checkInClosed || session.status !== 'live'}
            className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg whitespace-nowrap"
          >
            {checkInClosed || session.status !== 'live' ? 'Check-in closed' : 'Check In & Start'}
          </button>
        ) : isSubmitted ? (
          <div className="text-right">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-success)] bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 px-3 py-1 rounded-full">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Submitted {myAttempt.submittedAt}
            </p>
            {(myAttempt.score ?? clientScore) !== undefined && (
              <p className="font-mono-tabular text-sm font-bold text-[var(--text-ink)] mt-1">
                Result: {myAttempt.score ?? clientScore} / {totalPoints} pts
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
              onClick={() => void handleSubmit()}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Submit Class Work
            </button>
          </div>
        )}
      </header>

      {myAttempt && !isSubmitted && saveState !== 'saved' && saveState !== 'expired' && saveState !== 'conflict' && saveState !== 'closed' && saveState !== 'final' && (
        <div role="status" className="p-3 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-lg flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--text-ink-2)]">
          <span>{saveMessage || 'Belum tersimpan.'}</span>
          <button type="button" disabled={liveAnswerIssue(session.elements, draftAnswers) === 'too_long'} onClick={() => void autosaverRef.current?.flush()} className="px-3 py-1.5 text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md disabled:opacity-50">Coba lagi</button>
        </div>
      )}
      {saveState === 'closed' && myAttempt && !isSubmitted && <div role="status" className="p-3 border border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)] rounded-lg text-sm">{saveMessage}</div>}
      {editingElsewhere && myAttempt && !isSubmitted && (
        <div role="alert" className="p-3 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-lg text-sm text-[var(--text-ink-2)]">Sesi ini sedang dibuka di tab lain. Perubahan bisa bertabrakan.</div>
      )}
      {conflictDraft && myAttempt && !isSubmitted && (
        <section role="alert" className="p-4 border border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)] rounded-lg space-y-3 text-sm">
          <p className="font-medium text-[var(--text-ink)]">Versi jawaban berbeda. Pilih versi yang ingin dipakai.</p>
          <div className="grid md:grid-cols-2 gap-3">
            <div><p className="text-xs font-semibold">Tersimpan di server</p><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(conflictDraft.current, null, 2)}</pre></div>
            <div><p className="text-xs font-semibold">Draf perangkat ini</p><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(conflictDraft.submitted, null, 2)}</pre></div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setDraftAnswers(conflictDraft.current); autosaverRef.current?.restore(conflictDraft.current, conflictDraft.revision); setConflictDraft(null); setSaveState('saved'); setSaveMessage(''); if (draftKey) clearLiveDraft(localStorageOrNull(), draftKey); }} className="px-3 py-1.5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] rounded-md">Pakai versi tersimpan</button>
            <button type="button" onClick={() => { const keep = conflictDraft.submitted; autosaverRef.current?.restore(keep, conflictDraft.revision); autosaverRef.current?.edit(keep, conflictDraft.revision); setDraftAnswers(keep); const pending = autosaverRef.current?.getPending(); if (pending && draftKey) writeLiveDraft(localStorageOrNull(), draftKey, { answers: keep, baseRevision: conflictDraft.revision, pendingRequestId: pending.requestId, updatedAt: Date.now() }); setConflictDraft(null); setSaveState('unsaved'); setSaveMessage('Belum tersimpan.'); }} className="px-3 py-1.5 bg-[var(--brand-action)] text-white rounded-md">Pakai draf saya</button>
          </div>
        </section>
      )}
      {saveState === 'expired' && myAttempt && !isSubmitted && (
        <div role="alert" className="p-3 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-lg text-sm text-[var(--text-ink-2)]">{saveMessage} <a className="underline" href={`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}>Masuk kembali</a></div>
      )}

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
        <div className="p-4 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-xl text-sm text-[var(--text-ink)]">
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
            {checkInClosed ? 'Check-in is closed' : `Join window is open (${session.elements.length} activities · ${totalPoints} pts)`}
          </p>
          <p className="text-sm text-[var(--text-ink-3)] max-w-md mx-auto">
            {checkInClosed ? 'Waktu check-in sudah ditutup. Hubungi dosen jika Anda belum sempat masuk.' : 'Check in to record your attendance and access all activities. Your answers save automatically.'}
          </p>
          <button
            onClick={() => checkInLiveSession(session.id)}
            disabled={checkInClosed}
            className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg"
          >
            {checkInClosed ? 'Check-in closed' : 'Check In Now'}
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
                    value={Object.prototype.hasOwnProperty.call(draftAnswers, el.id) ? draftAnswers[el.id] : myAttempt.answers[el.id]}
                    onChange={(val) => handleAnswerChange(el.id, val)}
                    showResults={isSubmitted}
                  />
                </div>
              ))}
            </div>
          ))}

          {!isSubmitted && (
            <div className="pt-2 flex justify-end">
              <button
                onClick={() => void handleSubmit()}
                disabled={submitting}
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
