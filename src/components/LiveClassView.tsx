import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  ListChecks,
  Pause,
  Play,
  RefreshCw,
  Save,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { ActivityElementRenderer } from './ActivityElementRenderer';
import { StudentKegiatanDrawer } from './live/StudentKegiatanDrawer';
import { ActivityBody, ActivityStepDots } from './activities';
import { StudentResultsView } from './live/StudentResultsView';
import { LecturerLiveMonitor } from './live/LecturerLiveMonitor';
import { BackButton } from './ui/BackButton';
import { createAutosaver } from '../utils/autosave';
import { liveDraftKey, readLiveDraft, writeLiveDraft, clearLiveDraft } from '../utils/liveDraft';
import { classifySaveError } from '../utils/saveError';
import { liveAnswerIssue } from '../utils/answerCompleteness';
import { downloadTextFile } from '../utils/formatters';
import { getActiveMockMode, subscribeAuthSync } from '../data/api';
import { isSafeBuilderUrl } from '../shared/publishIssues';
import { scoreLiveAnswers } from '../shared/liveScoring';
import { groupIntoActivities, isActivityDone, type ActivityGroup } from '../shared/activities';
import {
  READING_FOLD_DEFAULT_OPEN_TYPES,
  computeLiveSessionWindow,
  countActivityProgress,
  formatCountdownClock,
  formatJakartaDateShort,
  formatJakartaTime24,
  formatRemainingDuration,
  getElementBilingualCopy,
  isElementRequired,
  isLiveResultsReleased,
} from '../shared/liveClassHelpers';
import { ErrorShake } from './motion';
import {
  ConflictDialog,
  ConflictField,
  ForbiddenState,
  LoadingSkeleton,
  SessionExpiredBanner,
} from './states';
import { useI18n } from '../i18n';
import type { ActivityElement } from '../types/lms';

interface LiveClassViewProps {
  courseId: string;
  sessionId: string;
  onRequestReauth?: () => void;
}

