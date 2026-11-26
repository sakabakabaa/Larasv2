import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Pencil,
  RefreshCw,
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
import { api, generateRequestId, getActiveMockMode, subscribeAuthSync } from '../data/api';
import { scoreLiveAnswers } from '../shared/liveScoring';
import {
  ConflictDialog,
  ConflictField,
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  NotFoundState,
  OfflineBanner,
  SaveStatus,
  SaveStatusKind,
  SessionExpiredBanner,
} from './states';

interface LiveClassViewProps {
  courseId: string;
  sessionId: string;
  onRequestReauth?: () => void;
}

function localStorageOrNull(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export const LiveClassView: React.FC<LiveClassViewProps> = ({ courseId, sessionId, onRequestReauth }) => {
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
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    isOffline,
    sessionExpired,
  } = useLMS();

  const course = getCourseById(courseId);
  const session = liveSessions.find((s) => s.id === sessionId);
  const totalPoints = session?.elements.reduce((acc, el) => acc + el.points, 0) ?? 0;
  const myAttempt = session?.attempts[currentStudent.id];
  const isSubmitted = Boolean(myAttempt?.submittedAt);
  const clientScore = session && myAttempt ? scoreLiveAnswers(session.elements, myAttempt.answers) : undefined;

  const [offlineSim, setOfflineSim] = useState(() => getActiveMockMode() === 'offline');
  const [hasRecoverableDraft, setHasRecoverableDraft] = useState(false);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, unknown>>({});
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved' | 'offline' | 'expired' | 'conflict' | 'closed' | 'final' | 'server'>('saved');
  const [submitting, setSubmitting] = useState(false);
  const [replayingSync, setReplayingSync] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [editingElsewhere, setEditingElsewhere] = useState(false);
  const [conflictDraft, setConflictDraft] = useState<{ current: Record<string, unknown>; submitted: Record<string, unknown>; revision: number } | null>(null);
  const autosaverRef = useRef<ReturnType<typeof createAutosaver> | null>(null);
  const offlineSimRef = useRef(offlineSim);
  offlineSimRef.current = offlineSim;
  const draftKey = liveDraftKey(authUser?.id || currentStudent.id, sessionId);

  // Lecturer monitoring states
  const [lecturerTab, setLecturerTab] = useState<'monitor' | 'student_mirror'>('monitor');
  const [mirrorStudentId, setMirrorStudentId] = useState<string>('stu-chloe');
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [scoreDraft, setScoreDraft] = useState('35');

  useEffect(() => {
    if (role !== 'dosen' || lecturerTab !== 'student_mirror' || !session || !mirrorStudentId || !session.attempts[mirrorStudentId]) return;
    void api.liveClass.viewAs(session.id, mirrorStudentId, generateRequestId()).catch(() => undefined);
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
        if (offlineSimRef.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          const offlineErr = Object.assign(new Error('Perangkat sedang offline.'), { code: 'OFFLINE', status: 0 });
          setSaveState('offline');
          setSaveMessage('Koneksi terputus. Jawaban disimpan di perangkat ini.');
          writeLiveDraft(localStorageOrNull(), draftKey, {
            answers: payload.answers,
            baseRevision: payload.baseRevision,
            pendingRequestId: payload.requestId,
            updatedAt: Date.now(),
          });
          throw offlineErr;
        }
        setSaveState('saving');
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
      setSaveState(offlineSimRef.current ? 'offline' : 'unsaved');
      if (navigator.onLine && !offlineSimRef.current) autosaver.reconnect();
    }
    autosaverRef.current = autosaver;
    const onOnline = () => {
      if (!offlineSimRef.current) {
        autosaver.reconnect();
      }
    };
    const onStorage = (event: StorageEvent) => { if (event.key === draftKey && event.newValue) setEditingElsewhere(true); };
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`larasv2-live:${draftKey}`) : null;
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

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && (!course || !session)) {
    return (
      <div className="max-w-5xl mx-auto px-5 sm:px-8 py-6">
        <LoadingSkeleton variant="detail" label="Memuat sesi kelas live..." />
      </div>
    );
  }

  if (workspaceError && (!course || !session)) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-8">
        <ErrorState
          error={workspaceError}
          contextLabel="sesi kelas live"
          onRetry={refreshWorkspace}
          secondaryAction={{ label: 'Kembali ke Beranda', onClick: () => navigate({ view: 'beranda' }) }}
        />
      </div>
    );
  }

  if (!course || !session) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-8">
        <NotFoundState
          title="Sesi kelas live tidak ditemukan"
          description="Sesi yang Anda buka tidak tersedia atau mungkin sudah dihapus oleh dosen."
          onBack={() => navigate({ view: 'beranda' })}
        />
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

  const handleReplayOfflineSync = async () => {
    if (!autosaverRef.current || replayingSync) return;
    setReplayingSync(true);
    try {
      const ok = await autosaverRef.current.flush();
      if (ok) {
        pushToast('Jawaban offline berhasil disinkronkan.', 'success');
      }
    } finally {
      setReplayingSync(false);
    }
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
      setSaveMessage('Jawaban terlalu panjang. Maksimal 20.000 karakter. Jawaban tetap tersimpan di perangkat, tetapi belum dapat dikirim.');
      return;
    }
    const saver = autosaverRef.current;
    saver?.edit(next);
    const pending = saver?.getPending();
    if (pending) writeLiveDraft(localStorageOrNull(), draftKey, { answers: next, baseRevision: pending.baseRevision, pendingRequestId: pending.requestId, updatedAt: Date.now() });
    setSaveState(offlineSim ? 'offline' : 'unsaved');
    setSaveMessage(offlineSim ? 'Koneksi terputus. Jawaban disimpan di perangkat ini.' : 'Belum tersimpan.');
  };
  const checkInClosed = Boolean(session && (session.status !== 'live' || session.joinWindowOpen !== true));
  const overLengthBlocked = Boolean(myAttempt && liveAnswerIssue(session.elements, draftAnswers) === 'too_long');
  const effectiveOffline = offlineSim || isOffline || saveState === 'offline';
  const effectiveExpired = saveState === 'expired' || sessionExpired;
  const queuedChangesCount = myAttempt && !isSubmitted && (effectiveOffline || saveState === 'unsaved' || saveState === 'server')
    ? Math.max(1, Object.keys(draftAnswers).filter((k) => JSON.stringify(draftAnswers[k]) !== JSON.stringify(myAttempt.answers[k])).length)
    : 0;
  const saveStatusKind: SaveStatusKind =
    saveState === 'saving'
      ? 'saving'
      : effectiveOffline
      ? 'offline'
      : saveState === 'server' || saveState === 'expired' || saveState === 'conflict'
      ? 'error'
      : saveState === 'unsaved'
      ? 'unsaved'
      : 'saved';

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
            onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'jadwal' })}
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
          onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'jadwal' })}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{course.code} · Live Classes</span>
        </button>

        <div className="flex items-center gap-3">
          {myAttempt && !isSubmitted && (
            <SaveStatus
              status={saveStatusKind}
              pendingCount={queuedChangesCount}
              onRetry={() => void autosaverRef.current?.flush()}
            />
          )}
          <button
            type="button"
            onClick={() => {
              const nextOffline = !offlineSim;
              setOfflineSim(nextOffline);
              offlineSimRef.current = nextOffline;
              if (!nextOffline) {
                setSaveState((prev) => (prev === 'offline' ? 'unsaved' : prev));
                setSaveMessage('Menyambungkan kembali dan mengirim jawaban tertunda...');
                void autosaverRef.current?.reconnect();
              } else {
                setSaveState('offline');
                setSaveMessage('Koneksi terputus. Jawaban disimpan di perangkat ini.');
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${
              offlineSim
                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30'
                : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            {offlineSim ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-[var(--semantic-success)]" />}
            <span>{offlineSim ? 'Mode Offline Aktif' : 'Terhubung'}</span>
          </button>
        </div>
      </div>

      {/* Session Header */}
      <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-[var(--text-ink-3)]">
            {course.code} · {session.joinWindowLabel} · Kerjakan aktivitas secara acak
          </p>
          <h1 className="text-xl font-bold text-[var(--text-ink)]">{session.title}</h1>
        </div>

        {!myAttempt ? (
          <button
            onClick={() => checkInLiveSession(session.id)}
            disabled={checkInClosed || session.status !== 'live'}
            className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg whitespace-nowrap disabled:opacity-50"
          >
            {checkInClosed || session.status !== 'live' ? 'Check-in Ditutup' : 'Masuk & Mulai'}
          </button>
        ) : isSubmitted ? (
          <div className="text-right">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-success)] bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 px-3 py-1 rounded-full">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Dikumpulkan {myAttempt.submittedAt}
            </p>
            {(myAttempt.score ?? clientScore) !== undefined && (
              <p className="font-mono-tabular text-sm font-bold text-[var(--text-ink)] mt-1">
                Nilai: {myAttempt.score ?? clientScore} / {totalPoints} poin
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <button
              onClick={() => void handleSubmit()}
              disabled={submitting || overLengthBlocked}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Mengumpulkan...' : 'Kumpulkan Jawaban'}
            </button>
          </div>
        )}
      </header>

      {effectiveOffline && myAttempt && !isSubmitted && (
        <OfflineBanner
          queuedCount={queuedChangesCount}
          retrying={replayingSync}
          onRetrySync={() => void handleReplayOfflineSync()}
        />
      )}

      {effectiveExpired && myAttempt && !isSubmitted && (
        <SessionExpiredBanner
          hasDraft
          onSignInAgain={() => {
            if (onRequestReauth) {
              onRequestReauth();
            } else {
              navigate({ view: 'login' });
            }
          }}
        />
      )}

      {overLengthBlocked && myAttempt && !isSubmitted && (
        <div
          role="alert"
          aria-live="assertive"
          className="rounded-2xl border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-tint)] px-4 py-3 text-xs sm:text-sm text-[var(--text-ink)]"
        >
          <p className="font-semibold text-[var(--semantic-danger)]">
            Jawaban melebihi batas 20.000 karakter
          </p>
          <p className="mt-0.5 text-[var(--text-ink-2)]">
            Teks yang Anda ketik tetap disimpan di perangkat ini, namun belum dapat dikirim sebelum diringkas.
          </p>
        </div>
      )}

      {myAttempt &&
        !isSubmitted &&
        !effectiveOffline &&
        !effectiveExpired &&
        !overLengthBlocked &&
        saveState !== 'saved' &&
        saveState !== 'conflict' &&
        saveState !== 'closed' &&
        saveState !== 'final' && (
          <div
            role="status"
            className="p-3 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-[var(--text-ink-2)]"
          >
            <span>{saveMessage || 'Perubahan belum tersimpan ke server.'}</span>
            <button
              type="button"
              onClick={() => void autosaverRef.current?.flush()}
              className="px-3 py-1.5 text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-ink)]"
            >
              Coba lagi
            </button>
          </div>
        )}

      {saveState === 'closed' && myAttempt && !isSubmitted && (
        <div
          role="status"
          className="p-3 border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] rounded-xl text-xs sm:text-sm text-[var(--text-ink)]"
        >
          {saveMessage || 'Sesi kelas telah ditutup oleh dosen.'}
        </div>
      )}

      {editingElsewhere && myAttempt && !isSubmitted && (
        <div
          role="alert"
          className="p-3 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-xl text-xs sm:text-sm text-[var(--text-ink-2)]"
        >
          Sesi ini sedang dibuka di tab lain. Perubahan dapat saling menimpa.
        </div>
      )}

      <ConflictDialog
        open={Boolean(conflictDraft && myAttempt && !isSubmitted)}
        title="Konflik versi jawaban kelas live"
        description="Jawaban Anda di server berbeda dengan draf di perangkat ini. Pilih versi yang ingin disimpan untuk tiap bagian."
        fields={
          conflictDraft
            ? session.elements.map((el, idx): ConflictField => ({
                id: el.id,
                label: `Soal ${idx + 1}: ${el.title || el.instruction}`,
                yours: String(conflictDraft.submitted[el.id] ?? ''),
                theirs: String(conflictDraft.current[el.id] ?? ''),
              }))
            : []
        }
        onCancel={() => setConflictDraft(null)}
        onMergeAndSave={(resolved) => {
          if (!conflictDraft) return;
          const mergedAnswers: Record<string, unknown> = {
            ...conflictDraft.current,
            ...resolved,
          };
          autosaverRef.current?.restore(mergedAnswers, conflictDraft.revision);
          autosaverRef.current?.edit(mergedAnswers, conflictDraft.revision);
          setDraftAnswers(mergedAnswers);
          const pending = autosaverRef.current?.getPending();
          if (pending && draftKey) {
            writeLiveDraft(localStorageOrNull(), draftKey, {
              answers: mergedAnswers,
              baseRevision: conflictDraft.revision,
              pendingRequestId: pending.requestId,
              updatedAt: Date.now(),
            });
          }
          setConflictDraft(null);
          setSaveState('unsaved');
          setSaveMessage('Belum tersimpan.');
          void autosaverRef.current?.flush();
        }}
      />

      {/* Autosave Draft Recovery Banner */}
      {hasRecoverableDraft && !isSubmitted && (
        <div className="p-4 bg-[var(--brand-tint)] border border-[var(--brand-action)]/25 rounded-xl flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--text-ink)]">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
            <span>Draf jawaban dari koneksi atau tab sebelumnya ditemukan di perangkat ini.</span>
          </div>
          <button
            onClick={handleRecoverDraft}
            className="px-3 py-1.5 text-xs font-medium bg-[var(--brand-action)] text-white rounded-lg"
          >
            Pulihkan Jawaban
          </button>
        </div>
      )}

      {/* Post-class Lecturer Feedback */}
      {isSubmitted && myAttempt?.feedback && (
        <div className="p-4 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-xl text-sm text-[var(--text-ink)]">
          <p className="text-xs font-semibold text-[var(--semantic-success)]">Umpan Balik Dosen</p>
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
        checkInClosed ? (
          <div
            role="status"
            aria-live="polite"
            className="bento-card border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)]/40 p-8 text-center space-y-3"
          >
            <p className="text-base font-bold text-[var(--text-ink)]">
              Jendela masuk kelas sudah ditutup
            </p>
            <p className="text-xs sm:text-sm text-[var(--text-ink-2)] max-w-md mx-auto leading-relaxed">
              Waktu check-in untuk sesi ini telah berakhir ({session.joinWindowLabel}). Hubungi dosen pengampu apabila Anda membutuhkan akses susulan.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'jadwal' })}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
              >
                Kembali ke Jadwal Kelas
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center space-y-3">
            <p className="text-base font-semibold text-[var(--text-ink)]">
              Jendela masuk terbuka ({session.elements.length} aktivitas · {totalPoints} poin)
            </p>
            <p className="text-sm text-[var(--text-ink-3)] max-w-md mx-auto">
              Lakukan check-in untuk mencatat kehadiran dan mengerjakan semua aktivitas. Jawaban Anda disimpan otomatis.
            </p>
            <button
              onClick={() => checkInLiveSession(session.id)}
              className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-sm font-medium rounded-lg"
            >
              Check In Sekarang
            </button>
          </div>
        )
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
