import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileText,
  GitBranch,
  History,
  LayoutGrid,
  Link2,
  Lock,
  MessageSquareText,
  Mic,
  Paperclip,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useFilePreview } from '../context/FilePreviewContext';
import { validateUploadFileSize } from '../shared/filePreview';
import {
  MAX_AUDIO_RECORDING_BYTES,
  validateAudioRecordingSubmit,
} from '../shared/audioRecording';
import { readBlobAsBase64, useAudioRecorder } from '../hooks/useAudioRecorder';
import { useI18n, type TKey } from '../i18n';
import {
  downloadTextFile,
  formatDueLabel,
  formatIsoTimestamp,
  getEffectiveScore,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import type { AnnotationSeverity } from '../types/lms';
import {
  buildInteractiveSubmissionPlainText,
  countInteractiveProgress,
  getRequiredInteractiveElements,
  isInteractiveAssignment,
} from '../shared/interactiveAssignment';
import {
  filterRedundantPromptElements,
  getVisibleBriefData,
} from '../shared/assignmentDetailPrompts';
import { isAiAnnotationAuthor } from '../shared/markedScript';
import { supportsBatchPreGrade } from '../shared/batchPreGrading';
import { isElementAnswered } from '../utils/answerCompleteness';
import { createAutosaver } from '../utils/autosave';
import {
  assignmentDraftKey,
  clearAssignmentDraft,
  readAssignmentDraft,
  writeAssignmentDraft,
} from '../utils/assignmentDraft';
import { groupIntoActivities } from '../shared/activities';
import {
  checkAssignmentPublishIssues,
  deriveAssignmentBriefFromElements,
} from '../shared/assignmentBuilder';
import { VisualBlocksRenderer, type QuestionBlockMeta } from './VisualBlocksRenderer';
import { AssignmentActionsMenu } from './assignments/AssignmentActionsMenu';
import {
  ConfirmDialog,
  ForbiddenState,
  LogoLoader,
  SaveStatus,
  type SaveStatusKind,
} from './states';
import { AnimatedAccordion, AnimatedProgressBar, MilestoneCheckBurst, SlidingTabIndicator } from './motion';
import { BackButton } from './ui/BackButton';
import { BatchPreGradeModal } from './grading/BatchPreGradeModal';
import { GradingContextMatrixEditor } from './grading/GradingContextMatrixEditor';
import { ConfettiCongratulation } from './notifications/ConfettiCongratulation';
import { isPerfectScoreAchievement } from '../shared/notifications';
import { RevisionRoundCard } from './revision/RevisionRoundCard';
import {
  effectiveAttemptLimit,
  getFinalGrade,
  getOpenRevisionRequest,
  listRevisionRounds,
  segmentTextWithAnnotations,
} from '../shared/submissionRevisions';

const SEVERITY_MARK_CLASS: Record<AnnotationSeverity | 'none', string> = {
  major: 'bg-[var(--semantic-danger-tint)] border-b-2 border-[var(--semantic-danger)]',
  minor: 'bg-[var(--semantic-warning-tint)] border-b-2 border-[var(--semantic-warning)]',
  positive: 'bg-[var(--semantic-success-tint)] border-b-2 border-[var(--semantic-success)]',
  none: '',
};

const SEVERITY_PILL_CLASS: Record<AnnotationSeverity, string> = {
  major: 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]',
  minor: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]',
  positive: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]',
};

/** Revision modes are stored enum values; the UI shows translated labels for them. */
const SUBMISSION_MODE_KEY: Record<string, TKey> = {
  typed: 'assignmentDetail.mode.typed',
  file: 'assignmentDetail.mode.file',
  audio: 'assignmentDetail.mode.audio',
  paper_scan: 'assignmentDetail.mode.paperScan',
};

const CATEGORY_KEY: Record<string, TKey> = {
  Assignments: 'courseAsg.category.assignments',
  Quizzes: 'courseAsg.category.quizzes',
  Labs: 'courseAsg.category.labs',
  Essays: 'courseAsg.category.essays',
  Midterm: 'courseAsg.category.midterm',
  Final: 'courseAsg.category.final',
};

interface AssignmentDetailViewProps {
  courseId: string;
  assignmentId: string;
  viaToken?: boolean;
  initialTab?: 'overview' | 'context_matrix';
}