function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Inline material block rendered inside the collapsible "Petunjuk & materi" fold. */
const FocusFoldMaterials: React.FC<{
  element: ActivityElement;
  showSubtitles: boolean;
}> = ({ element, showSubtitles }) => {
  const { t, formatNumber } = useI18n();
  const [explainerStep, setExplainerStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const durationSec = useMemo(() => {
    const m = /\((\d{1,2}):(\d{2})\)/.exec(element.title);
    return m ? Number(m[1]) * 60 + Number(m[2]) : 75;
  }, [element.title]);

  useEffect(() => {
    setExplainerStep(0);
    setPlaying(false);
    setElapsed(0);
  }, [element.id]);

  useEffect(() => {
    if (!playing || element.type !== 'audio') return;
    const id = window.setInterval(() => {
      setElapsed((prev) => {
        if (prev + 1 >= durationSec) {
          setPlaying(false);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [durationSec, element.type, playing]);

  const bilingual = getElementBilingualCopy(element, showSubtitles);
  const formatMmSs = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-3.5 pt-3 border-t border-[var(--border-subtle)]">
      {/* German main instruction + smaller grey Indonesian subtitle underneath */}
      <div className="space-y-0.5">
        {bilingual.german && (
          <p className="text-sm sm:text-[15px] text-[var(--text-ink)] leading-relaxed">
            {bilingual.german}
          </p>
        )}
        {bilingual.showSubtitle && (
          <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
            {bilingual.indonesian}
          </p>
        )}
      </div>

      {/* Teacher body text */}
      {element.bodyText && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink-2)] leading-relaxed">
          {element.bodyText}
        </div>
      )}

      {/* Reading passage */}
      {element.passageText && (
        <blockquote className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink)] leading-relaxed">
          {element.passageText}
        </blockquote>
      )}

      {/* Lesson explainer steps */}
      {element.explainerSteps && element.explainerSteps.length > 0 && (
        <div className="border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {element.explainerSteps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setExplainerStep(idx)}
                className={`flex-1 px-2.5 py-2 text-xs font-medium transition-colors ${
                  explainerStep === idx
                    ? 'bg-[var(--bg-surface)] text-[var(--brand-text)] border-b-2 border-[var(--brand-action)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('activity.explainer.step', { index: idx + 1 })}
              </button>
            ))}
          </div>
          <div className="p-4 bg-[var(--bg-surface)] space-y-1">
            <p className="text-sm font-semibold text-[var(--text-ink)]">
              {element.explainerSteps[explainerStep]?.heading}
            </p>
            <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">
              {element.explainerSteps[explainerStep]?.detail}
            </p>
          </div>
        </div>
      )}

      {/* Image */}
      {element.type === 'image' && (
        <figure className="space-y-1.5">
          {element.mediaUrl && isSafeBuilderUrl(element.mediaUrl) ? (
            <img
              src={element.mediaUrl}
              alt={element.altText || element.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-72 object-cover rounded-xl border border-[var(--border-subtle)]"
            />
          ) : (
            <div className="h-36 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-[var(--text-ink-3)]">
              {t('activity.noImageAttached')}
            </div>
          )}
          {element.altText && (
            <figcaption className="text-xs text-[var(--text-ink-3)]">
              {t('activity.altTextLabel', { text: element.altText })}
            </figcaption>
          )}
        </figure>
      )}

      {/* Audio player (idle / playing) */}
      {element.type === 'audio' && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="w-9 h-9 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white flex items-center justify-center shrink-0"
                aria-label={t(playing ? 'activity.audio.pause' : 'activity.audio.play')}
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                  {element.mediaName || t('activity.audio.defaultName')}
                </p>
                <p className="text-xs text-[var(--text-ink-3)]">
                  {t(playing ? 'liveClass.elements.audioPlaying' : 'liveClass.elements.audioIdle')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                {formatMmSs(elapsed)} / {formatMmSs(durationSec)}
              </span>
              <Volume2 className={`w-4 h-4 ${playing ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'}`} />
            </div>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--brand-action)] transition-all duration-300"
              style={{ width: `${Math.min(100, (elapsed / Math.max(1, durationSec)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Video player */}
      {element.type === 'video' && (
        <div className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--control-dark)] text-[var(--on-control-dark)] p-5 flex flex-col items-center justify-center gap-2 text-center">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="w-10 h-10 rounded-full bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--brand-tint)] flex items-center justify-center"
            aria-label={t(playing ? 'activity.video.pause' : 'activity.video.play')}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <p className="text-sm font-medium">{element.mediaName || t('activity.video.defaultName')}</p>
          <p className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
            {t(playing ? 'activity.video.playing' : 'activity.video.paused')}
          </p>
        </div>
      )}

      {/* Links & downloadable files */}
      {(element.linkUrl || (element.type === 'link_file' && element.mediaName)) && (
        <div className="flex flex-wrap items-center gap-2">
          {element.linkUrl && isSafeBuilderUrl(element.linkUrl) && (
            <a
              href={element.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="break-all">{element.linkLabel || element.linkUrl}</span>
            </a>
          )}
          {element.type === 'link_file' && element.mediaName && (
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  element.mediaName!,
                  `${t('activity.resourceFrom', { title: element.title })}\n${bilingual.german}\n`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] rounded-lg"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{element.mediaName}</span>
              {element.mediaSizeKb && (
                <span className="font-mono-tabular text-[var(--text-ink-3)]">
                  {formatNumber(element.mediaSizeKb)} KB
                </span>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export const LiveClassView: React.FC<LiveClassViewProps> = ({
  courseId,
  sessionId,
  onRequestReauth,
}) => {
  const { t, locale, formatNumber } = useI18n();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';
  const tRef = useRef(t);
  tRef.current = t;
  const maxCharsFormatted = formatNumber(20000);

  const {
    role,
    liveSessions,
    students,
    attendance,
    currentStudent,
    authUser,
    getCourseById,
    checkInLiveSession,
    saveLiveAnswer,
    submitLiveSession,
    gradeLiveAttempt,
    publishLiveSession,
    releaseLiveSessionResults,
    updateLiveSessionAttendance,
    refreshLiveSession,
    navigate,
    goBack,
    pushToast,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    isOffline,
    sessionExpired,
  } = useLMS();

  const course = getCourseById(courseId);
  const session = liveSessions.find((s) => s.id === sessionId);
  const myAttempt = session?.attempts[currentStudent.id];
  const isSubmitted = Boolean(myAttempt?.submittedAt);

  // Live clock for countdown & remaining class window pill
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Student focus / visibilitychange refresh so students see when the class ends or results release
  const sessionIdForFocus = session?.id;
  const sessionStatusForFocus = session?.status;
  const sessionReleasedForFocus = Boolean(session?.resultsReleasedAt);
  useEffect(() => {
    if (role !== 'mahasiswa' || !sessionIdForFocus) return;
    if (sessionStatusForFocus === 'cancelled') return;
    if (sessionStatusForFocus === 'completed' && sessionReleasedForFocus) return;
    const triggerRefresh = () => {
      if (document.hidden) return;
      void refreshLiveSession(sessionIdForFocus);
    };
    const onVisibility = () => {
      if (!document.hidden) triggerRefresh();
    };
    window.addEventListener('focus', triggerRefresh);
    document.addEventListener('visibilitychange', onVisibility);
    // While the class is running or waiting for the lecturer to release results, also poll lightly
    // so the student sees the class end / results release without switching tabs.
    const pollId = window.setInterval(triggerRefresh, 20_000);
    return () => {
      window.clearInterval(pollId);
      window.removeEventListener('focus', triggerRefresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    refreshLiveSession,
    role,
    sessionIdForFocus,
    sessionReleasedForFocus,
    sessionStatusForFocus,
  ]);

  // Student focus state
  const [activeIndex, setActiveIndex] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [foldOpenById, setFoldOpenById] = useState<Record<string, boolean>>({});
  const [viewedOptionalIds, setViewedOptionalIds] = useState<Set<string>>(() => new Set());
  const sessionElementsForGroups = session?.elements;
  const sessionActivitiesForGroups = session?.activities;
  // A student-facing step is an activity: one or more elements shown together.
  // Sessions without activities keep one element per step.
  const groups = useMemo<ActivityGroup[]>(
    () =>
      sessionElementsForGroups
        ? groupIntoActivities(sessionElementsForGroups, sessionActivitiesForGroups, {
            legacy: 'per-element',
          })
        : [],
    [sessionElementsForGroups, sessionActivitiesForGroups]
  );
  const [manualSaving, setManualSaving] = useState(false);
  const [lastSavedIso, setLastSavedIso] = useState<string | null>(null);

  // Autosave, draft, offline & conflict state (preserving all existing behavior)
  const [offlineSim, setOfflineSim] = useState(() => getActiveMockMode() === 'offline');
  const [hasRecoverableDraft, setHasRecoverableDraft] = useState(false);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, unknown>>({});
  const [saveState, setSaveState] = useState<
    'saved' | 'saving' | 'unsaved' | 'offline' | 'expired' | 'conflict' | 'closed' | 'final' | 'server'
  >('saved');
  const [submitting, setSubmitting] = useState(false);
  const [replayingSync, setReplayingSync] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [editingElsewhere, setEditingElsewhere] = useState(false);
  const [conflictDraft, setConflictDraft] = useState<{
    current: Record<string, unknown>;
    submitted: Record<string, unknown>;
    revision: number;
  } | null>(null);
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const autosaverRef = useRef<ReturnType<typeof createAutosaver> | null>(null);
  const offlineSimRef = useRef(offlineSim);
  offlineSimRef.current = offlineSim;
  const draftCheckedKeyRef = useRef<string | null>(null);
  const draftKey = liveDraftKey(authUser?.id || currentStudent.id, sessionId);

  // Clamp activeIndex if session elements change
  useEffect(() => {
    if (!session) return;
    if (activeIndex >= groups.length && groups.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, groups.length, session]);

  // Mark optional/material elements of the open activity as visited
  useEffect(() => {
    if (!session || !myAttempt) return;
    const current = groups[activeIndex];
    if (!current) return;
    const unseen = current.elements.filter((el) => !isElementRequired(el)).map((el) => el.id);
    if (unseen.length === 0) return;
    setViewedOptionalIds((prev) => {
      if (unseen.every((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      unseen.forEach((id) => next.add(id));
      return next;
    });
  }, [activeIndex, groups, myAttempt, session]);

  useEffect(() => {
    if (myAttempt?.lastSavedAt) {
      setLastSavedIso(myAttempt.lastSavedAt);
    }
  }, [myAttempt?.lastSavedAt]);

  // Recover local draft once per session load (clears automatically once recovered, dismissed, or synced)
  useEffect(() => {
    if (role !== 'mahasiswa' || !session || !draftKey) return;
    const attempt = session.attempts[currentStudent.id];
    if (attempt?.submittedAt || session.status === 'cancelled') {
      clearLiveDraft(localStorageOrNull(), draftKey);
      if (attempt) setDraftAnswers(attempt.answers);
      setHasRecoverableDraft(false);
      draftCheckedKeyRef.current = null;
      return;
    }
    const checkToken = `${session.id}:${draftKey}`;
    if (draftCheckedKeyRef.current === checkToken) return;
    draftCheckedKeyRef.current = checkToken;

    const saved = readLiveDraft(localStorageOrNull(), draftKey);
    if (!saved) {
      setHasRecoverableDraft(false);
      return;
    }
    const serverAnswers = attempt?.answers ?? {};
    if (JSON.stringify(saved.answers) === JSON.stringify(serverAnswers)) {
      clearLiveDraft(localStorageOrNull(), draftKey);
      setDraftAnswers(serverAnswers);
      setHasRecoverableDraft(false);
      return;
    }
    setDraftAnswers(saved.answers);
    setHasRecoverableDraft(true);
  }, [currentStudent.id, draftKey, role, session]);

  // Clear stale offline saveState once connectivity returns and no pending edits remain
  useEffect(() => {
    if (
      !offlineSim &&
      !isOffline &&
      (typeof navigator === 'undefined' || navigator.onLine !== false) &&
      saveState === 'offline' &&
      !autosaverRef.current?.getPending()
    ) {
      setSaveState('saved');
      setSaveMessage('');
    }
  }, [isOffline, offlineSim, saveState]);

  useEffect(
    () =>
      subscribeAuthSync((event) => {
        if (event.type === 'login' && event.userId === authUser?.id && autosaverRef.current) {
          setSaveState('unsaved');
          setSaveMessage(tRef.current('liveClass.save.unsaved'));
          autosaverRef.current.reconnect();
        }
      }),
    [authUser?.id]
  );

  // Autosaver + BroadcastChannel + online/storage listeners (unchanged contract)
  useEffect(() => {
    if (role !== 'mahasiswa' || !session || !myAttempt || !draftKey) return;
    if (myAttempt.submittedAt || session.status === 'cancelled') {
      clearLiveDraft(localStorageOrNull(), draftKey);
      setDraftAnswers(myAttempt.answers);
      setHasRecoverableDraft(false);
      return;
    }
    const autosaver = createAutosaver({
      save: async (payload) => {
        if (offlineSimRef.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          const offlineErr = Object.assign(new Error(tRef.current('liveClass.save.deviceOffline')), {
            code: 'OFFLINE',
            status: 0,
          });
          setSaveState('offline');
          setSaveMessage(tRef.current('liveClass.save.offlineStored'));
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
          const result = await saveLiveAnswer(
            session.id,
            payload.answers,
            payload.baseRevision,
            payload.requestId
          );
          autosaver.setRevision(result.revision ?? payload.baseRevision + 1);
          setLastSavedIso(new Date().toISOString());
          const stored = readLiveDraft(localStorageOrNull(), draftKey);
          const savedCurrentDraft =
            stored?.pendingRequestId === payload.requestId &&
            JSON.stringify(stored.answers) === JSON.stringify(payload.answers);
          if (savedCurrentDraft || !stored) {
            if (stored) clearLiveDraft(localStorageOrNull(), draftKey);
            setHasRecoverableDraft(false);
            setSaveState('saved');
            setSaveMessage('');
          }
          return result;
        } catch (error) {
          const classified = classifySaveError(error);
          setSaveState(classified.kind);
          setSaveMessage(classified.message);
          if (classified.kind === 'conflict') {
            const errPayload = (
              error as {
                payload?: {
                  currentAnswers?: Record<string, unknown>;
                  submittedAnswers?: Record<string, unknown>;
                  currentRevision?: number;
                };
              }
            ).payload;
            if (errPayload?.currentAnswers) {
              setConflictDraft({
                current: errPayload.currentAnswers,
                submitted: errPayload.submittedAnswers ?? errPayload.currentAnswers,
                revision: errPayload.currentRevision ?? 0,
              });
            }
          }
          const pending = autosaver.getPending();
          if (pending?.requestId === payload.requestId) {
            writeLiveDraft(localStorageOrNull(), draftKey, {
              answers: payload.answers,
              baseRevision: payload.baseRevision,
              pendingRequestId: payload.requestId,
              updatedAt: Date.now(),
            });
          }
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
        if (autosaver.getPending()) {
          setSaveState('unsaved');
          setSaveMessage(tRef.current('liveClass.save.reconnecting'));
          autosaver.reconnect();
        } else {
          setSaveState((prev) => (prev === 'offline' ? 'saved' : prev));
          setSaveMessage('');
        }
      }
    };
    const onOffline = () => {
      setSaveState('offline');
      setSaveMessage(tRef.current('liveClass.save.offlineStored'));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === draftKey && event.newValue) setEditingElsewhere(true);
    };
    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(`larasv2-live:${draftKey}`)
        : null;
    channel?.postMessage({ type: 'editing', at: Date.now() });
    if (channel) {
      channel.onmessage = (event) => {
        if (event.data?.type === 'editing') setEditingElsewhere(true);
      };
    }
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('storage', onStorage);
    return () => {
      autosaver.dispose();
      autosaverRef.current = null;
      channel?.close();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('storage', onStorage);
    };
  }, [draftKey, myAttempt?.studentId, myAttempt?.submittedAt, role, saveLiveAnswer, session?.id, session?.status]);

  useEffect(() => {
    if (!myAttempt || myAttempt.submittedAt) return;
    const saver = autosaverRef.current;
    if (saver && Number.isInteger(myAttempt.revision) && saver.getRevision() !== myAttempt.revision) {
      saver.setRevision(myAttempt.revision ?? 0);
    }
  }, [myAttempt?.revision, myAttempt?.submittedAt]);

  // ==========================================
  // ACCESS / PRE-CLASS LOADING / ERROR / EMPTY
  // ==========================================
  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  // 1a. Memuat (skeleton)
  if (workspaceLoading && (!course || !session)) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6">
        <LoadingSkeleton variant="detail" label={t('liveClass.loading')} />
      </div>
    );
  }

  // 1b. Galat ("Kelas tidak bisa dimuat", Coba lagi, saved answers are safe)
  if (workspaceError && (!course || !session)) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-[var(--text-ink)]">
              {t('liveClass.pre.errorTitle')}
            </h1>
            <p className="text-sm text-[var(--text-ink-2)]">
              {t('liveClass.pre.errorSavedSafe')}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void refreshWorkspace()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white"
            >
              <RefreshCw className="w-4 h-4" />
              {t('common.retry')}
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'beranda' })}
              className="px-4 py-2 rounded-xl text-sm font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              {t('common.backToHome')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 1c. Kosong ("Belum ada kelas terjadwal")
  if (!course || !session) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-5">
        <BackButton
          fallback={
            course
              ? { view: 'course', courseId: course.id, tab: 'jadwal' }
              : { view: 'beranda' }
          }
          variant="link"
        />
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] flex items-center justify-center mx-auto">
            <Calendar className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-[var(--text-ink)]">
              {t('liveClass.pre.emptyTitle')}
            </h1>
            <p className="text-sm text-[var(--text-ink-3)]">
              {t('liveClass.pre.emptyDesc')}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // LECTURER LIVE MONITOR (SECTION B)
  // ==========================================
  if (role === 'dosen') {
    const linkedAttendance = attendance.find(
      (att) => att.courseId === session.courseId && att.date === session.scheduledDate
    );

    return (
      <LecturerLiveMonitor
        course={course}
        session={session}
        students={students}
        linkedAttendance={linkedAttendance}
        onEditInBuilder={() =>
          navigate({ view: 'builder', courseId: course.id, sessionId: session.id })
        }
        onEndClass={async () => {
          await publishLiveSession(session.id, 'completed');
        }}
        onCancelClass={async () => {
          await publishLiveSession(session.id, 'cancelled');
        }}
        onReleaseResults={() => releaseLiveSessionResults(session.id)}
        onGradeAttempt={(studentId, score, feedback) => {
          gradeLiveAttempt(session.id, studentId, score, feedback);
        }}
        onSetLiveAttendance={(studentIds, status) =>
          updateLiveSessionAttendance(session.id, studentIds, status)
        }
        onRefresh={() => refreshLiveSession(session.id)}
        onToast={pushToast}
      />
    );
  }

  // ==========================================
  // STUDENT LIVE CLASS (SECTION A)
  // ==========================================
  const windowInfo = computeLiveSessionWindow(session, now, localeKey);
  const mergedAnswers: Record<string, unknown> = {
    ...(myAttempt?.answers ?? {}),
    ...draftAnswers,
  };
  const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);
  const showPlannedTime = session.elements.some((el) => (el.plannedMinutes ?? 0) > 0);
  const resultsReleased = isLiveResultsReleased(session, myAttempt);

  // Reference scoreLiveAnswers to ensure shared scoring consistency
  const _previewAutoScore = myAttempt ? scoreLiveAnswers(session.elements, mergedAnswers) : 0;
  void _previewAutoScore;

  // Cancelled class state (always shown for students — never show check-in, editor, or results)
  if (session.status === 'cancelled') {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5 overflow-x-hidden">
        <BackButton
          fallback={{ view: 'course', courseId: course.id, tab: 'jadwal' }}
          variant="link"
        />
        <section className="bg-[var(--bg-surface)] border border-[var(--semantic-danger)]/35 rounded-2xl p-6 sm:p-8 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-ink-3)]">
              <span className="px-2.5 py-0.5 rounded-full font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/35">
                {t('liveClass.pre.cancelledPill')}
              </span>
              <span className="font-mono-tabular">
                {formatJakartaDateShort(session.scheduledDate, localeKey)} · {windowInfo.classRangeText}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-ink)] line-through decoration-[var(--semantic-danger)]/60">
              {session.title}
            </h1>
          </div>
          <p className="text-sm text-[var(--text-ink-2)]">{t('liveClass.pre.cancelledDesc')}</p>
        </section>
      </div>
    );
  }

  // 7. Results screen (ONLY after class ends and lecturer releases results)
  if (myAttempt && resultsReleased) {
    return (
      <StudentResultsView
        course={course}
        session={session}
        attempt={myAttempt}
        showSubtitles
        onBackToSchedule={() => goBack({ view: 'course', courseId: course.id, tab: 'jadwal' })}
        onGoToMaterials={() => navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' })}
      />
    );
  }

  // 1d–1g. Pre-class states (when student has not checked in yet)
  if (!myAttempt) {
    const isCheckinOpen =
      windowInfo.preClassState === 'checkin' ||
      (session.status === 'live' && session.joinWindowOpen === true && !windowInfo.isCompleted);

    const effectivePreState = isCheckinOpen ? 'checkin' : windowInfo.preClassState;

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5 overflow-x-hidden">
        <BackButton
          fallback={{ view: 'course', courseId: course.id, tab: 'jadwal' }}
          variant="link"
        />

        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-ink-3)]">
              {effectivePreState === 'dibatalkan' && (
                <span className="px-2.5 py-0.5 rounded-full font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/35">
                  {t('liveClass.pre.cancelledPill')}
                </span>
              )}
              <span className="font-mono-tabular">
                {formatJakartaDateShort(session.scheduledDate, localeKey)} · {windowInfo.classRangeText}
              </span>
              <span>·</span>
              <span>
                {t('courseLive.activities', {
                  count: session.elements.length,
                  points: totalPoints,
                })}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-ink)]">{session.title}</h1>
          </div>

          {effectivePreState === 'dibatalkan' && (
            <p className="text-sm text-[var(--text-ink-2)]">
              {t('liveClass.pre.cancelledDesc')}
            </p>
          )}

          {effectivePreState === 'tunggu' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[var(--text-ink-3)]">
                    {t('liveClass.pre.waitTitle')}
                  </p>
                  <p className="text-xs text-[var(--text-ink-2)] mt-0.5">
                    {windowInfo.joinWindowLabel}
                  </p>
                </div>
                {windowInfo.untilOpenMs > 0 && (
                  <div className="text-right">
                    <p className="text-[11px] text-[var(--text-ink-3)]">
                      {t('liveClass.pre.waitCountdownLabel')}
                    </p>
                    <p className="font-mono-tabular text-lg font-bold text-[var(--brand-text)]">
                      {formatCountdownClock(windowInfo.untilOpenMs)}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled
                  className="px-5 py-2.5 rounded-xl text-sm font-medium bg-[var(--brand-action)] text-white disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {t('liveClass.pre.checkInAction')}
                </button>
                <span className="text-xs text-[var(--text-ink-3)]">
                  {t('liveClass.pre.waitDisabledReason')}
                </span>
              </div>
            </div>
          )}

          {effectivePreState === 'checkin' && (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[var(--text-ink-2)] leading-relaxed">
                {t('liveClass.pre.checkInLateHint', { window: windowInfo.joinRangeText })}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void checkInLiveSession(session.id)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white transition-colors"
                >
                  <span>{t('liveClass.pre.checkInAction')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {effectivePreState === 'tutup' && (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[var(--text-ink-2)]">
                {t('liveClass.joinClosed.description', { window: windowInfo.joinRangeText })}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled
                  className="px-5 py-2.5 rounded-xl text-sm font-medium bg-[var(--brand-action)] text-white disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {t('liveClass.pre.checkInAction')}
                </button>
                <span className="text-xs text-[var(--text-ink-3)]">
                  {t('liveClass.pre.closedDisabledReason')}
                </span>
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }

  // ==========================================
  // STUDENT FOCUS LAYOUT (CHECKED IN)
  // ==========================================
  const sessionClosed = session.status === 'completed';
  const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const effectiveOffline = offlineSim || isOffline || browserOffline || saveState === 'offline';
  const effectiveExpired = saveState === 'expired' || sessionExpired;

  const handleRecoverDraft = () => {
    const saver = autosaverRef.current;
    saver?.edit(draftAnswers, saver.getRevision());
    setHasRecoverableDraft(false);
    void saver?.flush().then((ok) => {
      if (ok) {
        if (draftKey) clearLiveDraft(localStorageOrNull(), draftKey);
        pushToast(t('liveClass.toast.draftRecovered'), 'success');
      } else {
        setSaveState('server');
        setSaveMessage(t('liveClass.save.draftFailed'));
      }
    });
  };

  const handleDismissDraft = () => {
    if (draftKey) clearLiveDraft(localStorageOrNull(), draftKey);
    const serverAnswers = myAttempt.answers ?? {};
    setDraftAnswers(serverAnswers);
    autosaverRef.current?.restore(serverAnswers, myAttempt.revision ?? 0);
    setHasRecoverableDraft(false);
    setSaveState('saved');
    setSaveMessage('');
  };

  const handleReplayOfflineSync = async () => {
    if (!autosaverRef.current || replayingSync) return;
    setReplayingSync(true);
    try {
      const ok = await autosaverRef.current.flush();
      if (ok) {
        setHasRecoverableDraft(false);
        pushToast(t('liveClass.toast.offlineSynced'), 'success');
      }
    } finally {
      setReplayingSync(false);
    }
  };

  const handleManualSave = async () => {
    if (isSubmitted || sessionClosed || effectiveOffline || manualSaving) return;
    setManualSaving(true);
    try {
      const saver = autosaverRef.current;
      if (saver) {
        saver.edit(mergedAnswers, saver.getRevision());
        const ok = await saver.flush();
        if (ok) {
          setHasRecoverableDraft(false);
          setSaveState('saved');
          setLastSavedIso(new Date().toISOString());
        }
      }
    } finally {
      setManualSaving(false);
    }
  };

  const handleLoadServerVersion = () => {
    if (!conflictDraft) return;
    const serverAnswers = { ...conflictDraft.current };
    setDraftAnswers(serverAnswers);
    autosaverRef.current?.restore(serverAnswers, conflictDraft.revision);
    if (draftKey) clearLiveDraft(localStorageOrNull(), draftKey);
    setHasRecoverableDraft(false);
    setConflictDraft(null);
    setConflictDialogOpen(false);
    setSaveState('saved');
    setSaveMessage('');
  };

  const handleSubmit = async () => {
    if (submitting || !session || !myAttempt || effectiveOffline || sessionClosed) return;
    const issue = liveAnswerIssue(session.elements, mergedAnswers);
    if (issue) {
      setSaveMessage(
        issue === 'too_long'
          ? t('liveClass.validation.tooLong', { limit: maxCharsFormatted })
          : t('liveClass.validation.incomplete')
      );
      setSaveState('unsaved');
      return;
    }
    setSubmitting(true);
    try {
      const flushed = await autosaverRef.current?.flush();
      if (flushed === false) {
        setSaveMessage(t('liveClass.save.flushFailedBeforeSubmit'));
        setSaveState((state) => (state === 'conflict' || state === 'expired' ? state : 'server'));
        return;
      }
      const submitted = await submitLiveSession(session.id);
      if (submitted) {
        autosaverRef.current?.finalize();
        if (draftKey) clearLiveDraft(localStorageOrNull(), draftKey);
        setHasRecoverableDraft(false);
        setSaveState('final');
        setDrawerOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAnswerChange = (elementId: string, value: unknown) => {
    if (!session || !myAttempt || !draftKey || isSubmitted || sessionClosed) return;
    const next = { ...myAttempt.answers, ...draftAnswers, [elementId]: value };
    setDraftAnswers(next);
    writeLiveDraft(localStorageOrNull(), draftKey, {
      answers: next,
      baseRevision: autosaverRef.current?.getRevision() ?? myAttempt.revision ?? 0,
      updatedAt: Date.now(),
    });
    const issue = liveAnswerIssue(session.elements, next);
    if (issue === 'too_long') {
      autosaverRef.current?.hold();
      setSaveState('unsaved');
      setSaveMessage(t('liveClass.validation.tooLongStored', { limit: maxCharsFormatted }));
      return;
    }
    const saver = autosaverRef.current;
    saver?.edit(next);
    const pending = saver?.getPending();
    if (pending) {
      writeLiveDraft(localStorageOrNull(), draftKey, {
        answers: next,
        baseRevision: pending.baseRevision,
        pendingRequestId: pending.requestId,
        updatedAt: Date.now(),
      });
    }
    const isNowOffline = offlineSim || isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
    setSaveState(isNowOffline ? 'offline' : 'unsaved');
    setSaveMessage(
      isNowOffline ? t('liveClass.save.offlineStored') : t('liveClass.save.unsaved')
    );
  };

  const overLengthBlocked = liveAnswerIssue(session.elements, mergedAnswers) === 'too_long';

  const progress = countActivityProgress(session.elements, mergedAnswers, viewedOptionalIds);
  const currentGroup = groups[activeIndex];
  const isLastActivity = activeIndex >= groups.length - 1;

  const isFoldOpenFor = (element: ActivityElement) =>
    foldOpenById[element.id] ?? READING_FOLD_DEFAULT_OPEN_TYPES.has(element.type);

  const toggleFold = (element: ActivityElement) => {
    setFoldOpenById((prev) => ({
      ...prev,
      [element.id]: !(prev[element.id] ?? READING_FOLD_DEFAULT_OPEN_TYPES.has(element.type)),
    }));
  };

  const saveIndicatorLabel = (() => {
    if (effectiveOffline) return t('liveClass.focus.waitingConnection');
    if (saveState === 'saving' || manualSaving) return t('liveClass.focus.saving');
    if (saveState === 'unsaved' || saveState === 'server') return t('liveClass.focus.unsaved');
    const timeStr = formatJakartaTime24(lastSavedIso || myAttempt.lastSavedAt || new Date());
    return t('liveClass.focus.savedAt', { time: timeStr });
  })();

  const teacherNote =
    session.elements.find((el) => el.type === 'text' && el.bodyText)?.bodyText ??
    t('liveClass.drawer.teacherNoteFallback');

  const bookReference = currentGroup
    ? (currentGroup.elements.find((el) => el.linkLabel || el.mediaName)?.linkLabel ??
        currentGroup.elements.find((el) => el.mediaName)?.mediaName ??
        '')
    : '';

  const saveButtonDisabled = isSubmitted || sessionClosed || effectiveOffline || manualSaving;
  const saveDisabledReason = isSubmitted
    ? t('liveClass.focus.saveDisabledSubmitted')
    : sessionClosed
    ? t('liveClass.banner.resultsPendingRelease')
    : effectiveOffline
    ? t('liveClass.focus.saveDisabledOffline')
    : '';

  const finishDisabled = isLastActivity && (effectiveOffline || isSubmitted || sessionClosed);
  const finishDisabledReason = isLastActivity
    ? effectiveOffline
      ? t('liveClass.banner.offlineSubmitDisabled')
      : sessionClosed && !isSubmitted
      ? t('liveClass.banner.resultsPendingRelease')
      : ''
    : '';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4 overflow-x-hidden">
      {/* Slim Top Bar (NOT sticky, NOT fixed) */}
      <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <BackButton
            fallback={{ view: 'course', courseId: course.id, tab: 'jadwal' }}
            variant="icon"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[var(--text-ink-3)] truncate">
              {course.code} · {course.title}
            </p>
            <h1 className="text-sm font-semibold text-[var(--text-ink)] truncate">
              {session.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-mono-tabular px-2.5 py-1 rounded-lg border ${
              effectiveOffline
                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30'
                : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)]'
            }`}
          >
            {saveIndicatorLabel}
          </span>

          <button
            type="button"
            title={
              offlineSim
                ? t('liveClass.connection.offlineActive')
                : t('liveClass.connection.connected')
            }
            aria-label={
              offlineSim
                ? t('liveClass.connection.offlineActive')
                : t('liveClass.connection.connected')
            }
            onClick={() => {
              const nextOffline = !offlineSim;
              setOfflineSim(nextOffline);
              offlineSimRef.current = nextOffline;
              if (!nextOffline) {
                if (autosaverRef.current?.getPending()) {
                  setSaveState('unsaved');
                  setSaveMessage(t('liveClass.save.reconnecting'));
                  void autosaverRef.current.reconnect();
                } else {
                  setSaveState('saved');
                  setSaveMessage('');
                }
              } else {
                setSaveState('offline');
                setSaveMessage(t('liveClass.save.offlineStored'));
              }
            }}
            className={`p-2 rounded-lg border transition-colors ${
              offlineSim
                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/35'
                : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            {offlineSim ? (
              <WifiOff className="w-3.5 h-3.5" />
            ) : (
              <Wifi className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)] whitespace-nowrap"
          >
            <ListChecks className="w-3.5 h-3.5 text-[var(--brand-text)]" />
            <span>{t('liveClass.focus.activitiesBtn')}</span>
          </button>
        </div>
      </header>

      {/* Mobile save-state sub-line so 390px screens always show save state cleanly */}
      <div className="sm:hidden flex items-center justify-between text-xs text-[var(--text-ink-3)] px-1">
        <span className="font-mono-tabular">{saveIndicatorLabel}</span>
        <span className="font-mono-tabular">
          {t('liveClass.drawer.progressSummary', {
            done: progress.doneRequired,
            total: progress.totalRequired,
          })}
        </span>
      </div>

      {/* Progress Strip: Step dots + "Kegiatan 3 dari 15" + Time pill */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-semibold text-[var(--text-ink)] font-mono-tabular">
            {t('liveClass.focus.activityCounter', {
              current: Math.min(activeIndex + 1, Math.max(1, groups.length)),
              total: groups.length,
            })}
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono-tabular font-semibold border whitespace-nowrap ${
              windowInfo.isClosingSoon
                ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/40'
                : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {windowInfo.remainingMs > 0
              ? t('liveClass.focus.timeRemaining', {
                  duration: formatRemainingDuration(windowInfo.remainingMs, localeKey),
                })
              : t('liveClass.focus.timeEnded')}
          </span>
        </div>

        {/* Tappable step dots (no per-activity locking!) */}
        <ActivityStepDots
          steps={groups.map((group) => ({
            id: group.id,
            title: group.title,
            done: isActivityDone(group, mergedAnswers, viewedOptionalIds),
          }))}
          activeIndex={activeIndex}
          onSelect={setActiveIndex}
          navAriaLabel={t('liveClass.drawer.title')}
          getDotAriaLabel={(index, title) => t('liveClass.focus.dotAria', { index, title })}
        />
      </div>

      {/* Banners: Offline, Conflict, Closing soon, Submitted-waiting, Draft recovery, Session expired */}
      {effectiveOffline && !isSubmitted && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm text-[var(--text-ink)]"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <WifiOff className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />
            {t('liveClass.banner.offline')}
          </span>
          <button
            type="button"
            disabled={replayingSync}
            onClick={() => void handleReplayOfflineSync()}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink)] disabled:opacity-50"
          >
            {t('liveClass.banner.syncNow')}
          </button>
        </div>
      )}

      {conflictDraft && !isSubmitted && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/40 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm text-[var(--text-ink)]"
        >
          <span className="font-medium text-[var(--semantic-danger)]">
            {t('liveClass.banner.conflict')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLoadServerVersion}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--semantic-danger)]/40 text-[var(--text-ink)]"
            >
              {t('liveClass.banner.loadServer')}
            </button>
            <button
              type="button"
              onClick={() => setConflictDialogOpen(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
            >
              {t('liveClass.banner.compareMerge')}
            </button>
          </div>
        </div>
      )}

      {windowInfo.isClosingSoon && !isSubmitted && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 text-xs sm:text-sm text-[var(--semantic-danger)] font-medium"
        >
          {t('liveClass.banner.closingSoon', {
            duration: formatRemainingDuration(windowInfo.remainingMs, localeKey),
          })}
        </div>
      )}

      {sessionClosed && !resultsReleased ? (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs sm:text-sm text-[var(--text-ink-2)]"
        >
          {t('liveClass.banner.resultsPendingRelease')}
        </div>
      ) : isSubmitted && !resultsReleased ? (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs sm:text-sm text-[var(--text-ink-2)]"
        >
          {t('liveClass.banner.submittedWaiting', {
            time: formatJakartaTime24(myAttempt.submittedAt ?? myAttempt.lastSavedAt),
          })}
        </div>
      ) : null}

      {effectiveExpired && !isSubmitted && (
        <SessionExpiredBanner
          hasDraft
          onSignInAgain={() => {
            if (onRequestReauth) onRequestReauth();
            else navigate({ view: 'login' });
          }}
        />
      )}

      {overLengthBlocked && !isSubmitted && (
        <ErrorShake triggerKey="over-length">
          <div
            role="alert"
            aria-live="assertive"
            className="rounded-xl border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-tint)] px-4 py-3 text-xs sm:text-sm text-[var(--text-ink)]"
          >
            <p className="font-semibold text-[var(--semantic-danger)]">
              {t('liveClass.overLength.title', { limit: maxCharsFormatted })}
            </p>
            <p className="mt-0.5 text-[var(--text-ink-2)]">
              {t('liveClass.overLength.description')}
            </p>
          </div>
        </ErrorShake>
      )}

      {saveState === 'closed' && !isSubmitted && (
        <div
          role="status"
          className="p-3.5 border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] rounded-xl text-xs sm:text-sm text-[var(--text-ink)]"
        >
          {saveMessage || t('liveClass.closedBannerFallback')}
        </div>
      )}

      {editingElsewhere && !isSubmitted && (
        <div
          role="alert"
          className="p-3.5 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-xl text-xs sm:text-sm text-[var(--text-ink-2)]"
        >
          {t('liveClass.editingElsewhere')}
        </div>
      )}

      {hasRecoverableDraft && !isSubmitted && !sessionClosed && (
        <div className="p-3.5 bg-[var(--brand-tint)] border border-[var(--brand-action)]/25 rounded-xl flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm text-[var(--text-ink)]">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
            <span>{t('liveClass.draftRecovery.banner')}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDismissDraft}
              className="px-3 py-1.5 text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] rounded-lg"
            >
              {t('liveClass.draftRecovery.dismiss')}
            </button>
            <button
              type="button"
              onClick={handleRecoverDraft}
              className="px-3 py-1.5 text-xs font-medium bg-[var(--brand-action)] text-white rounded-lg"
            >
              {t('liveClass.draftRecovery.action')}
            </button>
          </div>
        </div>
      )}

      {!isSubmitted &&
        !effectiveOffline &&
        !effectiveExpired &&
        !overLengthBlocked &&
        saveState === 'server' && (
          <div
            role="status"
            className="p-3.5 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-xl flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm text-[var(--text-ink-2)]"
          >
            <span>{saveMessage || t('liveClass.save.notSyncedFallback')}</span>
            <button
              type="button"
              onClick={() => void autosaverRef.current?.flush()}
              className="px-3 py-1.5 text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-ink)]"
            >
              {t('common.retry')}
            </button>
          </div>
        )}

      {/* One Activity Card at a Time */}
      {currentGroup ? (
        <article className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 space-y-5">
          <ActivityBody
            group={currentGroup}
            showPlannedTime={showPlannedTime}
            bookReference={bookReference}
          >
            {currentGroup.elements.map((element) => {
              const multi = currentGroup.elements.length > 1;
              const elementRequired = isElementRequired(element);
              const foldOpen = isFoldOpenFor(element);
              const globalIndex = session.elements.findIndex((el) => el.id === element.id);

              return (
                <section
                  key={element.id}
                  data-activity-element={element.id}
                  className={
                    multi
                      ? 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40 p-3.5 sm:p-4 space-y-3'
                      : 'space-y-3'
                  }
                >
                  {multi && (
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-semibold text-[var(--text-ink)] break-words">
                        {element.title}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          elementRequired
                            ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                            : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                        }`}
                      >
                        {t(
                          elementRequired
                            ? 'liveClass.focus.requiredPill'
                            : 'liveClass.focus.optionalPill'
                        )}
                      </span>
                    </div>
                  )}

                  {/* Collapsible fold: "Petunjuk & materi" */}
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleFold(element)}
                      aria-expanded={foldOpen}
                      className="w-full flex items-center justify-between gap-2 text-left text-xs sm:text-sm font-semibold text-[var(--text-ink)]"
                    >
                      <span>{t('liveClass.focus.instructionsFold')}</span>
                      {foldOpen ? (
                        <ChevronUp className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
                      )}
                    </button>

                    {foldOpen && <FocusFoldMaterials element={element} showSubtitles />}
                  </div>

                  {/* Answer area below */}
                  {elementRequired ? (
                    <div className="space-y-2">
                      <ActivityElementRenderer
                        element={element}
                        index={globalIndex >= 0 ? globalIndex : activeIndex}
                        value={mergedAnswers[element.id]}
                        onChange={(val) => handleAnswerChange(element.id, val)}
                        readOnly={isSubmitted || sessionClosed}
                        showResults={false}
                        focusMode
                        activityShowIndonesianSubtitle
                      />
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-ink-3)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2.5">
                      {t('liveClass.focus.materialOnlyNote')}
                    </p>
                  )}
                </section>
              );
            })}
          </ActivityBody>

          {/* Action row at end of card: ONE LINE on mobile 390px */}
          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={saveButtonDisabled}
                onClick={() => void handleManualSave()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{t('liveClass.focus.saveBtn')}</span>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                {activeIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveIndex((idx) => Math.max(0, idx - 1))}
                    aria-label={t('liveClass.focus.prevBtn')}
                    className="inline-flex items-center justify-center px-2.5 py-2 rounded-xl text-xs sm:text-sm font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={finishDisabled}
                  onClick={() => {
                    if (isLastActivity) {
                      if (!finishDisabled) setDrawerOpen(true);
                    } else {
                      setActiveIndex((idx) => Math.min(groups.length - 1, idx + 1));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <span>
                    {t(isLastActivity ? 'liveClass.focus.finishBtn' : 'liveClass.focus.nextBtn')}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {saveButtonDisabled && saveDisabledReason && (
              <p className="text-[11px] text-[var(--text-ink-3)]">{saveDisabledReason}</p>
            )}
            {finishDisabled &&
              finishDisabledReason &&
              finishDisabledReason !== saveDisabledReason && (
                <p className="text-[11px] text-[var(--semantic-warning)] font-medium">
                  {finishDisabledReason}
                </p>
              )}
          </div>
        </article>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-8 text-center text-sm text-[var(--text-ink-3)]">
          {t('liveClass.lecturer.activitiesEmpty')}
        </div>
      )}

      {/* Kegiatan Drawer (Right side, full width on phone) */}
      <StudentKegiatanDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        groups={groups}
        answers={mergedAnswers}
        viewedOptionalIds={viewedOptionalIds}
        activeIndex={activeIndex}
        onSelectActivity={(idx) => setActiveIndex(idx)}
        showPlannedTime={showPlannedTime}
        teacherNote={teacherNote}
        doneRequired={progress.doneRequired}
        totalRequired={progress.totalRequired}
        remainingRequired={progress.remainingRequired}
        isSubmitted={isSubmitted}
        isOffline={effectiveOffline}
        sessionClosed={sessionClosed}
        submitting={submitting}
        overLengthBlocked={overLengthBlocked}
        onSubmitAll={() => void handleSubmit()}
      />

      {/* Conflict Merge Dialog (opened from Conflict Banner "Bandingkan") */}
      <ConflictDialog
        open={Boolean(conflictDialogOpen && conflictDraft && !isSubmitted)}
        title={t('liveClass.conflict.title')}
        description={t('liveClass.conflict.description')}
        fields={
          conflictDraft
            ? session.elements.map(
                (el, idx): ConflictField => ({
                  id: el.id,
                  label: t('liveClass.conflict.questionLabel', {
                    index: idx + 1,
                    title: el.title || el.instruction,
                  }),
                  yours: String(conflictDraft.submitted[el.id] ?? ''),
                  theirs: String(conflictDraft.current[el.id] ?? ''),
                })
              )
            : []
        }
        onCancel={() => setConflictDialogOpen(false)}
        onMergeAndSave={(resolved) => {
          if (!conflictDraft) return;
          const mergedConflict: Record<string, unknown> = {
            ...conflictDraft.current,
            ...resolved,
          };
          autosaverRef.current?.restore(mergedConflict, conflictDraft.revision);
          autosaverRef.current?.edit(mergedConflict, conflictDraft.revision);
          setDraftAnswers(mergedConflict);
          const pending = autosaverRef.current?.getPending();
          if (pending && draftKey) {
            writeLiveDraft(localStorageOrNull(), draftKey, {
              answers: mergedConflict,
              baseRevision: conflictDraft.revision,
              pendingRequestId: pending.requestId,
              updatedAt: Date.now(),
            });
          }
          setConflictDraft(null);
          setConflictDialogOpen(false);
          setSaveState('unsaved');
          setSaveMessage(t('liveClass.save.unsaved'));
          void autosaverRef.current?.flush();
        }}
      />
    </div>
  );
};