export const AssignmentDetailView: React.FC<AssignmentDetailViewProps> = ({
  courseId,
  assignmentId,
  viaToken,
  initialTab,
}) => {
  const {
    role,
    authUser,
    isOffline,
    assignments,
    submissions,
    courseSectionsByCourse,
    getCourseById,
    getStudentSubmission,
    getNeedsGradingQueue,
    saveAssignmentDraft,
    submitAssignment,
    updateAssignmentElements,
    deleteAssignment,
    markFeedbackRead,
    openAssistantWithContext,
    unseenAssignmentNotificationIds,
    markNotificationTargetSeen,
    navigate,
    goBack,
    pushToast,
    workspaceLoading,
  } = useLMS();
  const { openPreview } = useFilePreview();
  const { locale, t } = useI18n();
  const isEn = locale === 'en';

  const course = getCourseById(courseId);
  const assignment = assignments.find((a) => a.id === assignmentId);
  // Students are never sent the course's classes, so this is only ever set for the lecturer.
  const taskClassName = (courseSectionsByCourse[courseId] ?? []).find((s) => s.id === assignment?.sectionId)?.name;
  const submission = assignment ? getStudentSubmission(assignment.id) : undefined;
  const isInteractive = isInteractiveAssignment(assignment);

  // Plain assignment + optional attachment state
  const [mode, setMode] = useState<'typed' | 'file' | 'audio'>('typed');
  const [extraTab, setExtraTab] = useState<'file' | 'audio'>('file');
  const [extrasOpen, setExtrasOpen] = useState<boolean>(
    Boolean(submission?.attachmentName || submission?.audioDurationSec)
  );
  const [rubricOpen, setRubricOpen] = useState<boolean>(false);
  const [confirmDeleteDraftOpen, setConfirmDeleteDraftOpen] = useState(false);
  const [publishingDraft, setPublishingDraft] = useState(false);
  const [textResponse, setTextResponse] = useState(submission?.textResponse ?? '');
  const [attachmentName, setAttachmentName] = useState(submission?.attachmentName ?? '');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentContentBase64, setAttachmentContentBase64] = useState<string | undefined>(undefined);
  const [attachmentMimeType, setAttachmentMimeType] = useState<string | undefined>(undefined);
  const audioRecorder = useAudioRecorder({
    filePrefix: 'oral_recording',
    maxBytes: MAX_AUDIO_RECORDING_BYTES,
  });
  const recording = audioRecorder.recording;
  const audioSec = audioRecorder.durationSec;
  const capturedAudio = audioRecorder.captured;

  const audioErrorText = useMemo(() => {
    if (!audioRecorder.errorKind) return null;
    if (audioRecorder.errorKind === 'unsupported') return t('assignmentDetail.error.micUnsupported');
    if (audioRecorder.errorKind === 'denied') return t('assignmentDetail.error.micDenied');
    if (audioRecorder.errorKind === 'tooLarge') return t('assignmentDetail.error.audioTooLarge');
    if (audioRecorder.errorKind === 'empty') return t('assignmentDetail.error.audioEmpty');
    return t('assignmentDetail.error.audioFailed');
  }, [audioRecorder.errorKind, t]);

  // Interactive assignment state
  const [elementAnswers, setElementAnswers] = useState<Record<string, unknown>>({});
  const [missingElementIds, setMissingElementIds] = useState<Record<string, number>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Lecturer local preview state (never persisted or submitted)
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({});
  const [previewPlainMode, setPreviewPlainMode] = useState<'typed' | 'file' | 'audio'>('typed');
  const [previewPlainText, setPreviewPlainText] = useState('');
  const [previewRubricOpen, setPreviewRubricOpen] = useState(false);

  const resetLecturerPreview = useCallback(() => {
    setPreviewAnswers({});
    setPreviewPlainMode('typed');
    setPreviewPlainText('');
  }, []);

  const handlePickAttachmentFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      const sizeCheck = validateUploadFileSize(file.size);
      if (!sizeCheck.ok) {
        setSubmitError(t('preview.error.fileTooLarge'));
        return;
      }
      setAttachmentName(file.name);
      setAttachmentFile(file);
      setAttachmentMimeType(file.type || 'application/octet-stream');
      setSubmitError(null);

      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        setAttachmentContentBase64(commaIdx >= 0 ? result.slice(commaIdx + 1) : result || undefined);
      };
      reader.onerror = () => {
        setAttachmentContentBase64(undefined);
      };
      reader.readAsDataURL(file);
    },
    [t]
  );

  const clearSelectedAttachment = useCallback(() => {
    setAttachmentName('');
    setAttachmentFile(null);
    setAttachmentContentBase64(undefined);
    setAttachmentMimeType(undefined);
  }, []);
  const [isEditingRevision, setIsEditingRevision] = useState(false);
  const [part1Unlocked, setPart1Unlocked] = useState(false);
  const [round1RefOpen, setRound1RefOpen] = useState(true);
  const [saveState, setSaveState] = useState<SaveStatusKind>('saved');
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(submission?.draftSavedAt ?? null);
  const [batchPreGradeOpen, setBatchPreGradeOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'student_preview' | 'context_matrix'>(
    initialTab === 'context_matrix' && role === 'dosen' ? 'context_matrix' : 'overview'
  );

  useEffect(() => {
    if (initialTab === 'context_matrix' && role === 'dosen') {
      setActiveTab('context_matrix');
    } else if (initialTab === 'overview') {
      setActiveTab('overview');
    } else {
      setActiveTab('overview');
    }
    resetLecturerPreview();
    setPreviewRubricOpen(false);
  }, [initialTab, role, assignmentId, resetLecturerPreview]);

  const storageRef = useRef<Storage | null>(
    typeof window !== 'undefined'
      ? (() => {
          try {
            return window.localStorage;
          } catch {
            return null;
          }
        })()
      : null
  );

  const draftKey = useMemo(
    () => (assignment && role === 'mahasiswa' ? assignmentDraftKey(authUser?.id, assignment.id) : null),
    [assignment, authUser?.id, role]
  );

  const saveAssignmentDraftRef = useRef(saveAssignmentDraft);
  saveAssignmentDraftRef.current = saveAssignmentDraft;

  const isOfflineRef = useRef(isOffline);
  isOfflineRef.current = isOffline;

  const draftKeyRef = useRef(draftKey);
  draftKeyRef.current = draftKey;

  const autosaverRef = useRef<ReturnType<typeof createAutosaver> | null>(null);

  // Track if this released grade was newly unseen when the student opened the detail page,
  // and immediately mark the assignment notification seen upon opening.
  const [openedUnseenGrade, setOpenedUnseenGrade] = useState(false);
  useEffect(() => {
    if (role !== 'mahasiswa' || !assignment || !submission?.released) return;
    if (unseenAssignmentNotificationIds.has(assignment.id)) {
      setOpenedUnseenGrade(true);
      void markNotificationTargetSeen('grade_released', assignment.id);
    }
  }, [
    role,
    assignment,
    submission?.released,
    unseenAssignmentNotificationIds,
    markNotificationTargetSeen,
  ]);

  // Opening the task answers the lecturer's reminder.
  const openedTaskId = assignment?.id;
  useEffect(() => {
    if (openedTaskId) void markNotificationTargetSeen('task_reminder', openedTaskId);
  }, [openedTaskId, markNotificationTargetSeen]);

  // Create and manage autosaver lifecycle for interactive student assignments
  useEffect(() => {
    if (!isInteractive || !assignment || !authUser || role !== 'mahasiswa') {
      autosaverRef.current?.dispose();
      autosaverRef.current = null;
      return;
    }

    const activeAssignmentId = assignment.id;
    const saver = createAutosaver({
      delayMs: 700,
      save: async (payload) => {
        setSaveState('saving');
        try {
          const result = await saveAssignmentDraftRef.current(
            activeAssignmentId,
            payload.answers,
            payload.requestId
          );
          const iso = result.draftSavedAt ?? new Date().toISOString();
          setDraftSavedAt(iso);
          setSaveState('saved');
          const key = draftKeyRef.current;
          if (key) {
            writeAssignmentDraft(storageRef.current, key, {
              answers: payload.answers,
              updatedAt: Date.now(),
            });
          }
          return {};
        } catch (error) {
          const status = (error as { status?: number })?.status;
          const offlineNow =
            isOfflineRef.current ||
            (typeof navigator !== 'undefined' && navigator.onLine === false) ||
            status === undefined ||
            status === 0;
          setSaveState(offlineNow ? 'offline' : 'error');
          throw error;
        }
      },
    });

    autosaverRef.current = saver;

    // Hydrate from newer of localStorage draft vs server draft vs latest submitted elementAnswers
    const key = draftKeyRef.current;
    const localDraft = key ? readAssignmentDraft(storageRef.current, key) : null;
    const serverDraft = submission?.draftAnswers;
    const serverDraftMs = submission?.draftSavedAt ? Date.parse(submission.draftSavedAt) : 0;
    const submittedAnswers = submission?.elementAnswers;

    if (localDraft && localDraft.updatedAt > (Number.isFinite(serverDraftMs) ? serverDraftMs : 0)) {
      setElementAnswers(localDraft.answers);
      setDraftSavedAt(new Date(localDraft.updatedAt).toISOString());
      saver.restore(localDraft.answers, 0, localDraft.pendingRequestId);
      if (localDraft.pendingRequestId) {
        setSaveState(isOfflineRef.current ? 'offline' : 'unsaved');
        if (!isOfflineRef.current) {
          saver.reconnect();
        }
      } else {
        setSaveState('saved');
      }
    } else if (serverDraft && Object.keys(serverDraft).length > 0) {
      setElementAnswers(serverDraft);
      setDraftSavedAt(submission?.draftSavedAt ?? null);
      saver.restore(serverDraft, 0);
      setSaveState('saved');
    } else if (submittedAnswers && Object.keys(submittedAnswers).length > 0) {
      setElementAnswers(submittedAnswers);
      setDraftSavedAt(submission?.submittedAt ?? null);
      saver.restore(submittedAnswers, 0);
      setSaveState('saved');
    } else {
      setElementAnswers({});
      setDraftSavedAt(null);
      saver.restore({}, 0);
      setSaveState('saved');
    }

    setMissingElementIds({});
    setSubmitError(null);
    setIsEditingRevision(false);
    setPart1Unlocked(false);

    const onOnline = () => {
      if (saver.getPending()) {
        setSaveState('saving');
        saver.reconnect();
      }
    };
    const onOffline = () => {
      if (saver.getPending()) {
        setSaveState('offline');
      }
    };
    const onBeforeUnload = () => {
      if (saver.getPending()) {
        void saver.flush();
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (saver.getPending()) {
        void saver.flush().finally(() => saver.dispose());
      } else {
        saver.dispose();
      }
      if (autosaverRef.current === saver) {
        autosaverRef.current = null;
      }
    };
    // Re-initialize only when assignment, user, or submission identity/draft timestamp changes externally
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignment?.id, authUser?.id, isInteractive, role]);

  const scrollToElement = useCallback((elementId: string) => {
    if (typeof document === 'undefined') return;
    const node = document.querySelector(`[data-element-id="${CSS.escape(elementId)}"]`);
    if (node instanceof HTMLElement) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = node.querySelector<HTMLElement>(
        'input, textarea, select, button:not([disabled])'
      );
      if (focusable) {
        window.setTimeout(() => focusable.focus({ preventScroll: true }), 260);
      }
    }
  }, []);

  if (authUser && role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => goBack({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && (!course || !assignment)) {
    return <LogoLoader skeleton="detail" label={t('states.loading.assignment')} />;
  }

  if (!course || !assignment || (role === 'mahasiswa' && !assignment.published)) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-12 text-center">
        <p className="text-sm text-[var(--text-ink-2)]">{t('assignmentDetail.notFound')}</p>
        <button
          type="button"
          onClick={() => goBack({ view: authUser ? 'home' : 'login' })}
          className="mt-4 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
        >
          {t('assignmentDetail.goBack')}
        </button>
      </div>
    );
  }

  const isLecturerView = role === 'dosen' && Boolean(authUser);
  const assignmentSubmissions = submissions.filter((s) => s.assignmentId === assignment.id);
  const submissionCount = assignmentSubmissions.length;
  const queueCount = isLecturerView ? getNeedsGradingQueue(course.id, assignment.id).length : 0;
  const categoryLabel = CATEGORY_KEY[assignment.category]
    ? t(CATEGORY_KEY[assignment.category])
    : assignment.category;
  const visibleInteractiveElements = filterRedundantPromptElements(assignment.elements, assignment);

  const status = getStudentAssignmentStatus(assignment, submission);
  const effScore = getEffectiveScore(submission);
  const isReleased = Boolean(
    submission?.status === 'graded' && submission.released && effScore !== undefined
  );
  const revisionsUsed = submission?.revisions.length ?? 0;
  const attemptsLeft = Math.max(
    0,
    effectiveAttemptLimit(assignment.allowedAttempts, submission?.extraAttempts) - revisionsUsed
  );

  const requiredEntries = getRequiredInteractiveElements(assignment.elements);
  const progress = countInteractiveProgress(assignment.elements, elementAnswers);
  const progressPct =
    progress.total > 0 ? Math.round((progress.answered / progress.total) * 100) : 100;

  const isInteractiveEditable = Boolean(
    isInteractive &&
      authUser &&
      role === 'mahasiswa' &&
      attemptsLeft > 0 &&
      (!isReleased || isEditingRevision)
  );

  const questionMetaById: Record<string, QuestionBlockMeta> = {};
  const previewQuestionMetaById: Record<string, QuestionBlockMeta> = {};
  for (const entry of requiredEntries) {
    const answered = isElementAnswered(entry.element, elementAnswers[entry.element.id]);
    const missingNumber = missingElementIds[entry.element.id];
    questionMetaById[entry.element.id] = {
      questionNumber: entry.questionNumber,
      required: true,
      answered,
      error:
        missingNumber !== undefined
          ? t('assignmentDetail.interactive.questionNotAnswered', { number: missingNumber })
          : undefined,
    };
    previewQuestionMetaById[entry.element.id] = {
      questionNumber: entry.questionNumber,
      required: true,
      answered: isElementAnswered(entry.element, previewAnswers[entry.element.id]),
    };
  }

  const hasPreviewInput =
    Object.keys(previewAnswers).length > 0 || Boolean(previewPlainText.trim());

  const handleInteractiveAnswerChange = (elementId: string, val: unknown) => {
    if (!isInteractiveEditable) return;
    const nextAnswers = { ...elementAnswers, [elementId]: val };
    setElementAnswers(nextAnswers);
    setSubmitError(null);

    const matchedEntry = requiredEntries.find((e) => e.element.id === elementId);
    if (matchedEntry && isElementAnswered(matchedEntry.element, val)) {
      setMissingElementIds((prev) => {
        if (prev[elementId] === undefined) return prev;
        const copy = { ...prev };
        delete copy[elementId];
        return copy;
      });
    }

    const saver = autosaverRef.current;
    if (saver) {
      saver.edit(nextAnswers);
      const pendingId = saver.getPending()?.requestId;
      if (draftKey) {
        writeAssignmentDraft(storageRef.current, draftKey, {
          answers: nextAnswers,
          updatedAt: Date.now(),
          pendingRequestId: pendingId,
        });
      }
      setSaveState(isOffline ? 'offline' : 'unsaved');
    }
  };

  const toggleRecording = () => {
    setSubmitError(null);
    if (audioRecorder.recording) {
      audioRecorder.stop();
    } else {
      void audioRecorder.start();
    }
  };

  const handlePlainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (attemptsLeft === 0) {
      setSubmitError(t('assignmentDetail.error.maxAttempts'));
      return;
    }
    if (mode === 'typed' && !textResponse.trim()) {
      setSubmitError(t('assignmentDetail.error.emptyTyped'));
      return;
    }
    if (mode === 'file' && !attachmentName) {
      setSubmitError(t('assignmentDetail.error.missingFile'));
      return;
    }
    if (mode === 'audio') {
      const check = validateAudioRecordingSubmit({
        recording: audioRecorder.recording,
        byteLength: capturedAudio?.sizeBytes ?? 0,
        maxBytes: MAX_AUDIO_RECORDING_BYTES,
      });
      if (!check.ok) {
        setSubmitError(
          check.reason === 'recording'
            ? t('assignmentDetail.error.audioRecording')
            : check.reason === 'tooLarge'
            ? t('assignmentDetail.error.audioTooLarge')
            : t('assignmentDetail.error.missingAudio')
        );
        return;
      }
    }

    setSubmitting(true);
    let audioPayload: {
      attachmentName: string;
      attachmentContentBase64: string;
      attachmentMimeType: string;
      audioDurationSec: number;
    } | null = null;
    if (mode === 'audio' && capturedAudio) {
      try {
        const contentBase64 = await readBlobAsBase64(capturedAudio.blob);
        audioPayload = {
          attachmentName: capturedAudio.fileName,
          attachmentContentBase64: contentBase64,
          attachmentMimeType: capturedAudio.mimeType,
          audioDurationSec: capturedAudio.durationSec,
        };
      } catch {
        setSubmitting(false);
        setSubmitError(t('assignmentDetail.error.audioFailed'));
        return;
      }
    }

    const result = await submitAssignment(
      assignment.id,
      {
        mode,
        textResponse:
          mode === 'typed'
            ? textResponse.trim()
            : mode === 'audio' && audioPayload
            ? `Audio oral response (${audioPayload.audioDurationSec}s recorded)`
            : textResponse.trim() || `Uploaded file: ${attachmentName}`,
        attachmentName:
          mode === 'file'
            ? attachmentName
            : mode === 'audio' && audioPayload
            ? audioPayload.attachmentName
            : undefined,
        attachmentContentBase64:
          mode === 'file'
            ? attachmentContentBase64
            : mode === 'audio' && audioPayload
            ? audioPayload.attachmentContentBase64
            : undefined,
        attachmentMimeType:
          mode === 'file'
            ? attachmentMimeType
            : mode === 'audio' && audioPayload
            ? audioPayload.attachmentMimeType
            : undefined,
        audioDurationSec:
          mode === 'audio' && audioPayload ? audioPayload.audioDurationSec : undefined,
      },
      {
        onError: (err) => setSubmitError(err.message),
      }
    );
    setSubmitting(false);
    if (result && mode === 'audio') {
      audioRecorder.clear();
    }
  };

  const handleInteractiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (attemptsLeft === 0) {
      setSubmitError(t('assignmentDetail.error.maxAttempts'));
      return;
    }

    if (audioRecorder.recording) {
      setSubmitError(t('assignmentDetail.error.audioRecording'));
      return;
    }

    const currentProgress = countInteractiveProgress(assignment.elements, elementAnswers);
    if (currentProgress.missing.length > 0) {
      const nextMissing: Record<string, number> = {};
      for (const item of currentProgress.missing) {
        nextMissing[item.elementId] = item.questionNumber;
      }
      setMissingElementIds(nextMissing);
      const first = currentProgress.missing[0];
      setSubmitError(
        t('assignmentDetail.interactive.questionNotAnswered', { number: first.questionNumber })
      );
      scrollToElement(first.elementId);
      return;
    }

    const hasNewFile = Boolean(attachmentFile || attachmentContentBase64);
    const hasFile = Boolean(attachmentName.trim());
    const hasAudio = Boolean(capturedAudio);
    const useAudio = hasAudio && (extraTab === 'audio' || !hasNewFile);

    if (useAudio && capturedAudio) {
      const check = validateAudioRecordingSubmit({
        recording: audioRecorder.recording,
        byteLength: capturedAudio.sizeBytes,
        maxBytes: MAX_AUDIO_RECORDING_BYTES,
      });
      if (!check.ok) {
        setSubmitError(
          check.reason === 'recording'
            ? t('assignmentDetail.error.audioRecording')
            : check.reason === 'tooLarge'
            ? t('assignmentDetail.error.audioTooLarge')
            : t('assignmentDetail.error.missingAudio')
        );
        return;
      }
    }

    setMissingElementIds({});
    setSubmitting(true);
    autosaverRef.current?.hold();

    let audioPayload: {
      attachmentName: string;
      attachmentContentBase64: string;
      attachmentMimeType: string;
      audioDurationSec: number;
    } | null = null;
    if (useAudio && capturedAudio) {
      try {
        const contentBase64 = await readBlobAsBase64(capturedAudio.blob);
        audioPayload = {
          attachmentName: capturedAudio.fileName,
          attachmentContentBase64: contentBase64,
          attachmentMimeType: capturedAudio.mimeType,
          audioDurationSec: capturedAudio.durationSec,
        };
      } catch {
        setSubmitting(false);
        setSubmitError(t('assignmentDetail.error.audioFailed'));
        return;
      }
    }

    const submitMode: 'typed' | 'file' | 'audio' = useAudio
      ? 'audio'
      : hasFile
      ? 'file'
      : 'typed';

    const result = await submitAssignment(
      assignment.id,
      {
        mode: submitMode,
        elementAnswers,
        attachmentName:
          useAudio && audioPayload
            ? audioPayload.attachmentName
            : hasFile
            ? attachmentName.trim()
            : undefined,
        attachmentContentBase64:
          useAudio && audioPayload
            ? audioPayload.attachmentContentBase64
            : hasFile
            ? attachmentContentBase64
            : undefined,
        attachmentMimeType:
          useAudio && audioPayload
            ? audioPayload.attachmentMimeType
            : hasFile
            ? attachmentMimeType
            : undefined,
        audioDurationSec: useAudio && audioPayload ? audioPayload.audioDurationSec : undefined,
      },
      {
        onError: (err) => {
          setSubmitError(err.message);
        },
      }
    );

    setSubmitting(false);

    if (result) {
      if (useAudio) {
        audioRecorder.clear();
      }
      if (draftKey) {
        clearAssignmentDraft(storageRef.current, draftKey);
      }
      setDraftSavedAt(result.submittedAt ?? null);
      setSaveState('saved');
      setIsEditingRevision(false);
      setPart1Unlocked(false);
      setSubmitError(null);
    }
  };

  const startInteractiveRevision = () => {
    setIsEditingRevision(true);
    setPart1Unlocked(false);
    setRound1RefOpen(true);
    const allElements = assignment.elements ?? [];
    const hasParts = Array.isArray(assignment.activities) && assignment.activities.length > 0;
    let targetElId: string | null = null;
    if (hasParts) {
      const grouped = groupIntoActivities(allElements, assignment.activities, {
        legacy: 'single',
      });
      const laterWriting = grouped
        .slice(1)
        .flatMap((sec) => sec.elements)
        .find((el) => el.type === 'writing' || el.type === 'short_answer' || el.type === 'reflection');
      if (laterWriting) targetElId = laterWriting.id;
    }
    if (!targetElId) {
      const anyWriting =
        allElements.find((el) => el.type === 'writing') ??
        allElements.find((el) => el.type === 'short_answer' || el.type === 'reflection');
      if (anyWriting) targetElId = anyWriting.id;
    }
    if (targetElId) {
      const id = targetElId;
      window.setTimeout(() => scrollToElement(id), 80);
    }
  };

  const resolveSubmissionMarkedText = () => {
    if (!submission) return '';
    if (submission.textResponse?.trim()) return submission.textResponse;
    if (submission.attachmentText?.trim()) return submission.attachmentText;
    if (isInteractive && submission.elementAnswers) {
      return buildInteractiveSubmissionPlainText(
        assignment.elements,
        submission.elementAnswers,
        assignment.activities
      );
    }
    return '';
  };

  const renderReleasedFeedbackCard = () => {
    if (!isReleased || !submission || effScore === undefined) return null;
    const isPerfect =
      role === 'mahasiswa' &&
      isPerfectScoreAchievement({
        released: isReleased,
        score: effScore,
        maxPoints: assignment.points,
      });
    return (
      <section className="bg-[var(--bg-surface)] border border-[var(--semantic-success)]/30 rounded-xl p-5 space-y-4">
        {isPerfect && (
          <ConfettiCongratulation
            studentId={authUser?.id ?? submission.studentId}
            studentName={authUser?.name ?? ''}
            targetKey={`assignment:${assignment.id}`}
            workTitle={assignment.title}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--semantic-success)]">
                {t('assignmentDetail.releasedGrade')}
              </p>
              {role === 'mahasiswa' && openedUnseenGrade && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-action)]" aria-hidden="true" />
                  {t('notifications.pill.newGrade')}
                </span>
              )}
            </div>
            <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-0.5">
              {effScore} / {assignment.points}{' '}
              <span className="text-sm text-[var(--semantic-success)]">
                ({Math.round((effScore / assignment.points) * 100)}%)
              </span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            {isInteractive && role === 'mahasiswa' && attemptsLeft > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (isEditingRevision) {
                    setIsEditingRevision(false);
                    setPart1Unlocked(false);
                  } else {
                    startInteractiveRevision();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                {isEditingRevision
                  ? t('assignmentDetail.interactive.viewReleasedResults')
                  : t('assignmentDetail.interactive.startNewRevision', {
                      number: revisionsUsed + 1,
                    })}
              </button>
            )}
            <MilestoneCheckBurst size={28} />
          </div>
        </div>

        {submission.feedback && (
          <div className="p-3.5 rounded-lg bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 space-y-1">
            <p className="text-xs font-semibold text-[var(--semantic-success)]">
              {t(submission.gradedByAi ? 'assignmentDetail.aiFeedback' : 'assignmentDetail.lecturerFeedback')}
            </p>
            <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">{submission.feedback}</p>
          </div>
        )}

        {/* Inline Text Annotations + Marked Script Preview */}
        {submission.annotations.length > 0 && (() => {
          const markedText = resolveSubmissionMarkedText();
          const segments = markedText
            ? segmentTextWithAnnotations(markedText, submission.annotations)
            : [];
          return (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-[var(--text-ink-2)] flex items-center gap-1.5">
                <MessageSquareText className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                {t('assignmentDetail.annotations', { count: submission.annotations.length })}
              </p>
              {markedText && (
                <div className="p-3.5 rounded-lg bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)]">
                  <p className="text-sm leading-6 text-[var(--text-ink)] whitespace-pre-wrap break-words">
                    {segments.map((seg, idx) =>
                      seg.annotation ? (
                        <mark
                          key={idx}
                          title={seg.annotation.comment}
                          className={`rounded-sm px-0.5 text-[var(--text-ink)] ${
                            SEVERITY_MARK_CLASS[seg.annotation.severity ?? 'minor']
                          }`}
                        >
                          {seg.text}
                        </mark>
                      ) : (
                        <React.Fragment key={idx}>{seg.text}</React.Fragment>
                      )
                    )}
                  </p>
                </div>
              )}
              {submission.annotations.map((ann) => (
                <div
                  key={ann.id}
                  className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs space-y-1"
                >
                  <p
                    className={`font-mono text-[11px] px-2 py-0.5 rounded inline-block ${
                      SEVERITY_PILL_CLASS[ann.severity ?? 'minor']
                    }`}
                  >
                    &ldquo;{ann.quote}&rdquo;
                  </p>
                  <p className="text-[var(--text-ink-2)]">{ann.comment}</p>
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    {ann.author && isAiAnnotationAuthor(ann.author)
                      ? t('markedScript.source.ai')
                      : ann.author}{' '}
                    · {ann.createdAt}
                  </p>
                </div>
              ))}
            </div>
          );
        })()}

        {/* Feedback Uptake Tracking */}
        {role === 'mahasiswa' && (submission.feedback || submission.annotations.length > 0) && (
          <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-ink-3)]">
              {submission.feedbackActedOn
                ? t('assignmentDetail.markedRead')
                : submission.feedbackReadAt
                ? t('assignmentDetail.readAt', { at: submission.feedbackReadAt })
                : t('assignmentDetail.confirmReviewed')}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {course?.studentAILimits?.enabled &&
                (course.studentAILimits.allowedFeatures ?? ['assistant', 'practice']).includes('assistant') && (
                  <button
                    type="button"
                    onClick={() =>
                      openAssistantWithContext({
                        courseId: course.id,
                        mode: 'assistant',
                        prompt: isEn
                          ? `Help me understand my released feedback on "${assignment.title}" and give me 2 concrete ways to improve next time: `
                          : `Bantu saya memahami umpan balik yang sudah dirilis untuk tugas "${assignment.title}" dan berikan 2 langkah konkret agar lebih baik ke depannya: `,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:opacity-90 transition-opacity"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Ask AI about feedback' : 'Tanya AI soal umpan balik'}</span>
                  </button>
                )}
              {!submission.feedbackReadAt && (
                <button
                  type="button"
                  onClick={() => markFeedbackRead(submission.id, false)}
                  className="px-2.5 py-1 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  {t('assignmentDetail.markRead')}
                </button>
              )}
              {!submission.feedbackActedOn && (
                <button
                  type="button"
                  onClick={() => markFeedbackRead(submission.id, true)}
                  className="px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]"
                >
                  {t('assignmentDetail.applyAct')}
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    );
  };

  const renderUnreleasedNotice = () => {
    if (!(role === 'mahasiswa' && submission?.status === 'graded' && !submission.released)) {
      return null;
    }
    return (
      <div
        role="status"
        className="p-4 rounded-xl bg-[var(--semantic-info-tint)] border border-[var(--semantic-info)]/30 text-xs text-[var(--text-ink)] flex items-start gap-2.5"
      >
        <Clock className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-semibold text-[var(--text-ink)]">{t('assignmentDetail.hiddenTitle')}</p>
          <p className="text-[var(--text-ink-2)] mt-0.5">{t('assignmentDetail.hiddenBody')}</p>
        </div>
      </div>
    );
  };

  const renderBriefSection = (options?: {
    allowElementFallback?: boolean;
    showEmptyPlaceholder?: boolean;
  }) => {
    const { briefText, instructions } = getVisibleBriefData(assignment, {
      allowElementFallback: options?.allowElementFallback,
    });
    const hasContent =
      Boolean(briefText) || instructions.length > 0 || assignment.attachments.length > 0;
    if (!hasContent && !options?.showEmptyPlaceholder) {
      return null;
    }

    return (
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">
          {t('assignmentDetail.briefTitle')}
        </h2>
        {!hasContent ? (
          <p className="text-sm text-[var(--text-ink-3)]">{t('assignmentDetail.lecturer.noBrief')}</p>
        ) : (
          <>
            {briefText && (
              <p className="text-sm text-[var(--text-ink-2)] leading-relaxed whitespace-pre-line break-words">
                {briefText}
              </p>
            )}
            {instructions.length > 0 && (
              <ol className="list-decimal list-inside space-y-1.5 text-sm text-[var(--text-ink-2)] break-words">
                {instructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            )}
          </>
        )}

        {assignment.attachments.length > 0 && (
          <div className="pt-2 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('assignmentDetail.referenceFiles')}
            </p>
            {assignment.attachments.map((att) => (
              <div
                key={att.id}
                className="w-full px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-between gap-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() =>
                    openPreview({
                      kind: 'inlineText',
                      fileName: att.name,
                      content: att.content,
                      subtitle: att.size,
                      onDownload: () => downloadTextFile(att.name, att.content),
                    })
                  }
                  className="inline-flex items-center gap-2 font-medium text-[var(--text-ink)] hover:text-[var(--brand-text)] min-w-0 truncate text-left flex-1"
                >
                  <FileText className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
                  <span className="truncate">{att.name}</span>
                </button>
                <div className="inline-flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono text-[var(--text-ink-3)]">{att.size}</span>
                  <button
                    type="button"
                    onClick={() =>
                      openPreview({
                        kind: 'inlineText',
                        fileName: att.name,
                        content: att.content,
                        subtitle: att.size,
                        onDownload: () => downloadTextFile(att.name, att.content),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold"
                  >
                    <Eye className="w-3 h-3" aria-hidden="true" />
                    {t('preview.action.preview')}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(att.name, att.content)}
                    aria-label={t('preview.action.download')}
                    title={t('preview.action.download')}
                    className="p-1 rounded-md text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };

  const renderRubricBody = () => (
    <div className="space-y-3">
      {assignment.rubric.map((crit) => {
        const earned = isReleased ? submission?.rubricScores?.[crit.id] : undefined;
        const judgedAgainst =
          isReleased && submission?.studentJudgedAgainst?.[crit.id]?.length
            ? submission.studentJudgedAgainst[crit.id]
            : null;
        return (
          <div
            key={crit.id}
            className="p-3.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--text-ink)]">{crit.title}</p>
              <span className="text-xs font-mono font-medium text-[var(--text-ink-2)] tabular-nums">
                {earned !== undefined
                  ? t('assignmentDetail.criterionEarned', { earned, max: crit.maxPoints })
                  : t('assignmentDetail.criterionMax', { max: crit.maxPoints })}
              </span>
            </div>
            {judgedAgainst && (
              <p className="text-[11px] text-[var(--text-ink-2)]">
                <span className="font-semibold text-[var(--text-ink)]">
                  {t('contextMatrix.student.judgedAgainst')}:
                </span>{' '}
                {judgedAgainst.join(', ')}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {crit.levels.map((lvl) => (
                <div
                  key={lvl.label}
                  className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px]"
                >
                  <p className="font-semibold text-[var(--text-ink-2)]">
                    {lvl.label} ({lvl.points})
                  </p>
                  <p className="text-[var(--text-ink-3)] mt-0.5">{lvl.description}</p>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );

  const openRevisionRequest = submission ? getOpenRevisionRequest(submission) : undefined;

  const renderRevisionBanner = () => {
    if (role !== 'mahasiswa' || !submission) return null;
    if (openRevisionRequest) {
      return (
        <section
          role="status"
          className="mb-6 rounded-xl border border-[var(--semantic-warning)] bg-[var(--semantic-warning-tint)] p-4 flex flex-wrap items-start justify-between gap-3"
        >
          <div className="space-y-1.5 min-w-0 flex-1">
            <p className="text-sm font-semibold text-[var(--text-ink)]">{t('revision.student.banner.title')}</p>
            <p className="text-sm text-[var(--text-ink-2)] whitespace-pre-wrap">{openRevisionRequest.note}</p>
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('revision.student.banner.attempt')}
              {openRevisionRequest.dueAt
                ? ` · ${t('revision.open.due', { date: new Date(openRevisionRequest.dueAt).toLocaleDateString() })}`
                : ''}
            </p>
          </div>
          {isInteractive && attemptsLeft > 0 && !isEditingRevision && (
            <button
              type="button"
              onClick={startInteractiveRevision}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {t('revision.student.banner.startBtn')}
            </button>
          )}
        </section>
      );
    }
    const rounds = listRevisionRounds(submission, assignment);
    const latest = rounds[rounds.length - 1];
    if (rounds.length > 1 && latest && !latest.graded) {
      return (
        <section role="status" className="mb-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4">
          <p className="text-sm text-[var(--text-ink-2)]">{t('revision.student.sent')}</p>
        </section>
      );
    }
    return null;
  };

  const renderEarlierRounds = () => {
    if (!submission || submission.revisions.length < 2) return null;
    const rounds = listRevisionRounds(submission, assignment).filter((r) => !r.isLatest && r.released);
    if (rounds.length === 0) return null;
    const final = getFinalGrade(submission);
    return (
      <div className="pt-3 space-y-2">
        {rounds
          .slice()
          .reverse()
          .map((round) => (
            <RevisionRoundCard
              key={round.version}
              round={round}
              submissionId={submission.id}
              isFinal={Boolean(final) && final!.revision === round.version}
              provisional={Boolean(final?.provisional)}
              defaultOpen={Boolean(final?.provisional)}
            />
          ))}
      </div>
    );
  };

  const renderRevisionHistory = () => {
    if (!submission || submission.revisions.length === 0) return null;
    return (
      <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
        <p className="text-xs font-semibold text-[var(--text-ink-2)] flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
          {t('assignmentDetail.revisionHistory', { count: submission.revisions.length })}
        </p>
        <div className="space-y-1.5">
          {submission.revisions.map((rev) => {
            const answerCount = rev.elementAnswers
              ? Object.keys(rev.elementAnswers).length
              : 0;
            const isLatestRev = rev.version === submission.revisions[submission.revisions.length - 1]?.version;
            return (
              <div
                key={rev.version}
                className="p-2.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text-ink)]">
                    {t('assignmentDetail.revisionLabel', {
                      version: rev.version,
                      mode: SUBMISSION_MODE_KEY[rev.mode]
                        ? t(SUBMISSION_MODE_KEY[rev.mode])
                        : rev.mode.replace('_', ' '),
                    })}
                    {answerCount > 0 && (
                      <span className="ml-2 text-[11px] font-normal text-[var(--text-ink-3)]">
                        · {t('assignmentDetail.interactive.revisionAnswersCount', { count: answerCount })}
                      </span>
                    )}
                  </p>
                  {rev.attachmentName && (
                    <button
                      type="button"
                      onClick={() =>
                        openPreview({
                          kind: 'submission',
                          submissionId: submission.id,
                          version: isLatestRev ? undefined : rev.version,
                          fileName: rev.attachmentName!,
                          subtitle: `Rev #${rev.version} · ${formatIsoTimestamp(rev.submittedAt)}`,
                          fallbackText: rev.attachmentText || rev.textResponse,
                        })
                      }
                      className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand-text)] hover:underline max-w-full"
                    >
                      <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{rev.attachmentName}</span>
                    </button>
                  )}
                </div>
                <span className="text-[11px] text-[var(--text-ink-3)] shrink-0">
                  {formatIsoTimestamp(rev.submittedAt)}
                </span>
              </div>
            );
          })}
        </div>
        {renderEarlierRounds()}
      </div>
    );
  };

  return (
    <div
      className={`${
        isLecturerView || !isInteractive ? 'max-w-6xl' : 'max-w-4xl'
      } mx-auto px-4 sm:px-8 py-6 space-y-6`}
    >
      {/* Top Bar (shown for students and unauthenticated token guests; lecturers use BreadcrumbBar above) */}
      {!isLecturerView && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <BackButton
            fallback={
              authUser
                ? { view: 'course', courseId: course.id, tab: 'tugas' }
                : { view: 'login' }
            }
            variant="link"
            label={authUser ? undefined : t('assignmentDetail.signInLaras')}
          />

          {viaToken && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25">
              <Link2 className="w-3.5 h-3.5" />
              {t('assignmentDetail.viaToken')}
            </span>
          )}
        </div>
      )}

      {/* Lecturer Draft Banner */}
      {isLecturerView && !assignment.published && (
        <section
          role="status"
          className="bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--bg-surface)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/35 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]" aria-hidden="true" />
              {t('courseAsg.draftBadge')}
            </span>
            <p className="text-xs font-medium text-[var(--text-ink)]">
              {t('assignmentDetail.draftBannerText')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={publishingDraft}
              onClick={async () => {
                const report = checkAssignmentPublishIssues({
                  title: assignment.title,
                  points: assignment.points,
                  elements: assignment.elements ?? [],
                  activities: assignment.activities ?? null,
                  rubric: assignment.rubric,
                });
                if (report.mustFix.length > 0) {
                  pushToast(t('builder.toast.mustFixBeforePublish'), 'error');
                  navigate({
                    view: 'builder',
                    courseId: course.id,
                    targetType: 'assignment',
                    targetId: assignment.id,
                  });
                  return;
                }
                setPublishingDraft(true);
                try {
                  const res = await updateAssignmentElements(
                    assignment.id,
                    assignment.elements ?? [],
                    {
                      brief: deriveAssignmentBriefFromElements(
                        assignment.brief,
                        assignment.elements ?? []
                      ),
                      activities: assignment.activities ?? null,
                      published: true,
                      saveVersionLabel: 'Published',
                    }
                  );
                  if (res.ok) {
                    pushToast(t('builder.assignment.toastPublished'), 'success');
                  } else {
                    pushToast(res.error.message || t('common.error'), 'error');
                  }
                } finally {
                  setPublishingDraft(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 transition-colors"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {t('builder.assignment.publishBtn')}
            </button>
            {submissionCount === 0 && (
              <button
                type="button"
                onClick={() => setConfirmDeleteDraftOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--semantic-danger)]/35 bg-[var(--bg-surface)] text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                {t('courseAsg.deleteDraft')}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Header Card */}
      {isLecturerView ? (
        <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono text-[var(--text-ink-3)] uppercase">
                {course.code} · {categoryLabel}
              </span>
              {assignment.published ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]"
                    aria-hidden="true"
                  />
                  {t('assignmentDetail.lecturer.publishedBadge')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]"
                    aria-hidden="true"
                  />
                  {t('courseAsg.draftBadge')}
                </span>
              )}
              {viaToken && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25">
                  <Link2 className="w-3 h-3" aria-hidden="true" />
                  {t('assignmentDetail.viaToken')}
                </span>
              )}
            </div>

            <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-ink)] tracking-tight break-words">
              {assignment.title}
            </h1>

            <div className="text-xs text-[var(--text-ink-3)] tabular-nums flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {t('assignmentDetail.due', {
                  date: formatDueLabel(assignment.dueDate, assignment.dueTime),
                })}
              </span>
              <span>{t('assignmentDetail.points', { points: assignment.points })}</span>
              <span>
                {t(
                  assignment.allowedAttempts === 1
                    ? 'courseAsg.attemptsAllowed_one'
                    : 'courseAsg.attemptsAllowed_other',
                  { count: assignment.allowedAttempts }
                )}
              </span>
              {taskClassName && <span>{t('sections.label', { name: taskClassName })}</span>}
              <span>
                {t('assignmentDetail.lecturer.submittedCount', { count: submissionCount })}
              </span>
              {queueCount > 0 && (
                <span className="font-medium text-[var(--brand-text)]">
                  {t('assignmentDetail.lecturer.toGradeCount', { count: queueCount })}
                </span>
              )}
            </div>
          </div>

          <div className="pt-3.5 border-t border-[var(--border-subtle)] flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                navigate({
                  view: 'tugas',
                  tab: 'perlu_dinilai',
                  courseId: course.id,
                  assignmentId: assignment.id,
                })
              }
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap transition-colors"
            >
              <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('assignmentDetail.openGradingQueue')}</span>
              {queueCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] leading-none font-mono-tabular bg-white/20 text-white">
                  {queueCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                navigate({
                  view: 'builder',
                  courseId: course.id,
                  targetType: 'assignment',
                  targetId: assignment.id,
                })
              }
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap transition-colors"
            >
              <LayoutGrid className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
              <span>{t('assignmentDetail.visualBuilder')}</span>
            </button>

            <div className="sm:ml-auto shrink-0">
              <AssignmentActionsMenu
                assignment={assignment}
                submissionCount={submissionCount}
                variant="header"
                onDeleted={() => navigate({ view: 'course', courseId: course.id, tab: 'tugas' })}
                onOpenBuilder={() =>
                  navigate({
                    view: 'builder',
                    courseId: course.id,
                    targetType: 'assignment',
                    targetId: assignment.id,
                  })
                }
                onPreGradeWithAi={
                  supportsBatchPreGrade(assignment)
                    ? () => setBatchPreGradeOpen(true)
                    : undefined
                }
              />
            </div>
          </div>
        </header>
      ) : (
        <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono text-[var(--text-ink-3)] uppercase">
                {course.code} · {categoryLabel}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusPillClasses(
                  status.tone
                )}`}
              >
                {status.label}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-ink)] tracking-tight break-words">
              {assignment.title}
            </h1>
            <p className="text-xs text-[var(--text-ink-3)] tabular-nums flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {t('assignmentDetail.due', {
                  date: formatDueLabel(assignment.dueDate, assignment.dueTime),
                })}
              </span>
              <span>{t('assignmentDetail.points', { points: assignment.points })}</span>
              <span>
                {t('assignmentDetail.revisions', {
                  used: revisionsUsed,
                  max: assignment.allowedAttempts,
                })}
              </span>
            </p>
          </div>
        </header>
      )}

      {/* Lecturer Tabs: Overview | Student preview | Grading Context Matrix */}
      {isLecturerView && (
        <div
          role="tablist"
          className="flex items-center gap-1 border-b border-[var(--border-subtle)] overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'overview'
                ? 'border-[var(--brand-action)] text-[var(--text-ink)]'
                : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            {t('contextMatrix.overviewTabLabel')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'student_preview'}
            onClick={() => setActiveTab('student_preview')}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'student_preview'
                ? 'border-[var(--brand-action)] text-[var(--text-ink)]'
                : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('assignmentDetail.lecturer.studentPreviewTab')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'context_matrix'}
            onClick={() => setActiveTab('context_matrix')}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'context_matrix'
                ? 'border-[var(--brand-action)] text-[var(--text-ink)]'
                : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('contextMatrix.tabLabel')}</span>
          </button>
        </div>
      )}

      {/* LECTURER TAB PANELS vs STUDENT / GUEST VIEW */}
      {isLecturerView && activeTab === 'context_matrix' ? (
        <GradingContextMatrixEditor course={course} assignment={assignment} />
      ) : isLecturerView && activeTab === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Brief (shown once) + compact link to interactive blocks preview */}
          <div className="lg:col-span-7 space-y-5">
            {renderBriefSection({ allowElementFallback: true, showEmptyPlaceholder: true })}

            {isInteractive && (
              <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-[var(--text-ink)]">
                    {t('assignmentDetail.blocksTitle')}
                  </p>
                  <p className="text-xs text-[var(--text-ink-3)] tabular-nums">
                    {requiredEntries.length > 0
                      ? t(
                          requiredEntries.length === 1
                            ? 'assignmentDetail.lecturer.questionsCount_one'
                            : 'assignmentDetail.lecturer.questionsCount_other',
                          { count: requiredEntries.length }
                        )
                      : t('assignmentDetail.blocks', {
                          count: visibleInteractiveElements.length,
                        })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('student_preview')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] hover:opacity-90 whitespace-nowrap transition-opacity"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('assignmentDetail.lecturer.openStudentPreview')}</span>
                </button>
              </section>
            )}
          </div>

          {/* Right: Visible Grading Rubric alongside on desktop, stacked on mobile */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('assignmentDetail.rubricTitle')}
                </h2>
                <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums shrink-0">
                  {t('assignmentDetail.ptsTotal', { points: assignment.points })}
                </span>
              </div>
              {assignment.rubric.length > 0 ? (
                renderRubricBody()
              ) : (
                <p className="text-sm text-[var(--text-ink-3)]">
                  {t('assignmentDetail.lecturer.noRubric')}
                </p>
              )}
            </section>
          </div>
        </div>
      ) : isLecturerView && activeTab === 'student_preview' ? (
        <div className="space-y-6">
          <section
            role="status"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Eye className="w-4 h-4 text-[var(--brand-text)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--text-ink)]">
                  {t('assignmentDetail.lecturer.previewBannerTitle')}
                </p>
                <p className="text-xs text-[var(--text-ink-2)]">
                  {t('assignmentDetail.lecturer.previewBannerDesc')}
                </p>
              </div>
            </div>
            {hasPreviewInput && (
              <button
                type="button"
                onClick={resetLecturerPreview}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] shrink-0 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                {t('assignmentDetail.lecturer.resetPreview')}
              </button>
            )}
          </section>

          {isInteractive ? (
            <div className="max-w-4xl space-y-6">
              {renderBriefSection()}

              {(() => {
                const hasMultiPart =
                  Array.isArray(assignment.activities) && assignment.activities.length > 0;
                const sections = hasMultiPart
                  ? groupIntoActivities(visibleInteractiveElements, assignment.activities, {
                      legacy: 'single',
                    }).filter((sec) => sec.elements.length > 0)
                  : [];

                if (hasMultiPart && sections.length > 0) {
                  return (
                    <section className="space-y-5">
                      {sections.map((section, secIdx) => (
                        <div key={section.id} className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="w-6 h-6 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-bold font-mono-tabular flex items-center justify-center shrink-0">
                                {secIdx + 1}
                              </span>
                              <h2 className="text-sm font-semibold text-[var(--text-ink)] truncate">
                                {section.title || t('builder.activity.label', { n: secIdx + 1 })}
                              </h2>
                            </div>
                            <div className="flex items-center gap-2 text-xs font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                              <span>
                                {t('assignmentDetail.blocks', { count: section.elements.length })}
                              </span>
                              {section.points > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[var(--brand-text)] font-semibold">
                                    {t('activity.pointsShort', { count: section.points })}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          <VisualBlocksRenderer
                            elements={section.elements}
                            answers={previewAnswers}
                            onAnswerChange={(elId, val) =>
                              setPreviewAnswers((prev) => ({ ...prev, [elId]: val }))
                            }
                            readOnly={false}
                            showResults={false}
                            previewMode
                            questionMetaById={previewQuestionMetaById}
                          />
                        </div>
                      ))}
                    </section>
                  );
                }

                return (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                        {t('assignmentDetail.blocksTitle')}
                      </h2>
                      <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                        {t('assignmentDetail.blocks', {
                          count: visibleInteractiveElements.length,
                        })}
                      </span>
                    </div>
                    <VisualBlocksRenderer
                      elements={visibleInteractiveElements}
                      answers={previewAnswers}
                      onAnswerChange={(elId, val) =>
                        setPreviewAnswers((prev) => ({ ...prev, [elId]: val }))
                      }
                      readOnly={false}
                      showResults={false}
                      previewMode
                      questionMetaById={previewQuestionMetaById}
                    />
                  </section>
                );
              })()}

              {assignment.rubric.length > 0 && (
                <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={previewRubricOpen}
                    onClick={() => setPreviewRubricOpen((prev) => !prev)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)]/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                        {t('assignmentDetail.rubricTitle')}
                      </h2>
                      <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                        {t('assignmentDetail.ptsTotal', { points: assignment.points })}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-ink-3)] shrink-0">
                      {t('assignmentDetail.interactive.rubricToggle')}
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${previewRubricOpen ? 'rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                  <AnimatedAccordion open={previewRubricOpen}>
                    <div className="px-5 pb-5 pt-1 border-t border-[var(--border-subtle)]/70">
                      {renderRubricBody()}
                    </div>
                  </AnimatedAccordion>
                </section>
              )}

              <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                    {t('assignmentDetail.interactive.submitCardTitle')}
                  </h2>
                  <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                    {t(
                      assignment.allowedAttempts === 1
                        ? 'courseAsg.attemptsAllowed_one'
                        : 'courseAsg.attemptsAllowed_other',
                      { count: assignment.allowedAttempts }
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  disabled
                  className="w-full py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white opacity-45 cursor-not-allowed"
                >
                  {t('assignmentDetail.lecturer.previewSubmitDisabled')}
                </button>
              </section>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-5">
                {renderBriefSection({ showEmptyPlaceholder: true })}

                <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                      {t('assignmentDetail.rubricTitle')}
                    </h2>
                    <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                      {t('assignmentDetail.ptsTotal', { points: assignment.points })}
                    </span>
                  </div>
                  {assignment.rubric.length > 0 ? (
                    renderRubricBody()
                  ) : (
                    <p className="text-sm text-[var(--text-ink-3)]">
                      {t('assignmentDetail.lecturer.noRubric')}
                    </p>
                  )}
                </section>
              </div>

              <div className="lg:col-span-5">
                <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                      {t('assignmentDetail.lecturer.responsePreviewTitle')}
                    </h2>
                    <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                      {t(
                        assignment.allowedAttempts === 1
                          ? 'courseAsg.attemptsAllowed_one'
                          : 'courseAsg.attemptsAllowed_other',
                        { count: assignment.allowedAttempts }
                      )}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[var(--bg-surface-3)]">
                    {(
                      [
                        { id: 'typed', labelKey: 'assignmentDetail.tab.typed' },
                        { id: 'file', labelKey: 'assignmentDetail.tab.file' },
                        { id: 'audio', labelKey: 'assignmentDetail.tab.audio' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPreviewPlainMode(m.id)}
                        className={`relative py-1.5 rounded-md text-xs font-medium transition-colors ${
                          previewPlainMode === m.id
                            ? 'text-[var(--text-ink)]'
                            : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        {previewPlainMode === m.id && (
                          <SlidingTabIndicator
                            layoutId="lecturer-preview-submit-mode"
                            className="rounded-md bg-[var(--bg-surface)] shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{t(m.labelKey)}</span>
                      </button>
                    ))}
                  </div>

                  {previewPlainMode === 'typed' && (
                    <textarea
                      rows={6}
                      value={previewPlainText}
                      onChange={(e) => setPreviewPlainText(e.target.value)}
                      placeholder={t('assignmentDetail.responsePlaceholder')}
                      className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                    />
                  )}

                  {previewPlainMode === 'file' && (
                    <div className="space-y-2.5">
                      <div className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink-2)]">
                        <Upload className="w-5 h-5 text-[var(--brand-text)]" aria-hidden="true" />
                        <span className="text-center break-all">
                          {t('assignmentDetail.choosePlaceholder')}
                        </span>
                      </div>
                      <textarea
                        rows={2}
                        value={previewPlainText}
                        onChange={(e) => setPreviewPlainText(e.target.value)}
                        placeholder={t('assignmentDetail.notePlaceholder')}
                        className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                      />
                    </div>
                  )}

                  {previewPlainMode === 'audio' && (
                    <div className="p-5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-center space-y-3">
                      <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                        00:00
                      </p>
                      <span className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)]/60 text-white cursor-not-allowed">
                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('assignmentDetail.startRecording')}
                      </span>
                      <p className="text-[11px] text-[var(--text-ink-3)]">
                        {t('assignmentDetail.recordHint')}
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white opacity-45 cursor-not-allowed"
                  >
                    {t('assignmentDetail.lecturer.previewSubmitDisabled')}
                  </button>
                </section>
              </div>
            </div>
          )}
        </div>
      ) : isInteractive ? (
        <div className="space-y-6">
          {renderRevisionBanner()}

          {/* Top Progress & Draft Save-Status Strip */}
          {authUser && role === 'mahasiswa' && progress.total > 0 && (
            <section
              aria-label={t('assignmentDetail.interactive.progressCount', {
                answered: progress.answered,
                total: progress.total,
              })}
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <span className="text-xs font-semibold text-[var(--text-ink)] tabular-nums">
                    {t('assignmentDetail.interactive.progressCount', {
                      answered: progress.answered,
                      total: progress.total,
                    })}
                  </span>
                  {progress.missing.length === 0 ? (
                    <span className="text-xs font-medium text-[var(--semantic-success)]">
                      {t('assignmentDetail.interactive.allAnswered')}
                    </span>
                  ) : (
                    isInteractiveEditable && (
                      <button
                        type="button"
                        onClick={() => scrollToElement(progress.missing[0].elementId)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline underline-offset-2"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('assignmentDetail.interactive.jumpNextUnanswered', {
                          number: progress.missing[0].questionNumber,
                        })}
                      </button>
                    )
                  )}
                </div>

                {isInteractiveEditable && (
                  <SaveStatus
                    status={saveState}
                    lastSavedAt={draftSavedAt ? formatIsoTimestamp(draftSavedAt) : null}
                    onRetry={() => {
                      if (autosaverRef.current) {
                        setSaveState('saving');
                        void autosaverRef.current.flush();
                      }
                    }}
                  />
                )}
              </div>

              <AnimatedProgressBar
                percent={progressPct}
                className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                barClassName={
                  progress.missing.length === 0
                    ? 'bg-[var(--semantic-success)]'
                    : 'bg-[var(--brand-action)]'
                }
              />
            </section>
          )}

          {renderReleasedFeedbackCard()}
          {renderUnreleasedNotice()}

          {/* Brief, instructions, reference attachments */}
          {renderBriefSection()}

          {/* Collapsible Round 1 Marked Text Reference while Revising */}
          {role === 'mahasiswa' && isEditingRevision && submission && (() => {
            const markedText = resolveSubmissionMarkedText();
            const refAnnotations = submission.annotations ?? [];
            const hasMarkedContent =
              Boolean(markedText) && (refAnnotations.length > 0 || Boolean(submission.feedback?.trim()));
            if (!hasMarkedContent) return null;
            const roundNumber = Math.max(1, revisionsUsed);
            const segments = segmentTextWithAnnotations(markedText, refAnnotations);
            return (
              <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
                <button
                  type="button"
                  aria-expanded={round1RefOpen}
                  onClick={() => setRound1RefOpen((prev) => !prev)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)]/60 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <MessageSquareText
                      className="w-4 h-4 text-[var(--brand-text)] shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="text-sm font-semibold text-[var(--text-ink)] truncate">
                      {t('revision.student.markedText.title', { n: roundNumber })}
                    </h2>
                    {refAnnotations.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--brand-tint)] text-[var(--brand-text)] tabular-nums shrink-0">
                        {t('revision.student.markedText.inlineCount', {
                          count: refAnnotations.length,
                        })}
                      </span>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-[var(--text-ink-3)] shrink-0 transition-transform ${
                      round1RefOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                <AnimatedAccordion open={round1RefOpen}>
                  <div className="px-5 pb-4 pt-3 border-t border-[var(--border-subtle)]/70 space-y-3">
                    <div className="p-3.5 rounded-lg bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)]">
                      <p className="text-sm leading-6 text-[var(--text-ink)] whitespace-pre-wrap break-words">
                        {segments.map((seg, idx) =>
                          seg.annotation ? (
                            <mark
                              key={idx}
                              title={seg.annotation.comment}
                              className={`rounded-sm px-0.5 text-[var(--text-ink)] ${
                                SEVERITY_MARK_CLASS[seg.annotation.severity ?? 'minor']
                              }`}
                            >
                              {seg.text}
                            </mark>
                          ) : (
                            <React.Fragment key={idx}>{seg.text}</React.Fragment>
                          )
                        )}
                      </p>
                    </div>
                    {refAnnotations.length > 0 && (
                      <ul className="space-y-1.5">
                        {refAnnotations.map((ann) => (
                          <li
                            key={ann.id}
                            className="p-2.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs space-y-0.5"
                          >
                            <span
                              className={`font-mono text-[11px] px-1.5 py-0.5 rounded inline-block ${
                                SEVERITY_PILL_CLASS[ann.severity ?? 'minor']
                              }`}
                            >
                              &ldquo;{ann.quote}&rdquo;
                            </span>
                            <p className="text-[var(--text-ink-2)]">{ann.comment}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </AnimatedAccordion>
              </section>
            );
          })()}

          {/* Activity Blocks (Single or Multi-Part Sections) */}
          {(() => {
            const hasMultiPart =
              Array.isArray(assignment.activities) && assignment.activities.length > 0;
            const sections = hasMultiPart
              ? groupIntoActivities(visibleInteractiveElements, assignment.activities, {
                  legacy: 'single',
                }).filter((sec) => sec.elements.length > 0)
              : [];

            if (hasMultiPart && sections.length > 0) {
              const hasWritingInLaterPart =
                sections.length >= 2 &&
                sections.slice(1).some((sec) =>
                  sec.elements.some(
                    (el) =>
                      el.type === 'writing' ||
                      el.type === 'short_answer' ||
                      el.type === 'reflection'
                  )
                );
              const part1HasWriting = sections[0].elements.some((el) => el.type === 'writing');
              const lockPart1Eligible = Boolean(
                isEditingRevision &&
                  isInteractiveEditable &&
                  hasWritingInLaterPart &&
                  !part1HasWriting
              );

              return (
                <section className="space-y-5">
                  {sections.map((section, secIdx) => {
                    const isPart1LockedRef = lockPart1Eligible && secIdx === 0;
                    const isPart1ReadOnly = isPart1LockedRef && !part1Unlocked;
                    const isRevisionTargetPart =
                      lockPart1Eligible &&
                      secIdx > 0 &&
                      section.elements.some(
                        (el) =>
                          el.type === 'writing' ||
                          el.type === 'short_answer' ||
                          el.type === 'reflection'
                      );

                    return (
                      <div
                        key={section.id}
                        className={`space-y-3 ${isPart1ReadOnly ? 'opacity-90' : ''}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="w-6 h-6 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-bold font-mono-tabular flex items-center justify-center shrink-0">
                              {secIdx + 1}
                            </span>
                            <h2 className="text-sm font-semibold text-[var(--text-ink)] truncate">
                              {section.title || t('builder.activity.label', { n: secIdx + 1 })}
                            </h2>
                            {isPart1LockedRef && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink-3)] shrink-0">
                                {t('revision.student.part.referenceBadge')}
                              </span>
                            )}
                            {isRevisionTargetPart && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] shrink-0">
                                {t('revision.student.part.targetBadge')}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                            {isPart1LockedRef && (
                              <button
                                type="button"
                                onClick={() => setPart1Unlocked((prev) => !prev)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-sans text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] transition-colors"
                              >
                                {part1Unlocked ? (
                                  <>
                                    <Lock className="w-3 h-3" aria-hidden="true" />
                                    {t('revision.student.part.lockBtn')}
                                  </>
                                ) : (
                                  <>
                                    <Unlock className="w-3 h-3" aria-hidden="true" />
                                    {t('revision.student.part.editBtn')}
                                  </>
                                )}
                              </button>
                            )}
                            <span>
                              {t('assignmentDetail.blocks', { count: section.elements.length })}
                            </span>
                            {section.points > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[var(--brand-text)] font-semibold">
                                  {t('activity.pointsShort', { count: section.points })}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <VisualBlocksRenderer
                          elements={section.elements}
                          answers={elementAnswers}
                          onAnswerChange={handleInteractiveAnswerChange}
                          readOnly={!isInteractiveEditable || isPart1ReadOnly}
                          showResults={isReleased && !isEditingRevision}
                          questionMetaById={questionMetaById}
                        />
                      </div>
                    );
                  })}
                </section>
              );
            }

            return (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                    {t('assignmentDetail.blocksTitle')}
                  </h2>
                  <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                    {t('assignmentDetail.blocks', { count: visibleInteractiveElements.length })}
                  </span>
                </div>
                <VisualBlocksRenderer
                  elements={visibleInteractiveElements}
                  answers={elementAnswers}
                  onAnswerChange={handleInteractiveAnswerChange}
                  readOnly={!isInteractiveEditable}
                  showResults={isReleased && !isEditingRevision}
                  questionMetaById={questionMetaById}
                />
              </section>
            );
          })()}

          {/* Secondary Collapsible Rubric */}
          {assignment.rubric.length > 0 && (
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
              <button
                type="button"
                aria-expanded={rubricOpen}
                onClick={() => setRubricOpen((prev) => !prev)}
                className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)]/60 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                    {t('assignmentDetail.rubricTitle')}
                  </h2>
                  <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                    {t('assignmentDetail.ptsTotal', { points: assignment.points })}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-ink-3)] shrink-0">
                  {t('assignmentDetail.interactive.rubricToggle')}
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${rubricOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </span>
              </button>
              <AnimatedAccordion open={rubricOpen}>
                <div className="px-5 pb-5 pt-1 border-t border-[var(--border-subtle)]/70">
                  {renderRubricBody()}
                </div>
              </AnimatedAccordion>
            </section>
          )}

          {/* Optional File Upload / Audio Recording Section (No duplicate typed box) */}
          {authUser && role === 'mahasiswa' && isInteractiveEditable && (
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
              <button
                type="button"
                aria-expanded={extrasOpen}
                onClick={() => setExtrasOpen((prev) => !prev)}
                className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)]/60 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Paperclip className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-ink)]">
                      {t('assignmentDetail.interactive.optionalExtrasTitle')}
                    </p>
                    <p className="text-xs text-[var(--text-ink-3)] truncate">
                      {attachmentName
                        ? t('assignmentDetail.interactive.attachedSummary', { name: attachmentName })
                        : capturedAudio
                        ? t('assignmentDetail.interactive.recordingSummary', { seconds: capturedAudio.durationSec })
                        : t('assignmentDetail.interactive.optionalExtrasHint')}
                    </p>
                  </div>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--text-ink-3)] shrink-0 transition-transform ${
                    extrasOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              <AnimatedAccordion open={extrasOpen}>
                <div className="px-5 pb-5 pt-2 border-t border-[var(--border-subtle)]/70 space-y-3.5">
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[var(--bg-surface-3)]">
                    {(
                      [
                        { id: 'file', labelKey: 'assignmentDetail.tab.file' },
                        { id: 'audio', labelKey: 'assignmentDetail.tab.audio' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setExtraTab(tab.id)}
                        className={`relative py-1.5 rounded-md text-xs font-medium transition-colors ${
                          extraTab === tab.id
                            ? 'text-[var(--text-ink)]'
                            : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        {extraTab === tab.id && (
                          <SlidingTabIndicator
                            layoutId="interactive-extra-mode"
                            className="rounded-md bg-[var(--bg-surface)] shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{t(tab.labelKey)}</span>
                      </button>
                    ))}
                  </div>

                  {extraTab === 'file' && (
                    <div className="space-y-2">
                      <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] cursor-pointer text-xs text-[var(--text-ink-2)]">
                        <Upload className="w-5 h-5 text-[var(--brand-text)]" />
                        <span className="text-center break-all">
                          {attachmentName || t('assignmentDetail.choosePlaceholder')}
                        </span>
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => handlePickAttachmentFile(e.target.files?.[0])}
                        />
                      </label>
                      {attachmentName && (
                        <div className="flex items-center justify-between gap-2">
                          {(attachmentFile || submission?.attachmentName === attachmentName) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (attachmentFile) {
                                  openPreview({ kind: 'localFile', file: attachmentFile });
                                } else if (submission) {
                                  openPreview({
                                    kind: 'submission',
                                    submissionId: submission.id,
                                    fileName: attachmentName,
                                    fallbackText: submission.attachmentText || submission.textResponse,
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              {t('preview.action.preview')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={clearSelectedAttachment}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] ml-auto"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            {t('assignmentDetail.interactive.clearAttachment')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {extraTab === 'audio' && (
                    <div className="p-5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-center space-y-3">
                      <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                        {Math.floor(audioSec / 60)}:{String(audioSec % 60).padStart(2, '0')}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={toggleRecording}
                          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors ${
                            recording
                              ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] hover:bg-[var(--semantic-danger-solid-hover)]'
                              : 'bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
                          }`}
                        >
                          {recording ? (
                            <Square className="w-3.5 h-3.5" />
                          ) : (
                            <Mic className="w-3.5 h-3.5" />
                          )}
                          {recording
                            ? t('assignmentDetail.stopRecording')
                            : capturedAudio
                            ? t('assignmentDetail.reRecord')
                            : t('assignmentDetail.startRecording')}
                        </button>
                        {capturedAudio && !recording && (
                          <button
                            type="button"
                            onClick={audioRecorder.clear}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            {t('assignmentDetail.interactive.clearRecording')}
                          </button>
                        )}
                      </div>
                      {capturedAudio && !recording && capturedAudio.url && (
                        <audio
                          controls
                          preload="metadata"
                          src={capturedAudio.url}
                          aria-label={t('assignmentDetail.audioPreviewLabel')}
                          className="w-full max-w-md mx-auto"
                        />
                      )}
                      {audioErrorText && (
                        <p role="alert" className="text-xs font-medium text-[var(--semantic-danger)]">
                          {audioErrorText}
                        </p>
                      )}
                      <p className="text-[11px] text-[var(--text-ink-3)]">
                        {t('assignmentDetail.recordHint')}
                      </p>
                    </div>
                  )}
                </div>
              </AnimatedAccordion>
            </section>
          )}

          {/* Single Bottom Submit Card */}
          {!authUser ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3 text-center">
              <p className="text-sm font-medium text-[var(--text-ink)]">
                {t('assignmentDetail.signInToSubmit')}
              </p>
              <button
                type="button"
                onClick={() => navigate({ view: 'login' })}
                className="w-full sm:w-auto px-6 py-2.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('assignmentDetail.signInEmailNim')}
              </button>
            </div>
          ) : role === 'mahasiswa' ? (
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                    {revisionsUsed > 0
                      ? t('assignmentDetail.submitNewRevision')
                      : t('assignmentDetail.interactive.submitCardTitle')}
                  </h2>
                  <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                    {progress.total > 0
                      ? t('assignmentDetail.interactive.progressCount', {
                          answered: progress.answered,
                          total: progress.total,
                        })
                      : t('assignmentDetail.interactive.submitCardHint')}
                  </p>
                </div>
                <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                  {t('assignmentDetail.attemptsLeft', { count: attemptsLeft })}
                </span>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 text-xs text-[var(--semantic-danger)] flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="inline-flex items-start gap-2 font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {submitError}
                      {progress.missing.length > 1
                        ? ` (${t('assignmentDetail.interactive.missingSummary', {
                            count: progress.missing.length,
                          })})`
                        : ''}
                    </span>
                  </span>
                  {progress.missing.length > 0 && (
                    <button
                      type="button"
                      onClick={() => scrollToElement(progress.missing[0].elementId)}
                      className="underline underline-offset-2 font-semibold whitespace-nowrap"
                    >
                      {t('assignmentDetail.interactive.jumpNextUnanswered', {
                        number: progress.missing[0].questionNumber,
                      })}
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={(e) => void handleInteractiveSubmit(e)} className="space-y-3">
                {isReleased && !isEditingRevision && attemptsLeft > 0 ? (
                  <button
                    type="button"
                    onClick={() => setIsEditingRevision(true)}
                    className="w-full py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] transition-colors"
                  >
                    {t('assignmentDetail.interactive.startNewRevision', {
                      number: revisionsUsed + 1,
                    })}
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={attemptsLeft === 0 || submitting || recording}
                    className="w-full py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40 transition-colors"
                  >
                    {submitting
                      ? t('assignmentDetail.interactive.submitting')
                      : attemptsLeft === 0
                      ? t('assignmentDetail.maxAttempts')
                      : revisionsUsed > 0
                      ? t('assignmentDetail.submitRevision', { number: revisionsUsed + 1 })
                      : t('assignmentDetail.submit')}
                  </button>
                )}
              </form>

              {renderRevisionHistory()}
            </section>
          ) : null}
        </div>
      ) : (
        /* PLAIN ASSIGNMENT: ORIGINAL TWO-COLUMN LAYOUT (UNCHANGED) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-12 empty:hidden">{renderRevisionBanner()}</div>
          {/* Left: Brief, Instructions, Rubric */}
          <div className="lg:col-span-7 space-y-5">
            {renderBriefSection()}

            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('assignmentDetail.rubricTitle')}
                </h2>
                <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                  {t('assignmentDetail.ptsTotal', { points: assignment.points })}
                </span>
              </div>
              {renderRubricBody()}
            </section>
          </div>

          {/* Right: Student Hand-In / Released Grade & Feedback */}
          <div className="lg:col-span-5 space-y-5">
            {renderReleasedFeedbackCard()}
            {renderUnreleasedNotice()}

            {/* Student Hand-In Box */}
            {!authUser ? (
              <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3 text-center">
                <p className="text-sm font-medium text-[var(--text-ink)]">
                  {t('assignmentDetail.signInToSubmit')}
                </p>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'login' })}
                  className="w-full py-2.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                >
                  {t('assignmentDetail.signInEmailNim')}
                </button>
              </div>
            ) : role === 'mahasiswa' ? (
              <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                    {revisionsUsed > 0
                      ? t('assignmentDetail.submitNewRevision')
                      : t('assignmentDetail.submitWork')}
                  </h2>
                  <span className="text-xs font-mono text-[var(--text-ink-3)] tabular-nums">
                    {t('assignmentDetail.attemptsLeft', { count: attemptsLeft })}
                  </span>
                </div>

                {/* Submission Mode Switcher: Typed | File | Audio */}
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[var(--bg-surface-3)]">
                  {(
                    [
                      { id: 'typed', labelKey: 'assignmentDetail.tab.typed' },
                      { id: 'file', labelKey: 'assignmentDetail.tab.file' },
                      { id: 'audio', labelKey: 'assignmentDetail.tab.audio' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setMode(m.id);
                        setSubmitError(null);
                      }}
                      className={`relative py-1.5 rounded-md text-xs font-medium transition-colors ${
                        mode === m.id
                          ? 'text-[var(--text-ink)]'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                      }`}
                    >
                      {mode === m.id && (
                        <SlidingTabIndicator
                          layoutId="assignment-submit-mode"
                          className="rounded-md bg-[var(--bg-surface)] shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{t(m.labelKey)}</span>
                    </button>
                  ))}
                </div>

                <form onSubmit={(e) => void handlePlainSubmit(e)} className="space-y-3.5">
                  {mode === 'typed' && (
                    <textarea
                      rows={6}
                      value={textResponse}
                      onChange={(e) => {
                        setTextResponse(e.target.value);
                        setSubmitError(null);
                      }}
                      placeholder={t('assignmentDetail.responsePlaceholder')}
                      className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                    />
                  )}

                  {mode === 'file' && (
                    <div className="space-y-2.5">
                      <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] cursor-pointer text-xs text-[var(--text-ink-2)]">
                        <Upload className="w-5 h-5 text-[var(--brand-text)]" />
                        <span className="text-center break-all">
                          {attachmentName || t('assignmentDetail.choosePlaceholder')}
                        </span>
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => handlePickAttachmentFile(e.target.files?.[0])}
                        />
                      </label>
                      {attachmentName && (
                        <div className="flex items-center justify-between gap-2">
                          {(attachmentFile || submission?.attachmentName === attachmentName) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (attachmentFile) {
                                  openPreview({ kind: 'localFile', file: attachmentFile });
                                } else if (submission) {
                                  openPreview({
                                    kind: 'submission',
                                    submissionId: submission.id,
                                    fileName: attachmentName,
                                    fallbackText: submission.attachmentText || submission.textResponse,
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              {t('preview.action.preview')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={clearSelectedAttachment}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] ml-auto"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            {t('assignmentDetail.interactive.clearAttachment')}
                          </button>
                        </div>
                      )}
                      <textarea
                        rows={2}
                        value={textResponse}
                        onChange={(e) => setTextResponse(e.target.value)}
                        placeholder={t('assignmentDetail.notePlaceholder')}
                        className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                      />
                    </div>
                  )}

                  {mode === 'audio' && (
                    <div className="p-5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-center space-y-3">
                      <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                        {Math.floor(audioSec / 60)}:{String(audioSec % 60).padStart(2, '0')}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={toggleRecording}
                          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors ${
                            recording
                              ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] hover:bg-[var(--semantic-danger-solid-hover)]'
                              : 'bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
                          }`}
                        >
                          {recording ? (
                            <Square className="w-3.5 h-3.5" />
                          ) : (
                            <Mic className="w-3.5 h-3.5" />
                          )}
                          {recording
                            ? t('assignmentDetail.stopRecording')
                            : capturedAudio
                            ? t('assignmentDetail.reRecord')
                            : t('assignmentDetail.startRecording')}
                        </button>
                        {capturedAudio && !recording && (
                          <button
                            type="button"
                            onClick={audioRecorder.clear}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            {t('assignmentDetail.interactive.clearRecording')}
                          </button>
                        )}
                      </div>
                      {capturedAudio && !recording && capturedAudio.url && (
                        <audio
                          controls
                          preload="metadata"
                          src={capturedAudio.url}
                          aria-label={t('assignmentDetail.audioPreviewLabel')}
                          className="w-full max-w-md mx-auto"
                        />
                      )}
                      {audioErrorText && (
                        <p role="alert" className="text-xs font-medium text-[var(--semantic-danger)]">
                          {audioErrorText}
                        </p>
                      )}
                      <p className="text-[11px] text-[var(--text-ink-3)]">
                        {t('assignmentDetail.recordHint')}
                      </p>
                    </div>
                  )}

                  {submitError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 text-xs font-medium text-[var(--semantic-danger)] flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={
                      attemptsLeft === 0 ||
                      submitting ||
                      (mode === 'audio' && (recording || !capturedAudio || audioRecorder.isOverLimit))
                    }
                    className="w-full py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40 transition-colors"
                  >
                    {submitting
                      ? t('assignmentDetail.interactive.submitting')
                      : attemptsLeft === 0
                      ? t('assignmentDetail.maxAttempts')
                      : revisionsUsed > 0
                      ? t('assignmentDetail.submitRevision', { number: revisionsUsed + 1 })
                      : t('assignmentDetail.submit')}
                  </button>
                </form>

                {renderRevisionHistory()}
              </section>
            ) : null}
          </div>
        </div>
      )}

      {role === 'dosen' && authUser && supportsBatchPreGrade(assignment) && (
        <BatchPreGradeModal
          open={batchPreGradeOpen}
          courseId={course.id}
          assignmentId={assignment.id}
          assignmentTitle={assignment.title}
          onClose={() => setBatchPreGradeOpen(false)}
          onStarted={() => {
            navigate({
              view: 'tugas',
              tab: 'perlu_dinilai',
              courseId: course.id,
              assignmentId: assignment.id,
            });
          }}
        />
      )}

      {role === 'dosen' && authUser && !assignment.published && (
        <ConfirmDialog
          open={confirmDeleteDraftOpen}
          title={t('builder.assignment.discardConfirmTitle')}
          itemName={assignment.title}
          description={t('builder.assignment.discardConfirmDesc')}
          confirmLabel={t('courseAsg.deleteDraft')}
          onCancel={() => setConfirmDeleteDraftOpen(false)}
          onConfirm={async () => {
            setConfirmDeleteDraftOpen(false);
            const ok = await deleteAssignment(assignment.id);
            if (ok) {
              navigate({ view: 'course', courseId: course.id, tab: 'tugas' });
            }
          }}
        />
      )}
    </div>
  );
};
