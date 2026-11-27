import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Columns2,
  Copy,
  Download,
  Eye,
  FileText,
  FileUp,
  GripVertical,
  Headphones,
  History,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Link2,
  ListChecks,
  ListOrdered,
  MessageSquare,
  Monitor,
  PanelLeft,
  PanelRight,
  PenTool,
  Play,
  Plus,
  RectangleHorizontal,
  Redo2,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  SplitSquareHorizontal,
  Tablet,
  TextCursorInput,
  Trash2,
  Type,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import {
  ActivityElement,
  ActivityElementType,
  ActivityVersion,
  BuilderTargetType,
  LegacyRoute,
} from '../types/lms';
import {
  BUILDER_TEMPLATES,
  BUILDER_WIDGETS,
  WIDGET_CATEGORIES,
  createDefaultElement,
  groupElementsIntoRows,
  hydrateAssignmentToElements,
  hydrateLessonToElements,
  makeElementId,
} from '../data/builderCatalog';
import {
  checkPublishIssues,
  type BuilderElementLike,
  type MergeConflict,
  type PublishIssue,
} from '../shared/publishIssues';
import { ActivityElementRenderer, ELEMENT_TYPE_LABEL_KEYS } from './ActivityElementRenderer';
import { isSafeHttpUrl } from '../utils/formatters';
import {
  AnimatedModal,
  CollapsiblePane,
  PANE_SPRING,
  SlidingTabIndicator,
} from './motion';
import { ApiError, Result, api, generateRequestId, getActiveMockMode, unwrapResult } from '../data/api';
import {
  ConfirmDialog,
  ConflictDialog,
  ConflictField,
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  NotFoundState,
  OfflineBanner,
  SaveStatus,
  SaveStatusKind,
} from './states';
import { useI18n, type TranslateFn, type TranslationKey } from '../i18n';

const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T/;

const ELEMENT_TYPE_SHORT_LABEL_KEYS: Record<ActivityElementType, TranslationKey> = {
  text: 'builder.elementShort.text',
  passage: 'builder.elementShort.passage',
  image: 'builder.elementShort.image',
  video: 'builder.elementShort.video',
  audio: 'builder.elementShort.audio',
  link_file: 'builder.elementShort.link_file',
  explainer: 'builder.elementShort.explainer',
  mcq: 'builder.elementShort.mcq',
  short_answer: 'builder.elementShort.short_answer',
  gap_fill: 'builder.elementShort.gap_fill',
  sort_list: 'builder.elementShort.sort_list',
  pair_match: 'builder.elementShort.pair_match',
  writing: 'builder.elementShort.writing',
  reflection: 'builder.elementShort.reflection',
  read_confirm: 'builder.elementShort.read_confirm',
};

const ELEMENT_TYPE_DESC_KEYS: Record<ActivityElementType, TranslationKey> = {
  text: 'builder.elementDesc.text',
  passage: 'builder.elementDesc.passage',
  image: 'builder.elementDesc.image',
  video: 'builder.elementDesc.video',
  audio: 'builder.elementDesc.audio',
  link_file: 'builder.elementDesc.link_file',
  explainer: 'builder.elementDesc.explainer',
  mcq: 'builder.elementDesc.mcq',
  short_answer: 'builder.elementDesc.short_answer',
  gap_fill: 'builder.elementDesc.gap_fill',
  sort_list: 'builder.elementDesc.sort_list',
  pair_match: 'builder.elementDesc.pair_match',
  writing: 'builder.elementDesc.writing',
  reflection: 'builder.elementDesc.reflection',
  read_confirm: 'builder.elementDesc.read_confirm',
};

const WIDGET_CATEGORY_LABEL_KEYS: Record<'content' | 'questions' | 'writing', TranslationKey> = {
  content: 'builder.category.content',
  questions: 'builder.category.questions',
  writing: 'builder.category.writing',
};

const TEMPLATE_KEYS: Record<string, { name: TranslationKey; tagline: TranslationKey }> = {
  'tpl-interactive-lesson': {
    name: 'builder.template.interactiveLesson.name',
    tagline: 'builder.template.interactiveLesson.tagline',
  },
  'tpl-quick-quiz': {
    name: 'builder.template.quickQuiz.name',
    tagline: 'builder.template.quickQuiz.tagline',
  },
  'tpl-hands-on-lab': {
    name: 'builder.template.handsOnLab.name',
    tagline: 'builder.template.handsOnLab.tagline',
  },
  'tpl-guided-writing': {
    name: 'builder.template.guidedWriting.name',
    tagline: 'builder.template.guidedWriting.tagline',
  },
  'tpl-media-split': {
    name: 'builder.template.mediaSplit.name',
    tagline: 'builder.template.mediaSplit.tagline',
  },
};

const ASSIGNMENT_CATEGORY_LABEL_KEYS: Record<string, TranslationKey> = {
  Assignments: 'courseAsg.category.assignments',
  Quizzes: 'courseAsg.category.quizzes',
  Labs: 'courseAsg.category.labs',
  Essays: 'courseAsg.category.essays',
  Midterm: 'courseAsg.category.midterm',
  Final: 'courseAsg.category.final',
};

const MEDIA_TYPE_KEYS: Record<string, TranslationKey> = {
  image: 'builder.mediaType.image',
  audio: 'builder.mediaType.audio',
  video: 'builder.mediaType.video',
  file: 'builder.mediaType.file',
};

function formatPublishIssue(
  issue: PublishIssue,
  elements: ActivityElement[],
  t: TranslateFn
): string {
  switch (issue.code) {
    case 'requiredTextEmpty':
      return t('builder.issue.requiredTextEmpty');
    case 'imageAltMissing':
      return t('builder.issue.imageAltMissing');
    case 'mediaMissing': {
      const el = elements.find((e) => e.id === issue.elementId);
      const mediaKey = (el && MEDIA_TYPE_KEYS[el.type]) ?? 'builder.mediaType.file';
      return t('builder.issue.mediaMissing', { mediaType: t(mediaKey) });
    }
    case 'linkUrlInvalid':
      return t('builder.issue.linkUrlInvalid');
    case 'mediaUrlInvalid':
      return t('builder.issue.mediaUrlInvalid');
    case 'mcqAnswerMissing':
      return t('builder.issue.mcqAnswerMissing');
    case 'videoCaptionsSuggested':
      return t('builder.issue.videoCaptionsSuggested');
    default:
      return issue.issue;
  }
}

interface ActivityBuilderViewProps {
  courseId: string;
  targetType?: BuilderTargetType;
  targetId?: string;
  sessionId?: string;
}

type LeftTab = 'elements' | 'templates' | 'outline';
type InspectorTab = 'content' | 'layout' | 'grading';
type ViewportSize = 'desktop' | 'tablet' | 'mobile';
type DropPosition = 'before' | 'after' | 'left' | 'right';

interface DragPayload {
  kind: 'new' | 'move';
  elementType?: ActivityElementType;
  elementId?: string;
}

interface DropTargetState {
  targetId: string;
  position: DropPosition;
}

function getWidgetIcon(type: ActivityElementType): React.FC<{ className?: string }> {
  switch (type) {
    case 'text':
      return Type;
    case 'passage':
      return BookOpen;
    case 'image':
      return ImageIcon;
    case 'video':
      return Video;
    case 'audio':
      return Headphones;
    case 'link_file':
      return Link2;
    case 'explainer':
      return Sparkles;
    case 'mcq':
      return ListChecks;
    case 'short_answer':
      return TextCursorInput;
    case 'gap_fill':
      return AlignLeft;
    case 'sort_list':
      return ListOrdered;
    case 'pair_match':
      return SplitSquareHorizontal;
    case 'writing':
      return PenTool;
    case 'reflection':
      return MessageSquare;
    case 'read_confirm':
      return CheckSquare;
  }
}

export const ActivityBuilderView: React.FC<ActivityBuilderViewProps> = ({
  courseId,
  targetType = 'live_class',
  targetId,
  sessionId,
}) => {
  const { t, formatDateTime, formatNumber } = useI18n();
  const resolvedId = targetId ?? sessionId ?? '';

  const {
    role,
    liveSessions,
    lessons,
    assignments,
    getCourseById,
    updateLiveSessionMeta,
    updateLiveSessionElements,
    acceptLiveSessionServerVersion,
    restoreLiveSessionVersion,
    publishLiveSession,
    updateLessonElements,
    restoreLessonVersion,
    updateAssignmentElements,
    restoreAssignmentVersion,
    navigate,
    goBack,
    registerNavigationGuard,
    pushToast,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    isOffline,
  } = useLMS();

  const course = getCourseById(courseId);
  const liveSession =
    targetType === 'live_class'
      ? liveSessions.find((s) => s.id === resolvedId)
      : undefined;
  const lesson =
    targetType === 'lesson' ? lessons.find((l) => l.id === resolvedId) : undefined;
  const assignment =
    targetType === 'assignment'
      ? assignments.find((a) => a.id === resolvedId)
      : undefined;

  // Hydrate initial elements if lesson/assignment has not been opened in Visual Builder yet
  const hydratedInitial = useMemo<ActivityElement[]>(() => {
    if (targetType === 'live_class' && liveSession) return liveSession.elements;
    if (targetType === 'lesson' && lesson) return hydrateLessonToElements(lesson);
    if (targetType === 'assignment' && assignment)
      return hydrateAssignmentToElements(assignment);
    return [];
  }, [targetType, liveSession, lesson, assignment]);

  const draftStorageKey = `larasv2:builder-draft:${targetType}:${resolvedId}`;
  const [localElements, setLocalElements] = useState<ActivityElement[] | null>(null);
  const baseElementsRef = useRef<ActivityElement[]>(hydratedInitial);
  const serverRevisionRef = useRef<number | undefined>(liveSession?.revision);
  const pendingRequestIdRef = useRef<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatusKind>(() =>
    getActiveMockMode() === 'offline' ? 'offline' : 'saved'
  );
  const [queuedChanges, setQueuedChanges] = useState(0);
  const [autosaveError, setAutosaveError] = useState<ApiError | null>(null);
  const [conflictInfo, setConflictInfo] = useState<{
    base: ActivityElement[];
    yours: ActivityElement[];
    theirs: ActivityElement[];
    serverRevision?: number;
    merged?: ActivityElement[] | null;
    conflicts?: MergeConflict[];
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadFileName, setUploadFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const leaveConfirmResolverRef = useRef<((allowed: boolean) => void) | null>(null);
  const hasUnsavedChanges =
    queuedChanges > 0 ||
    saveStatus === 'unsaved' ||
    saveStatus === 'saving' ||
    saveStatus === 'error' ||
    Boolean(autosaveError) ||
    Boolean(conflictInfo);
  const dirtyRef = useRef(hasUnsavedChanges);
  dirtyRef.current = hasUnsavedChanges;

  const resolveLeaveConfirm = useCallback((allowed: boolean) => {
    setLeaveConfirmOpen(false);
    const resolver = leaveConfirmResolverRef.current;
    leaveConfirmResolverRef.current = null;
    resolver?.(allowed);
  }, []);

  useEffect(() => {
    const unregister = registerNavigationGuard({
      isDirty: () => dirtyRef.current,
      confirmLeave: () =>
        new Promise<boolean>((resolve) => {
          if (leaveConfirmResolverRef.current) {
            leaveConfirmResolverRef.current(false);
          }
          leaveConfirmResolverRef.current = resolve;
          setLeaveConfirmOpen(true);
        }),
    });
    return () => {
      unregister();
      if (leaveConfirmResolverRef.current) {
        leaveConfirmResolverRef.current(false);
        leaveConfirmResolverRef.current = null;
      }
    };
  }, [registerNavigationGuard]);

  useEffect(() => {
    baseElementsRef.current = hydratedInitial;
    serverRevisionRef.current = liveSession?.revision;
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          elements?: ActivityElement[];
          queued?: number;
          baseRevision?: number;
          baseElements?: ActivityElement[];
        };
        if (typeof parsed.baseRevision === 'number') {
          serverRevisionRef.current = parsed.baseRevision;
        }
        if (Array.isArray(parsed.baseElements)) {
          baseElementsRef.current = parsed.baseElements;
        }
        if (Array.isArray(parsed.elements)) {
          setLocalElements(parsed.elements);
          if (parsed.queued && parsed.queued > 0) {
            setQueuedChanges(parsed.queued);
            setSaveStatus(isOffline ? 'offline' : 'unsaved');
          }
          return;
        }
      }
    } catch {
      // ignore storage failure
    }
    setLocalElements(null);
  }, [draftStorageKey, targetType, resolvedId]);

  useEffect(() => {
    if (targetType === 'live_class' && liveSession && !localElements && !conflictInfo) {
      baseElementsRef.current = liveSession.elements;
      serverRevisionRef.current = liveSession.revision;
    }
  }, [targetType, liveSession, localElements, conflictInfo]);

  // Persist initial hydration once for existing lessons/assignments without visual blocks
  const didHydrateRef = useRef<string | null>(null);
  useEffect(() => {
    if (role !== 'dosen') return;
    const key = `${targetType}:${resolvedId}`;
    if (didHydrateRef.current === key) return;
    if (targetType === 'lesson' && lesson && (!lesson.elements || lesson.elements.length === 0)) {
      didHydrateRef.current = key;
      void updateLessonElements(lesson.id, hydratedInitial);
    } else if (
      targetType === 'assignment' &&
      assignment &&
      (!assignment.elements || assignment.elements.length === 0)
    ) {
      didHydrateRef.current = key;
      void updateAssignmentElements(assignment.id, hydratedInitial);
    } else {
      didHydrateRef.current = key;
    }
  }, [
    role,
    targetType,
    resolvedId,
    lesson,
    assignment,
    hydratedInitial,
    updateLessonElements,
    updateAssignmentElements,
  ]);

  const currentElements: ActivityElement[] = useMemo(() => {
    if (localElements) return localElements;
    if (targetType === 'live_class' && liveSession) return liveSession.elements;
    if (targetType === 'lesson' && lesson) return lesson.elements ?? hydratedInitial;
    if (targetType === 'assignment' && assignment)
      return assignment.elements ?? hydratedInitial;
    return [];
  }, [localElements, targetType, liveSession, lesson, assignment, hydratedInitial]);

  const versions: ActivityVersion[] = useMemo(() => {
    if (targetType === 'live_class' && liveSession) return liveSession.versions;
    if (targetType === 'lesson' && lesson) return lesson.versions ?? [];
    if (targetType === 'assignment' && assignment) return assignment.versions ?? [];
    return [];
  }, [targetType, liveSession, lesson, assignment]);

  const currentTitle =
    liveSession?.title ?? lesson?.title ?? assignment?.title ?? t('builder.untitledActivity');

  const { reducedMotion } = useMotionPreference();

  // Finder-style collapsible panels & studio UI state
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftTab>('elements');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('content');
  const [widgetQuery, setWidgetQuery] = useState('');
  const [viewport, setViewport] = useState<ViewportSize>('desktop');
  const [previewMode, setPreviewMode] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(
    () => currentElements[0]?.id ?? null
  );
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({});

  // Modals / Popovers
  const [showVersions, setShowVersions] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showPrePublish, setShowPrePublish] = useState(false);
  const [importDocText, setImportDocText] = useState('');
  const mediaInputRef = useRef<HTMLInputElement>(null);

  // Undo / Redo stacks (40-step history)
  const [undoStack, setUndoStack] = useState<ActivityElement[][]>([]);
  const [redoStack, setRedoStack] = useState<ActivityElement[][]>([]);

  // Drag-and-drop state
  const dragRef = useRef<DragPayload | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);
  const [bottomDropActive, setBottomDropActive] = useState(false);

  const persistLocalDraft = useCallback(
    (elements: ActivityElement[], queued: number) => {
      try {
        localStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            elements,
            queued,
            baseRevision: serverRevisionRef.current,
            baseElements: baseElementsRef.current,
            updatedAt: Date.now(),
          })
        );
      } catch {
        // ignore quota errors
      }
    },
    [draftStorageKey]
  );

  const clearLocalDraft = useCallback(() => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // ignore
    }
  }, [draftStorageKey]);

  // Unified save helper with offline queue, autosave error handling, and conflict detection
  const saveElements = useCallback(
    async (
      next: ActivityElement[],
      saveVersionLabel?: string,
      reuseRequestId?: string,
      overrideBase?: { revision?: number; elements?: ActivityElement[] }
    ) => {
      setLocalElements(next);
      dirtyRef.current = true;
      const reqId = reuseRequestId ?? generateRequestId();
      pendingRequestIdRef.current = reqId;

      if (isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false) || getActiveMockMode() === 'offline') {
        const nextQueued = queuedChanges + 1;
        setQueuedChanges(nextQueued);
        setSaveStatus('offline');
        setAutosaveError(null);
        persistLocalDraft(next, nextQueued);
        return;
      }

      setSaveStatus('saving');
      setAutosaveError(null);

      let result: Result<{ revision?: number; elements?: ActivityElement[] } | void> = {
        ok: true,
        data: undefined,
      };
      if (targetType === 'live_class' && liveSession) {
        result = await updateLiveSessionElements(liveSession.id, next, saveVersionLabel, reqId, {
          baseRevision: overrideBase?.revision ?? serverRevisionRef.current ?? liveSession.revision,
          baseElements: overrideBase?.elements ?? baseElementsRef.current,
        });
      } else if (targetType === 'lesson' && lesson) {
        result = await updateLessonElements(lesson.id, next, { saveVersionLabel }, reqId);
      } else if (targetType === 'assignment' && assignment) {
        result = await updateAssignmentElements(assignment.id, next, { saveVersionLabel }, reqId);
      }

      if (result.ok) {
        pendingRequestIdRef.current = null;
        dirtyRef.current = false;
        const savedData = result.data;
        baseElementsRef.current = savedData?.elements ?? next;
        if (savedData?.revision !== undefined) {
          serverRevisionRef.current = savedData.revision;
        }
        setQueuedChanges(0);
        setSaveStatus('saved');
        setAutosaveError(null);
        clearLocalDraft();
      } else {
        const apiErr = result.error;
        const nextQueued = Math.max(1, queuedChanges + 1);
        setQueuedChanges(nextQueued);
        persistLocalDraft(next, nextQueued);

        if (apiErr.code === 'OFFLINE' || apiErr.code === 'NETWORK_ERROR') {
          setSaveStatus('offline');
        } else if (apiErr.code === 'CONFLICT') {
          setSaveStatus('error');
          setAutosaveError(apiErr);
          const payload = apiErr.payload as
            | {
                serverVersion?: { revision?: number; elements?: ActivityElement[] };
                merged?: ActivityElement[] | null;
                conflicts?: MergeConflict[];
              }
            | undefined;
          const theirs =
            payload?.serverVersion?.elements ??
            (hydratedInitial.length > 0 ? hydratedInitial : baseElementsRef.current);
          setConflictInfo({
            base: baseElementsRef.current,
            yours: next,
            theirs,
            serverRevision: payload?.serverVersion?.revision,
            merged: payload?.merged ?? null,
            conflicts: payload?.conflicts ?? [],
          });
        } else {
          setSaveStatus('error');
          setAutosaveError(apiErr);
        }
      }
    },
    [
      assignment,
      clearLocalDraft,
      hydratedInitial,
      isOffline,
      lesson,
      liveSession,
      persistLocalDraft,
      queuedChanges,
      targetType,
      updateAssignmentElements,
      updateLessonElements,
      updateLiveSessionElements,
    ]
  );

  // Detect edits from another tab via BroadcastChannel and replay queued changes when back online
  useEffect(() => {
    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(`larasv2-builder:${targetType}:${resolvedId}`)
        : null;
    if (channel) {
      channel.onmessage = (event) => {
        if (event.data?.type === 'saved' && localElements) {
          setConflictInfo({
            base: baseElementsRef.current,
            yours: localElements,
            theirs: Array.isArray(event.data.elements)
              ? (event.data.elements as ActivityElement[])
              : hydratedInitial,
          });
        }
      };
    }
    const onOnline = () => {
      if (localElements && queuedChanges > 0) {
        void saveElements(localElements, undefined, pendingRequestIdRef.current ?? undefined);
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      channel?.close();
      window.removeEventListener('online', onOnline);
    };
  }, [hydratedInitial, localElements, queuedChanges, resolvedId, saveElements, targetType]);

  const handleDownloadBackup = useCallback(() => {
    const payload = {
      title: currentTitle,
      targetType,
      targetId: resolvedId,
      exportedAt: new Date().toISOString(),
      elements: currentElements,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(currentTitle || 'aktivitas').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-salinan.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(t('builder.toast.backupDownloaded'), 'success');
  }, [currentElements, currentTitle, pushToast, resolvedId, t, targetType]);

  // Commit with undo history snapshot
  const commitElements = useCallback(
    (next: ActivityElement[], recordUndo = true) => {
      if (recordUndo) {
        setUndoStack((prev) => [
          ...prev.slice(-39),
          JSON.parse(JSON.stringify(currentElements)),
        ]);
        setRedoStack([]);
      }
      saveElements(next);
    },
    [currentElements, saveElements]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, JSON.parse(JSON.stringify(currentElements))]);
    saveElements(previous);
    pushToast(t('builder.toast.undid'), 'info');
  }, [undoStack, currentElements, saveElements, pushToast, t]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, JSON.parse(JSON.stringify(currentElements))]);
    saveElements(next);
    pushToast(t('builder.toast.redid'), 'info');
  }, [redoStack, currentElements, saveElements, pushToast, t]);

  const handleUpdateTitle = (nextTitle: string) => {
    if (targetType === 'live_class' && liveSession) {
      updateLiveSessionMeta(liveSession.id, { title: nextTitle });
    } else if (targetType === 'lesson' && lesson) {
      updateLessonElements(lesson.id, currentElements, { title: nextTitle });
    } else if (targetType === 'assignment' && assignment) {
      updateAssignmentElements(assignment.id, currentElements, { title: nextTitle });
    }
  };

  const selectedElement =
    currentElements.find((e) => e.id === selectedId) ?? null;

  const updateSelectedElement = useCallback(
    (patch: Partial<ActivityElement>, recordUndo = false) => {
      if (!selectedId) return;
      const next = currentElements.map((e) =>
        e.id === selectedId ? { ...e, ...patch } : e
      );
      commitElements(next, recordUndo);
    },
    [selectedId, currentElements, commitElements]
  );

  const updateElementById = useCallback(
    (id: string, patch: Partial<ActivityElement>, recordUndo = true) => {
      const next = currentElements.map((e) =>
        e.id === id ? { ...e, ...patch } : e
      );
      commitElements(next, recordUndo);
    },
    [currentElements, commitElements]
  );

  const insertNewElement = useCallback(
    (type: ActivityElementType, insertAtIndex?: number, width: 'full' | 'half' = 'full') => {
      const created = createDefaultElement(type, width);
      const copy = [...currentElements];
      if (insertAtIndex !== undefined && insertAtIndex >= 0 && insertAtIndex <= copy.length) {
        copy.splice(insertAtIndex, 0, created);
      } else if (selectedId) {
        const selIdx = copy.findIndex((e) => e.id === selectedId);
        if (selIdx >= 0) {
          copy.splice(selIdx + 1, 0, created);
        } else {
          copy.push(created);
        }
      } else {
        copy.push(created);
      }
      commitElements(copy, true);
      setSelectedId(created.id);
      setShowRightPanel(true);
      setInspectorTab('content');
      pushToast(t('builder.toast.added', { title: created.title }), 'info');
    },
    [currentElements, selectedId, commitElements, pushToast, t]
  );

  const duplicateElement = useCallback(
    (id: string) => {
      const idx = currentElements.findIndex((e) => e.id === id);
      if (idx < 0) return;
      const source = currentElements[idx];
      const clone: ActivityElement = {
        ...JSON.parse(JSON.stringify(source)),
        id: makeElementId('el'),
        title: `${source.title} (Copy)`,
      };
      const copy = [...currentElements];
      copy.splice(idx + 1, 0, clone);
      commitElements(copy, true);
      setSelectedId(clone.id);
      pushToast(t('builder.toast.duplicated'), 'info');
    },
    [currentElements, commitElements, pushToast, t]
  );

  const removeElement = useCallback(
    (id: string) => {
      const idx = currentElements.findIndex((e) => e.id === id);
      const next = currentElements.filter((e) => e.id !== id);
      commitElements(next, true);
      if (selectedId === id) {
        const fallback = next[Math.max(0, idx - 1)]?.id ?? next[0]?.id ?? null;
        setSelectedId(fallback);
      }
    },
    [currentElements, selectedId, commitElements]
  );

  const moveElementByDelta = useCallback(
    (id: string, delta: number) => {
      const idx = currentElements.findIndex((e) => e.id === id);
      const to = idx + delta;
      if (idx < 0 || to < 0 || to >= currentElements.length) return;
      const copy = [...currentElements];
      const [moved] = copy.splice(idx, 1);
      copy.splice(to, 0, moved);
      commitElements(copy, true);
    },
    [currentElements, commitElements]
  );

  const toggleElementWidth = useCallback(
    (id: string) => {
      const target = currentElements.find((e) => e.id === id);
      if (!target) return;
      const nextWidth: 'full' | 'half' = target.layoutWidth === 'half' ? 'full' : 'half';
      updateElementById(id, { layoutWidth: nextWidth }, true);
    },
    [currentElements, updateElementById]
  );

  // Keyboard shortcuts: Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z (Redo), Cmd/Ctrl+D (Duplicate)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isEditingText =
        tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement | null)?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isEditingText) {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !isEditingText) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && selectedId && !isEditingText) {
        e.preventDefault();
        duplicateElement(selectedId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, duplicateElement, selectedId]);

  // Drag & Drop handlers
  const handleStartDragNew = (e: React.DragEvent, type: ActivityElementType) => {
    const payload: DragPayload = { kind: 'new', elementType: type };
    dragRef.current = payload;
    e.dataTransfer.setData('application/x-larasv2-builder', JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
    setIsDragging(true);
  };

  const handleStartDragExisting = (e: React.DragEvent, elementId: string) => {
    const payload: DragPayload = { kind: 'move', elementId };
    dragRef.current = payload;
    e.dataTransfer.setData('application/x-larasv2-builder', JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'move';
    setIsDragging(true);
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    setIsDragging(false);
    setDropTarget(null);
    setBottomDropActive(false);
  };

  const readDragPayload = (e: React.DragEvent): DragPayload | null => {
    if (dragRef.current) return dragRef.current;
    try {
      const raw = e.dataTransfer.getData('application/x-larasv2-builder');
      if (raw) return JSON.parse(raw) as DragPayload;
    } catch {
      return null;
    }
    return null;
  };

  const handleBlockDragOver = (e: React.DragEvent, targetBlockId: string) => {
    const payload = readDragPayload(e);
    if (!payload) return;
    if (payload.kind === 'move' && payload.elementId === targetBlockId) return;

    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = payload.kind === 'new' ? 'copy' : 'move';

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);

    let position: DropPosition = 'after';
    if (relY < 0.28) {
      position = 'before';
    } else if (relY > 0.72) {
      position = 'after';
    } else if (viewport !== 'mobile') {
      position = relX < 0.5 ? 'left' : 'right';
    } else {
      position = relY < 0.5 ? 'before' : 'after';
    }

    setBottomDropActive(false);
    setDropTarget((prev) =>
      prev?.targetId === targetBlockId && prev.position === position
        ? prev
        : { targetId: targetBlockId, position }
    );
  };

  const handleBlockDrop = (e: React.DragEvent, targetBlockId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    const pos = dropTarget?.targetId === targetBlockId ? dropTarget.position : 'after';
    handleDragEnd();

    if (!payload) return;
    if (payload.kind === 'move' && payload.elementId === targetBlockId) return;

    const isSideDrop = pos === 'left' || pos === 'right';
    let working = [...currentElements];
    let itemToPlace: ActivityElement;

    if (payload.kind === 'new' && payload.elementType) {
      itemToPlace = createDefaultElement(
        payload.elementType,
        isSideDrop ? 'half' : 'full'
      );
    } else if (payload.kind === 'move' && payload.elementId) {
      const fromIdx = working.findIndex((el) => el.id === payload.elementId);
      if (fromIdx < 0) return;
      const [removed] = working.splice(fromIdx, 1);
      itemToPlace = {
        ...removed,
        layoutWidth: isSideDrop ? 'half' : removed.layoutWidth === 'half' && pos !== 'before' && pos !== 'after' ? 'half' : 'full',
      };
    } else {
      return;
    }

    const targetIdx = working.findIndex((el) => el.id === targetBlockId);
    if (targetIdx < 0) {
      working.push(itemToPlace);
    } else {
      if (isSideDrop) {
        // Pair both blocks side-by-side into a 2-column row
        working[targetIdx] = { ...working[targetIdx], layoutWidth: 'half' };
        itemToPlace = { ...itemToPlace, layoutWidth: 'half' };
        const insertIdx = pos === 'left' ? targetIdx : targetIdx + 1;
        working.splice(insertIdx, 0, itemToPlace);
      } else {
        const insertIdx = pos === 'before' ? targetIdx : targetIdx + 1;
        working.splice(insertIdx, 0, itemToPlace);
      }
    }

    commitElements(working, true);
    setSelectedId(itemToPlace.id);
    if (payload.kind === 'new') {
      setShowRightPanel(true);
      setInspectorTab('content');
      pushToast(
        isSideDrop
          ? t('builder.toast.pairedTwoCol', { title: itemToPlace.title })
          : t('builder.toast.addedQuoted', { title: itemToPlace.title }),
        'info'
      );
    }
  };

  const handleBottomDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const payload = readDragPayload(e);
    handleDragEnd();
    if (!payload) return;

    if (payload.kind === 'new' && payload.elementType) {
      insertNewElement(payload.elementType, currentElements.length, 'full');
    } else if (payload.kind === 'move' && payload.elementId) {
      const copy = [...currentElements];
      const idx = copy.findIndex((el) => el.id === payload.elementId);
      if (idx < 0) return;
      const [moved] = copy.splice(idx, 1);
      copy.push({ ...moved, layoutWidth: 'full' });
      commitElements(copy, true);
    }
  };

  // Starter Templates
  const applyTemplate = (templateId: string, mode: 'replace' | 'append') => {
    const tpl = BUILDER_TEMPLATES.find((item) => item.id === templateId);
    if (!tpl) return;
    const generated = tpl.build();
    const next = mode === 'replace' ? generated : [...currentElements, ...generated];
    commitElements(next, true);
    setSelectedId(generated[0]?.id ?? null);
    const tplName = TEMPLATE_KEYS[tpl.id] ? t(TEMPLATE_KEYS[tpl.id].name) : tpl.name;
    pushToast(
      mode === 'replace'
        ? t('builder.toast.templateLoaded', { name: tplName })
        : t('builder.toast.templateAppended', { name: tplName }),
      'success'
    );
  };

  // Pre-Publish Checks
  const prePublishReport = useMemo(() => {
    const shared = checkPublishIssues(currentElements as unknown as BuilderElementLike[]);
    const mustFix: { elementId: string; title: string; issue: string }[] = shared.mustFix.map(
      (item) => ({
        elementId: item.elementId,
        title: item.title,
        issue: formatPublishIssue(item, currentElements, t),
      })
    );
    const suggestions: { elementId: string; title: string; tip: string }[] = [];

    for (const el of currentElements) {
      if (el.type === 'link_file' && el.linkUrl && !isSafeHttpUrl(el.linkUrl)) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: t('builder.issue.linkUrlProtocol'),
        });
      }
      if (
        el.type === 'mcq' &&
        (el.correctOptionIndex === undefined || !el.options?.length)
      ) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: t('builder.issue.mcqAnswerKey'),
        });
      }
      if (!el.plannedMinutes) {
        suggestions.push({
          elementId: el.id,
          title: el.title,
          tip: t('builder.suggestion.pacing'),
        });
      }
      if (el.points > 0 && !el.explanation) {
        suggestions.push({
          elementId: el.id,
          title: el.title,
          tip: t('builder.suggestion.explanation'),
        });
      }
    }
    return { mustFix, suggestions };
  }, [currentElements, t]);

  // Document import parser
  const applyImportedElements = (imported: Array<Record<string, unknown>>) => {
    const created: ActivityElement[] = imported.map((el) => {
      const type = el.type === 'text' ? 'text' : 'passage';
      const base = createDefaultElement(type, 'full');
      return {
        ...base,
        id: makeElementId(),
        title: String(el.title ?? 'Imported Block'),
        instruction: String(el.instruction ?? ''),
        instructionDe: typeof el.instructionDe === 'string' ? el.instructionDe : base.instructionDe,
        showGerman: typeof el.showGerman === 'boolean' ? el.showGerman : base.showGerman,
        passageText: typeof el.passageText === 'string' ? el.passageText : undefined,
        points: typeof el.points === 'number' ? el.points : 0,
      };
    });
    commitElements([...currentElements, ...created], true);
    setShowImport(false);
    setImportDocText('');
    pushToast(t('builder.toast.importedBlocks', { count: created.length }), 'success');
  };

  const handleImportDocument = async () => {
    const raw = importDocText.trim();
    if (!raw) return;
    try {
      const data = unwrapResult(
        await api.builder.importDocument({ text: raw }, generateRequestId())
      );
      applyImportedElements(data.elements);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('builder.toast.importFailed'), 'error');
    }
  };

  const handleImportDocumentFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      pushToast(t('builder.toast.importTooLarge'), 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        const data = unwrapResult(
          await api.builder.importDocument(
            { fileName: file.name, mimeType: file.type || undefined, contentBase64: base64 },
            generateRequestId()
          )
        );
        applyImportedElements(data.elements);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : t('builder.toast.importFailed'), 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  // Media upload
  const handleMediaFileUpload = (file: File | undefined) => {
    if (!file || !selectedElement) return;
    setUploadError(null);

    const expectedPrefix =
      selectedElement.type === 'image'
        ? 'image/'
        : selectedElement.type === 'audio'
        ? 'audio/'
        : 'video/';
    const expectedLabel =
      selectedElement.type === 'image'
        ? t('builder.upload.expectedImage')
        : selectedElement.type === 'audio'
        ? t('builder.upload.expectedAudio')
        : t('builder.upload.expectedVideo');

    if (file.type && !file.type.startsWith(expectedPrefix)) {
      const reason = t('builder.upload.wrongType', { expected: expectedLabel });
      setUploadError(reason);
      setUploadProgress(null);
      setUploadFileName(file.name);
      pushToast(reason, 'error');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      const mb = formatNumber(file.size / (1024 * 1024), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      });
      const reason = t('builder.upload.tooLarge', { size: mb });
      setUploadError(reason);
      setUploadProgress(null);
      setUploadFileName(file.name);
      pushToast(reason, 'error');
      return;
    }

    const activeMock = getActiveMockMode();
    if (isOffline || activeMock === 'offline') {
      const reason = t('builder.upload.offline');
      setUploadError(reason);
      setUploadProgress(null);
      setUploadFileName(file.name);
      pushToast(reason, 'error');
      return;
    }
    if (activeMock === 'error') {
      const reason = t('builder.upload.serverError');
      setUploadError(reason);
      setUploadProgress(null);
      setUploadFileName(file.name);
      pushToast(reason, 'error');
      return;
    }

    setUploadFileName(file.name);
    setUploadProgress(15);
    const reader = new FileReader();
    reader.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        setUploadProgress(Math.min(95, Math.max(15, Math.round((ev.loaded / ev.total) * 100))));
      }
    };
    reader.onerror = () => {
      const reason = t('builder.upload.readError');
      setUploadError(reason);
      setUploadProgress(null);
      pushToast(reason, 'error');
    };
    reader.onload = () => {
      setUploadProgress(100);
      updateSelectedElement(
        {
          mediaUrl: typeof reader.result === 'string' ? reader.result : undefined,
          mediaName: file.name,
          mediaSizeKb: Math.max(1, Math.round(file.size / 1024)),
        },
        true
      );
      pushToast(t('builder.upload.attached', { name: file.name }), 'success');
      window.setTimeout(() => {
        setUploadProgress(null);
      }, 900);
    };
    reader.readAsDataURL(file);
  };

  // Save / Publish handler
  const handleSaveSnapshot = () => {
    void saveElements(
      currentElements,
      `Saved ${currentElements.length} block${currentElements.length === 1 ? '' : 's'}`
    );
  };

  const handlePublishLive = async () => {
    if (prePublishReport.mustFix.length > 0) {
      setShowPrePublish(true);
      pushToast(t('builder.toast.mustFixBeforePublish'), 'error');
      return;
    }
    if (liveSession) {
      await saveElements(currentElements, 'Published Live');
      await publishLiveSession(liveSession.id, 'live');
      navigate({ view: 'live_class', courseId: course!.id, sessionId: liveSession.id });
    }
  };

  const handleRestoreVersion = (versionId: string) => {
    if (targetType === 'live_class' && liveSession) {
      restoreLiveSessionVersion(liveSession.id, versionId);
    } else if (targetType === 'lesson' && lesson) {
      restoreLessonVersion(lesson.id, versionId);
    } else if (targetType === 'assignment' && assignment) {
      restoreAssignmentVersion(assignment.id, versionId);
    }
    setShowVersions(false);
  };

  const handleBack = () => {
    const fallback: LegacyRoute =
      targetType === 'lesson'
        ? { view: 'course', courseId, tab: 'ringkasan' }
        : targetType === 'assignment' && assignment
        ? { view: 'assignment', courseId, assignmentId: assignment.id }
        : { view: 'course', courseId, tab: 'jadwal' };
    goBack(fallback);
  };

  if (role !== 'dosen') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading) {
    return (
      <div className="max-w-5xl mx-auto px-6 py-8">
        <LoadingSkeleton variant="detail" label={t('builder.loading')} />
      </div>
    );
  }

  if (workspaceError && !course) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-10">
        <ErrorState
          title={t('builder.loadErrorTitle')}
          error={workspaceError}
          onRetry={refreshWorkspace}
        />
      </div>
    );
  }

  // Fallback if target not found
  if (!course || (!liveSession && !lesson && !assignment)) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-10">
        <NotFoundState
          title={t('builder.notFound.title')}
          description={t('builder.notFound.description')}
          actionLabel={t('builder.notFound.action')}
          onBack={() => goBack({ view: 'kelas' })}
        />
      </div>
    );
  }

  const targetBadgeLabel =
    targetType === 'lesson'
      ? t('builder.target.lesson')
      : targetType === 'assignment'
      ? t('builder.target.assignment')
      : t('builder.target.liveClass');

  const totalPoints = currentElements.reduce((sum, el) => sum + (el.points || 0), 0);
  const totalMinutes = currentElements.reduce(
    (sum, el) => sum + (el.plannedMinutes || 0),
    0
  );

  const filteredWidgets = BUILDER_WIDGETS.filter((w) => {
    const q = widgetQuery.trim().toLowerCase();
    if (!q) return true;
    const label = t(ELEMENT_TYPE_LABEL_KEYS[w.type]).toLowerCase();
    const shortLabel = t(ELEMENT_TYPE_SHORT_LABEL_KEYS[w.type]).toLowerCase();
    const desc = t(ELEMENT_TYPE_DESC_KEYS[w.type]).toLowerCase();
    return (
      label.includes(q) ||
      shortLabel.includes(q) ||
      desc.includes(q) ||
      w.label.toLowerCase().includes(q) ||
      w.shortLabel.toLowerCase().includes(q) ||
      w.description.toLowerCase().includes(q)
    );
  });

  const rows = groupElementsIntoRows(currentElements);

  const canvasWidthClass =
    viewport === 'mobile'
      ? 'w-[390px] max-w-full'
      : viewport === 'tablet'
      ? 'w-[720px] max-w-full'
      : 'w-full max-w-[920px]';

  const selectedBlockIssues = selectedElement
    ? prePublishReport.mustFix.filter((m) => m.elementId === selectedElement.id)
    : [];

  return (
    <div className="w-full max-w-[1640px] mx-auto px-4 sm:px-6 pb-5 pt-1">
      {/* Unified Finder-Inspired 3-Pane Visual Studio Frame */}
      <div className="bg-[var(--bg-surface)] rounded-[22px] border border-[var(--border-subtle)] shadow-[0_14px_38px_rgba(15,23,42,0.08)] overflow-hidden flex flex-col h-[calc(100vh-116px)] min-h-[620px]">
        {/* ============================================================
            TOP STUDIO TOOLBAR
           ============================================================ */}
        <header className="h-[54px] px-3.5 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
          {/* Left: Back + Target + Editable Title + Undo/Redo */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={handleBack}
              title={t('builder.toolbar.exitTitle')}
              className="w-8 h-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold whitespace-nowrap shrink-0">
              {targetBadgeLabel}
            </span>

            <input
              type="text"
              value={currentTitle}
              onChange={(e) => handleUpdateTitle(e.target.value)}
              aria-label={t('builder.toolbar.titleAria')}
              className="w-36 sm:w-52 lg:w-64 px-2 py-1 rounded-lg bg-transparent hover:bg-[var(--bg-surface)] focus:bg-[var(--bg-surface)] border border-transparent focus:border-[var(--border-strong)] text-[13.5px] font-bold text-[var(--text-ink)] tracking-tight truncate focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />

            <div className="h-5 w-px bg-[var(--border-subtle)]/80 mx-0.5 hidden md:block" />

            <div className="hidden md:flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title={t('builder.toolbar.undoTitle')}
                aria-label={t('builder.toolbar.undoAria')}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title={t('builder.toolbar.redoTitle')}
                aria-label={t('builder.toolbar.redoAria')}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Center: Responsive Viewport Switcher + Edit / Preview Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label={t('builder.viewport.groupAria')}
              className="hidden sm:inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-surface-3)]/90 border border-[var(--border-subtle)]"
            >
              {(
                [
                  { id: 'desktop', labelKey: 'builder.viewport.desktop', icon: Monitor },
                  { id: 'tablet', labelKey: 'builder.viewport.tablet', icon: Tablet },
                  { id: 'mobile', labelKey: 'builder.viewport.mobile', icon: Smartphone },
                ] as const
              ).map((vp) => {
                const Icon = vp.icon;
                const active = viewport === vp.id;
                const vpLabel = t(vp.labelKey);
                return (
                  <button
                    key={vp.id}
                    type="button"
                    onClick={() => setViewport(vp.id)}
                    title={vpLabel}
                    aria-label={vpLabel}
                    aria-pressed={active}
                    className={`relative w-7 h-7 rounded-[9px] flex items-center justify-center transition-colors ${
                      active
                        ? 'text-[var(--brand-text)]'
                        : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {active && (
                      <SlidingTabIndicator
                        layoutId="builder-viewport-pill"
                        className="bg-[var(--bg-surface)] rounded-[9px] shadow-xs"
                      />
                    )}
                    <Icon className="relative z-10 w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-surface-3)]/90 border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setPreviewMode(false)}
                className={`relative px-2.5 h-7 rounded-[9px] text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                  !previewMode
                    ? 'text-[var(--text-ink)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {!previewMode && (
                  <SlidingTabIndicator
                    layoutId="builder-mode-pill"
                    className="bg-[var(--bg-surface)] rounded-[9px] shadow-xs"
                  />
                )}
                <span className="relative z-10">{t('builder.mode.design')}</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode(true)}
                className={`relative inline-flex items-center gap-1 px-2.5 h-7 rounded-[9px] text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                  previewMode
                    ? 'text-white'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {previewMode && (
                  <SlidingTabIndicator
                    layoutId="builder-mode-pill"
                    className="bg-[var(--brand-action)] rounded-[9px] shadow-xs"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5" />
                  <span>{t('builder.mode.preview')}</span>
                </span>
              </button>
            </div>
          </div>

          {/* Right: Finder Panel Toggles + Checks + History + Save / Publish */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!previewMode && (
              <div className="hidden lg:flex items-center gap-0.5 mr-1">
                <button
                  type="button"
                  onClick={() => setShowLeftPanel((v) => !v)}
                  title={showLeftPanel ? t('builder.panel.hideElements') : t('builder.panel.showElements')}
                  aria-label={t('builder.panel.toggleElementsAria')}
                  aria-pressed={showLeftPanel}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                    showLeftPanel
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <PanelLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowRightPanel((v) => !v)}
                  title={showRightPanel ? t('builder.panel.hideInspector') : t('builder.panel.showInspector')}
                  aria-label={t('builder.panel.toggleInspectorAria')}
                  aria-pressed={showRightPanel}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                    showRightPanel
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <PanelRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <SaveStatus
              status={saveStatus}
              pendingCount={queuedChanges}
              onRetry={() => {
                void saveElements(
                  currentElements,
                  undefined,
                  pendingRequestIdRef.current ?? undefined
                );
              }}
              className="hidden sm:inline-flex"
            />

            <button
              type="button"
              onClick={() => setShowPrePublish(true)}
              title={t('builder.toolbar.checksTitle')}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                prePublishReport.mustFix.length > 0
                  ? 'border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]/70'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{t('builder.toolbar.checks')}</span>
              {prePublishReport.mustFix.length > 0 && (
                <span className="font-mono-tabular">{prePublishReport.mustFix.length}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowVersions(true)}
              title={t('files.version.history')}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11.5px] font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5" />
              <span className="hidden xl:inline font-mono-tabular">
                {versions.length}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSaveSnapshot}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-[var(--control-dark)] dark:bg-[var(--bg-surface-3)] dark:border dark:border-[var(--border-strong)] hover:bg-[var(--control-dark-hover)] dark:hover:bg-[var(--bg-surface-2)] text-[var(--on-control-dark)] text-[11.5px] font-semibold transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('common.save')}</span>
            </button>

            {targetType === 'live_class' && liveSession && (
              <button
                type="button"
                onClick={handlePublishLive}
                disabled={prePublishReport.mustFix.length > 0}
                title={
                  prePublishReport.mustFix.length > 0
                    ? t('builder.toolbar.publishBlockedTitle', { count: prePublishReport.mustFix.length })
                    : t('builder.toolbar.publishTitle')
                }
                aria-disabled={prePublishReport.mustFix.length > 0}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-[var(--semantic-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-[var(--on-success-solid)] text-[11.5px] font-semibold shadow-[0_6px_16px_rgba(34,197,94,0.28)] transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{t('builder.toolbar.publish')}</span>
              </button>
            )}
          </div>
        </header>

        {saveStatus !== 'saved' && (
          <div className="sm:hidden px-3.5 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between shrink-0">
            <SaveStatus
              status={saveStatus}
              pendingCount={queuedChanges}
              onRetry={() => {
                void saveElements(
                  currentElements,
                  undefined,
                  pendingRequestIdRef.current ?? undefined
                );
              }}
            />
          </div>
        )}

        {(isOffline || queuedChanges > 0 || saveStatus === 'offline') && (
          <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] shrink-0">
            <OfflineBanner
              visible={isOffline || saveStatus === 'offline' || queuedChanges > 0}
              queuedCount={queuedChanges}
              onRetrySync={() => {
                void saveElements(
                  currentElements,
                  undefined,
                  pendingRequestIdRef.current ?? undefined
                );
              }}
            />
          </div>
        )}

        {autosaveError && (
          <div
            role="alert"
            aria-live="assertive"
            className="px-3.5 py-2.5 border-b border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
          >
            <div className="flex items-center gap-2 text-[var(--semantic-danger)] font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('builder.autosave.failedBanner')}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--semantic-danger)]/40 bg-[var(--bg-surface)] text-[var(--text-ink)] font-semibold hover:bg-[var(--bg-surface-2)]"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                {t('builder.autosave.downloadBackup')}
              </button>
              <button
                type="button"
                onClick={() => {
                  void saveElements(
                    currentElements,
                    undefined,
                    pendingRequestIdRef.current ?? undefined
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] font-semibold"
              >
                {t('common.retry')}
              </button>
            </div>
          </div>
        )}

        {/* ============================================================
            3-PANE STUDIO WORKSPACE
           ============================================================ */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* ----------------------------------------------------------
              LEFT PANE: COLLAPSIBLE ELEMENTOR WIDGET PALETTE / TEMPLATES / OUTLINE
             ---------------------------------------------------------- */}
          <CollapsiblePane
            open={!previewMode && showLeftPanel}
            side="left"
            className="border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)]"
            innerClassName="w-[260px] h-full flex flex-col overflow-hidden"
          >
              {/* 3-Tab Switcher */}
              <div className="p-2.5 border-b border-[var(--border-subtle)] shrink-0">
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[var(--border-subtle)]/60">
                  {(
                    [
                      { id: 'elements', labelKey: 'builder.leftTab.elements', icon: LayoutGrid },
                      { id: 'templates', labelKey: 'builder.leftTab.templates', icon: LayoutTemplate },
                      { id: 'outline', labelKey: 'builder.leftTab.outline', icon: Layers },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = leftTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setLeftTab(tab.id)}
                        className={`relative flex items-center justify-center gap-1 py-1.5 rounded-[9px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'text-[var(--text-ink)]'
                            : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        {active && (
                          <SlidingTabIndicator
                            layoutId="builder-left-tab"
                            className="bg-[var(--bg-surface)] rounded-[9px] shadow-xs"
                          />
                        )}
                        <span className="relative z-10 inline-flex items-center gap-1">
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{t(tab.labelKey)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* TAB 1: DRAGGABLE ELEMENTS PALETTE */}
              {leftTab === 'elements' && (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="px-2.5 pt-2.5 pb-2 shrink-0">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={widgetQuery}
                        onChange={(e) => setWidgetQuery(e.target.value)}
                        placeholder={t('builder.palette.searchPlaceholder')}
                        className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                      />
                      {widgetQuery && (
                        <button
                          type="button"
                          onClick={() => setWidgetQuery('')}
                          aria-label={t('builder.palette.clearSearchAria')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-4">
                    {WIDGET_CATEGORIES.map((cat) => {
                      const items = filteredWidgets.filter((w) => w.category === cat.id);
                      if (items.length === 0) return null;
                      return (
                        <div key={cat.id} className="space-y-2">
                          <p className="px-1 text-[11px] font-semibold text-[var(--text-ink-3)]">
                            {t(WIDGET_CATEGORY_LABEL_KEYS[cat.id])}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            {items.map((w) => {
                              const Icon = getWidgetIcon(w.type);
                              const widgetLabel = t(ELEMENT_TYPE_LABEL_KEYS[w.type]);
                              return (
                                <button
                                  key={w.type}
                                  type="button"
                                  draggable
                                  onDragStart={(e) => handleStartDragNew(e, w.type)}
                                  onDragEnd={handleDragEnd}
                                  onClick={() => insertNewElement(w.type)}
                                  title={t('builder.palette.widgetTitle', { label: widgetLabel })}
                                  className="group p-2.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/60 hover:bg-[var(--brand-tint)]/40 shadow-[var(--tile-shadow)] flex flex-col items-center justify-center text-center gap-1.5 cursor-grab active:cursor-grabbing transition-all"
                                >
                                  <span className="w-8 h-8 rounded-xl bg-[var(--bg-canvas)] group-hover:bg-[var(--brand-tint)]/80 text-[var(--text-ink-2)] group-hover:text-[var(--brand-text)] flex items-center justify-center transition-colors">
                                    <Icon className="w-4 h-4" />
                                  </span>
                                  <span className="text-[11px] font-semibold text-[var(--text-ink-2)] group-hover:text-[var(--text-ink)] leading-tight line-clamp-1">
                                    {t(ELEMENT_TYPE_SHORT_LABEL_KEYS[w.type])}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    <div className="pt-2 border-t border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={() => setShowImport(true)}
                        className="w-full py-2 px-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--brand-tint)]/50 hover:border-[var(--brand-action)]/50 text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)] flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <FileUp className="w-3.5 h-3.5" />
                        <span>{t('builder.palette.importNotes')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: STARTER TEMPLATES */}
              {leftTab === 'templates' && (
                <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
                  {BUILDER_TEMPLATES.map((tpl) => {
                    const previewBlocks = tpl.build();
                    const tplKeys = TEMPLATE_KEYS[tpl.id];
                    const tplPoints = previewBlocks.reduce((s, b) => s + (b.points || 0), 0);
                    return (
                      <div
                        key={tpl.id}
                        className="p-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 transition-colors space-y-2.5"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[var(--text-ink)] truncate">
                              {tplKeys ? t(tplKeys.name) : tpl.name}
                            </p>
                            {tpl.hasTwoCol && (
                              <span className="text-[10px] font-semibold text-[var(--brand-text)] shrink-0">
                                {t('builder.layout.twoColShort')}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--text-ink-3)] leading-snug">
                            {tplKeys ? t(tplKeys.tagline) : tpl.tagline}
                          </p>
                          <p className="text-[10.5px] font-mono-tabular text-[var(--text-ink-3)]">
                            {t('builder.blockCount', { count: previewBlocks.length })} ·{' '}
                            {t('activity.pointsShort', { count: tplPoints })}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyTemplate(tpl.id, 'append')}
                            className="py-1.5 px-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] text-[11px] font-semibold text-[var(--text-ink-2)] transition-colors"
                          >
                            {t('builder.template.append')}
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplate(tpl.id, 'replace')}
                            className="py-1.5 px-2 rounded-xl bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-[11px] font-semibold text-white transition-colors"
                          >
                            {t('builder.template.replace')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* TAB 3: ELEMENTOR OUTLINE NAVIGATOR */}
              {leftTab === 'outline' && (
                <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
                  {currentElements.length === 0 ? (
                    <p className="text-xs text-[var(--text-ink-3)] text-center py-8">
                      {t('builder.outline.empty')}
                    </p>
                  ) : (
                    currentElements.map((el, idx) => {
                      const Icon = getWidgetIcon(el.type);
                      const active = el.id === selectedId;
                      return (
                        <div
                          key={el.id}
                          draggable
                          onDragStart={(e) => handleStartDragExisting(e, el.id)}
                          onDragEnd={handleDragEnd}
                          onDragOver={(e) => handleBlockDragOver(e, el.id)}
                          onDrop={(e) => handleBlockDrop(e, el.id)}
                          onClick={() => {
                            setSelectedId(el.id);
                            setShowRightPanel(true);
                          }}
                          className={`group flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                              : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)]'
                          }`}
                        >
                          <GripVertical className="w-3.5 h-3.5 text-[var(--border-strong)] shrink-0 cursor-grab" />
                          <span className="font-mono-tabular text-[10.5px] text-[var(--text-ink-3)] shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                          <span className="flex-1 truncate">{el.title}</span>
                          {el.layoutWidth === 'half' && (
                            <span className="text-[10px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                              1/2
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeElement(el.id);
                            }}
                            aria-label={t('builder.block.removeAria')}
                            className="opacity-0 group-hover:opacity-100 text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] transition-opacity"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
          </CollapsiblePane>

          {/* ----------------------------------------------------------
              CENTER PANE: INTERACTIVE WYSIWYG DRAG-AND-DROP CANVAS
             ---------------------------------------------------------- */}
          <div
            onClick={() => {
              if (!previewMode) setSelectedId(null);
            }}
            className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-7 py-6 bg-[var(--bg-canvas)] relative"
            style={{
              backgroundImage:
                'radial-gradient(rgba(148, 163, 184, 0.28) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            {/* Device Viewport Indicator (Tablet / Mobile) */}
            {viewport !== 'desktop' && (
              <div className="mb-3 flex justify-center">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-medium text-[var(--text-ink-3)]">
                  {viewport === 'mobile' ? (
                    <>
                      <Smartphone className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      {t('builder.viewport.mobileBanner')}
                    </>
                  ) : (
                    <>
                      <Tablet className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      {t('builder.viewport.tabletBanner')}
                    </>
                  )}
                </span>
              </div>
            )}

            {/* Responsive Student Canvas Sheet */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`mx-auto transition-[width,max-width] duration-200 ease-out bg-[var(--bg-surface)] rounded-[24px] shadow-[0_14px_38px_rgba(15,23,42,0.07)] border border-[var(--border-subtle)] overflow-hidden ${canvasWidthClass}`}
            >
              {/* Canvas Document Header */}
              <div className="px-6 py-5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 bg-gradient-to-b from-[var(--bg-surface)] to-[var(--bg-surface-2)]/60">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[var(--brand-text)]">
                    {course.code} · {targetBadgeLabel}
                    {lesson ? ` · ${t('builder.canvas.week', { week: lesson.week })}` : ''}
                    {assignment
                      ? ` · ${
                          ASSIGNMENT_CATEGORY_LABEL_KEYS[assignment.category]
                            ? t(ASSIGNMENT_CATEGORY_LABEL_KEYS[assignment.category])
                            : assignment.category
                        }`
                      : ''}
                  </p>
                  <h2 className="text-lg sm:text-xl font-bold text-[var(--text-ink)] tracking-tight truncate mt-0.5">
                    {currentTitle}
                  </h2>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                  <span>{t('builder.blockCount', { count: currentElements.length })}</span>
                  {totalPoints > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--brand-text)] font-semibold">
                        {t('activity.pointsShort', { count: totalPoints })}
                      </span>
                    </>
                  )}
                  {totalMinutes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{t('activity.minutesApprox', { count: totalMinutes })}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Canvas Blocks Surface */}
              <div className="p-5 sm:p-6 space-y-4">
                {currentElements.length === 0 ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setBottomDropActive(true);
                    }}
                    onDragLeave={() => setBottomDropActive(false)}
                    onDrop={handleBottomDrop}
                    className={`rounded-2xl border-2 border-dashed p-10 text-center space-y-4 transition-colors ${
                      bottomDropActive
                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] mx-auto flex items-center justify-center">
                      <LayoutGrid className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-[var(--text-ink)]">
                        {t('builder.canvas.emptyTitle')}
                      </p>
                      <p className="text-xs text-[var(--text-ink-3)]">
                        {t('builder.canvas.emptyDescription')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => insertNewElement('text')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {t('builder.canvas.addTextBlock')}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTemplate('tpl-interactive-lesson', 'replace')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
                      >
                        <LayoutTemplate className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                        {t('builder.template.interactiveLesson.name')}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTemplate('tpl-quick-quiz', 'replace')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
                      >
                        <ListChecks className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                        {t('builder.canvas.quickQuiz')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {rows.map((row) => (
                      <motion.div
                        key={row.id}
                        layout="position"
                        transition={reducedMotion ? { duration: 0.01 } : PANE_SPRING}
                        className={
                          row.isTwoCol && viewport !== 'mobile'
                            ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch'
                            : 'grid grid-cols-1 gap-4'
                        }
                      >
                        {row.items.map(({ element, index }) => {
                          const isSelected = !previewMode && selectedId === element.id;
                          const isDropHere = dropTarget?.targetId === element.id;
                          const dropPos = isDropHere ? dropTarget?.position : null;
                          const hasBlocker = prePublishReport.mustFix.some(
                            (m) => m.elementId === element.id
                          );

                          return (
                            <div
                              key={element.id}
                              draggable={!previewMode}
                              onDragStart={(e) => handleStartDragExisting(e, element.id)}
                              onDragEnd={handleDragEnd}
                              onDragOver={(e) => {
                                if (!previewMode) handleBlockDragOver(e, element.id);
                              }}
                              onDrop={(e) => {
                                if (!previewMode) handleBlockDrop(e, element.id);
                              }}
                              onClick={() => {
                                if (!previewMode) {
                                  setSelectedId(element.id);
                                }
                              }}
                              className={`group/block relative rounded-2xl transition-all ${
                                !previewMode
                                  ? isSelected
                                    ? 'ring-2 ring-[var(--brand-action)] shadow-[0_10px_28px_rgba(37,99,235,0.12)]'
                                    : 'hover:ring-2 hover:ring-[var(--brand-action)]/35'
                                  : ''
                              }`}
                            >
                              {/* Glowing Cobalt Drop Indicators (Before / After / Left / Right 2-Col) */}
                              {dropPos === 'before' && (
                                <div className="pointer-events-none absolute -top-2.5 left-0 right-0 z-30 flex items-center">
                                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-action)]" />
                                  <span className="flex-1 h-[3px] bg-[var(--brand-action)] rounded-full" />
                                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-action)]" />
                                </div>
                              )}
                              {dropPos === 'after' && (
                                <div className="pointer-events-none absolute -bottom-2.5 left-0 right-0 z-30 flex items-center">
                                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-action)]" />
                                  <span className="flex-1 h-[3px] bg-[var(--brand-action)] rounded-full" />
                                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-action)]" />
                                </div>
                              )}
                              {dropPos === 'left' && (
                                <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 z-30 rounded-l-2xl bg-[var(--brand-action)]/12 border-2 border-dashed border-[var(--brand-action)] flex items-center justify-center">
                                  <span className="px-2.5 py-1 rounded-full bg-[var(--brand-action)] text-white text-[11px] font-semibold shadow-sm">
                                    {t('builder.drop.left')}
                                  </span>
                                </div>
                              )}
                              {dropPos === 'right' && (
                                <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 z-30 rounded-r-2xl bg-[var(--brand-action)]/12 border-2 border-dashed border-[var(--brand-action)] flex items-center justify-center">
                                  <span className="px-2.5 py-1 rounded-full bg-[var(--brand-action)] text-white text-[11px] font-semibold shadow-sm">
                                    {t('builder.drop.right')}
                                  </span>
                                </div>
                              )}

                              {/* Floating Elementor-Style Top Action Pill (Edit mode only) */}
                              {!previewMode && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className={`absolute -top-3 right-3 z-20 inline-flex items-center gap-0.5 px-1.5 py-1 rounded-full shadow-md transition-opacity ${
                                    isSelected
                                      ? 'opacity-100 bg-[var(--brand-action)] text-white'
                                      : 'opacity-0 group-hover/block:opacity-100 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]'
                                  }`}
                                >
                                  <span
                                    title={t('builder.block.dragTitle')}
                                    className="w-6 h-6 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleElementWidth(element.id)}
                                    title={
                                      element.layoutWidth === 'half'
                                        ? t('builder.block.expandFullWidth')
                                        : t('builder.block.makeHalfWidth')
                                    }
                                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                                      isSelected
                                        ? 'hover:bg-white/20'
                                        : 'hover:bg-[var(--bg-surface-3)] hover:text-[var(--brand-text)]'
                                    }`}
                                  >
                                    {element.layoutWidth === 'half' ? (
                                      <RectangleHorizontal className="w-3.5 h-3.5" />
                                    ) : (
                                      <Columns2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveElementByDelta(element.id, -1)}
                                    disabled={index === 0}
                                    title={t('builder.block.moveUp')}
                                    className={`w-6 h-6 rounded-full flex items-center justify-center disabled:opacity-35 ${
                                      isSelected ? 'hover:bg-white/20' : 'hover:bg-[var(--bg-surface-3)]'
                                    }`}
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveElementByDelta(element.id, 1)}
                                    disabled={index === currentElements.length - 1}
                                    title={t('builder.block.moveDown')}
                                    className={`w-6 h-6 rounded-full flex items-center justify-center disabled:opacity-35 ${
                                      isSelected ? 'hover:bg-white/20' : 'hover:bg-[var(--bg-surface-3)]'
                                    }`}
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => duplicateElement(element.id)}
                                    title={t('builder.block.duplicateShortcut')}
                                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                      isSelected ? 'hover:bg-white/20' : 'hover:bg-[var(--bg-surface-3)]'
                                    }`}
                                  >
                                    <Copy className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedId(element.id);
                                      setShowRightPanel(true);
                                    }}
                                    title={t('builder.block.editInInspector')}
                                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                      isSelected ? 'hover:bg-white/20' : 'hover:bg-[var(--bg-surface-3)]'
                                    }`}
                                  >
                                    <SlidersHorizontal className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeElement(element.id)}
                                    title={t('builder.block.delete')}
                                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                      isSelected
                                        ? 'hover:bg-[var(--semantic-danger-solid)]'
                                        : 'hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)]'
                                    }`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}

                              {/* Blocker Flag if Pre-Publish Issue */}
                              {!previewMode && hasBlocker && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedId(element.id);
                                    setShowRightPanel(true);
                                    setInspectorTab('grading');
                                  }}
                                  className="absolute -top-2.5 left-3 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-[var(--semantic-danger)] text-[10px] font-semibold"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  {t('builder.block.needsFix')}
                                </button>
                              )}

                              {/* Inline Quick-Edit Bar when Selected in Design Mode */}
                              {isSelected && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-4 pt-3 pb-2 bg-[var(--brand-tint-soft)] border-b border-[var(--brand-action)]/25/80 rounded-t-2xl grid grid-cols-1 sm:grid-cols-2 gap-2"
                                >
                                  <input
                                    type="text"
                                    value={element.title}
                                    onChange={(e) =>
                                      updateSelectedElement({ title: e.target.value })
                                    }
                                    placeholder={t('builder.inline.titlePlaceholder')}
                                    aria-label={t('builder.inline.titleAria')}
                                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--brand-action)]/25/80 text-xs font-semibold text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                                  />
                                  <input
                                    type="text"
                                    value={element.instruction}
                                    onChange={(e) =>
                                      updateSelectedElement({ instruction: e.target.value })
                                    }
                                    placeholder={t('builder.inline.instructionPlaceholder')}
                                    aria-label={t('builder.inline.instructionAria')}
                                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--brand-action)]/25/80 text-xs text-[var(--text-ink-2)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                                  />
                                </div>
                              )}

                              {/* Live WYSIWYG Element Renderer */}
                              <div className={isSelected ? '[&>div]:border-0 [&>div]:rounded-t-none' : ''}>
                                <ActivityElementRenderer
                                  element={element}
                                  index={index}
                                  value={previewAnswers[element.id]}
                                  onChange={(val) =>
                                    setPreviewAnswers((prev) => ({
                                      ...prev,
                                      [element.id]: val,
                                    }))
                                  }
                                  readOnly={!previewMode}
                                  builderSelected={false}
                                />
                              </div>
                            </div>
                          );
                        })}

                        {/* Helpful Empty Right-Column Slot when a single Half-Width block sits alone */}
                        {!previewMode &&
                          row.isTwoCol &&
                          row.items.length === 1 &&
                          viewport !== 'mobile' && (
                            <div
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDropTarget({
                                  targetId: row.items[0].element.id,
                                  position: 'right',
                                });
                              }}
                              onDrop={(e) => handleBlockDrop(e, row.items[0].element.id)}
                              className="rounded-2xl border-2 border-dashed border-[var(--border-subtle)] hover:border-[var(--brand-action)]/60 bg-[var(--bg-surface-2)] hover:bg-[var(--brand-tint)]/40 p-6 flex flex-col items-center justify-center text-center gap-2 transition-colors min-h-[140px]"
                            >
                              <Columns2 className="w-5 h-5 text-[var(--border-strong)]" />
                              <p className="text-xs font-semibold text-[var(--text-ink-3)]">
                                {t('builder.slot.secondColTitle')}
                              </p>
                              <p className="text-[11px] text-[var(--text-ink-3)]">
                                {t('builder.slot.secondColHint')}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  insertNewElement(
                                    'short_answer',
                                    row.items[0].index + 1,
                                    'half'
                                  )
                                }
                                className="mt-1 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[11px] font-semibold text-[var(--brand-text)] transition-colors"
                              >
                                {t('builder.slot.addPairedBlock')}
                              </button>
                            </div>
                          )}
                      </motion.div>
                    ))}

                    {/* Bottom Drop Pad (Edit Mode) */}
                    {!previewMode && (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropTarget(null);
                          setBottomDropActive(true);
                        }}
                        onDragLeave={() => setBottomDropActive(false)}
                        onDrop={handleBottomDrop}
                        className={`rounded-2xl border-2 border-dashed py-5 px-4 text-center transition-all ${
                          bottomDropActive
                            ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                            : isDragging
                            ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint-soft)] text-[var(--text-ink-3)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-ink-3)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <p className="text-xs font-medium">
                          {bottomDropActive
                            ? t('builder.drop.releaseHere')
                            : t('builder.drop.bottomHint')}
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* ----------------------------------------------------------
              RIGHT PANE: COLLAPSIBLE CONTEXTUAL INSPECTOR
             ---------------------------------------------------------- */}
          <CollapsiblePane
            open={!previewMode && showRightPanel}
            side="right"
            className="border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            innerClassName="w-[312px] h-full flex flex-col overflow-hidden"
          >
              {selectedElement ? (
                <>
                  {/* Selected Block Header */}
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                        {React.createElement(getWidgetIcon(selectedElement.type), {
                          className: 'w-3.5 h-3.5',
                        })}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-ink)] truncate">
                          {t(ELEMENT_TYPE_LABEL_KEYS[selectedElement.type])}
                        </p>
                        <p className="text-[10.5px] text-[var(--text-ink-3)] truncate">
                          {t('builder.inspector.subtitle')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => duplicateElement(selectedElement.id)}
                        title={t('builder.block.duplicate')}
                        className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeElement(selectedElement.id)}
                        title={t('builder.block.delete')}
                        className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        title={t('builder.inspector.showPageSettings')}
                        className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Inspector Tabs */}
                  <div className="px-3 py-2 border-b border-[var(--border-subtle)] shrink-0">
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[var(--bg-surface-3)]">
                      {(
                        [
                          { id: 'content', labelKey: 'builder.inspector.tabContent' },
                          { id: 'layout', labelKey: 'builder.inspector.tabLayout' },
                          { id: 'grading', labelKey: 'builder.inspector.tabGrading' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setInspectorTab(tab.id)}
                          className={`relative py-1.5 rounded-[9px] text-[11px] font-semibold transition-colors ${
                            inspectorTab === tab.id
                              ? 'text-[var(--text-ink)]'
                              : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                          }`}
                        >
                          {inspectorTab === tab.id && (
                            <SlidingTabIndicator
                              layoutId="builder-inspector-tab"
                              className="bg-[var(--bg-surface)] rounded-[9px] shadow-xs"
                            />
                          )}
                          <span className="relative z-10">
                            {t(tab.labelKey)}
                            {tab.id === 'grading' && selectedBlockIssues.length > 0 && (
                              <span className="ml-1 text-[var(--semantic-danger)]">
                                ({selectedBlockIssues.length})
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Inspector Body */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                    {/* CONTENT TAB */}
                    {inspectorTab === 'content' && (
                      <>
                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.field.title')}
                          </label>
                          <input
                            value={selectedElement.title}
                            onChange={(e) =>
                              updateSelectedElement({ title: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.field.instruction')}
                          </label>
                          <textarea
                            rows={2}
                            value={selectedElement.instruction}
                            onChange={(e) =>
                              updateSelectedElement({ instruction: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                          />
                        </div>

                        <div className="p-3 rounded-2xl bg-[var(--bg-canvas)] space-y-2">
                          <label className="inline-flex items-center gap-2 font-semibold text-[var(--text-ink-2)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedElement.showGerman}
                              onChange={(e) =>
                                updateSelectedElement(
                                  { showGerman: e.target.checked },
                                  true
                                )
                              }
                              className="rounded text-[var(--brand-text)]"
                            />
                            {t('builder.field.showGerman')}
                          </label>
                          {selectedElement.showGerman && (
                            <input
                              value={selectedElement.instructionDe}
                              onChange={(e) =>
                                updateSelectedElement({
                                  instructionDe: e.target.value,
                                })
                              }
                              placeholder={t('builder.field.germanPlaceholder')}
                              className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                            />
                          )}
                          <input
                            value={selectedElement.instructionId ?? ''}
                            onChange={(e) => updateSelectedElement({ instructionId: e.target.value })}
                            placeholder={t('builder.field.subtitlePlaceholder')}
                            aria-label={t('builder.field.subtitleAria')}
                            className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                          />
                          <label className="inline-flex items-center gap-2 font-semibold text-[var(--text-ink-2)] cursor-pointer">
                            <input type="checkbox" checked={selectedElement.showIndonesianSubtitle !== false} onChange={(e) => {
                              const enabled = e.target.checked;
                              commitElements(currentElements.map((element) => ({ ...element, showIndonesianSubtitle: enabled })));
                            }} />
                            {t('builder.field.showSubtitlesAll')}
                          </label>
                        </div>

                        {/* Type-Specific Content Editors */}
                        {selectedElement.type === 'text' && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              {t('builder.field.bodyContent')}
                            </label>
                            <textarea
                              rows={5}
                              value={selectedElement.bodyText ?? ''}
                              onChange={(e) =>
                                updateSelectedElement({ bodyText: e.target.value })
                              }
                              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs leading-relaxed"
                            />
                          </div>
                        )}

                        {selectedElement.type === 'passage' && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              {t('builder.field.readingPassage')}
                            </label>
                            <textarea
                              rows={6}
                              value={selectedElement.passageText ?? ''}
                              onChange={(e) =>
                                updateSelectedElement({ passageText: e.target.value })
                              }
                              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs leading-relaxed"
                            />
                          </div>
                        )}

                        {selectedElement.type === 'link_file' && (
                          <div className="space-y-2.5">
                            <div>
                              <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                                {t('builder.field.buttonLabel')}
                              </label>
                              <input
                                value={selectedElement.linkLabel ?? ''}
                                onChange={(e) =>
                                  updateSelectedElement({ linkLabel: e.target.value })
                                }
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                                {t('builder.field.url')}
                              </label>
                              <input
                                value={selectedElement.linkUrl ?? ''}
                                onChange={(e) =>
                                  updateSelectedElement({ linkUrl: e.target.value })
                                }
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                              />
                            </div>
                          </div>
                        )}

                        {(selectedElement.type === 'image' ||
                          selectedElement.type === 'audio' ||
                          selectedElement.type === 'video') && (
                          <div className="space-y-3 p-3 rounded-2xl bg-[var(--bg-canvas)]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text-ink-2)] capitalize">
                                {t('builder.media.assetHeading', {
                                  type: t(ELEMENT_TYPE_LABEL_KEYS[selectedElement.type]),
                                })}
                              </span>
                              <button
                                type="button"
                                onClick={() => mediaInputRef.current?.click()}
                                className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)]"
                              >
                                {t('builder.media.uploadBtn')}
                              </button>
                              <input
                                ref={mediaInputRef}
                                type="file"
                                accept={
                                  selectedElement.type === 'image'
                                    ? 'image/*'
                                    : selectedElement.type === 'audio'
                                    ? 'audio/*'
                                    : 'video/*'
                                }
                                className="hidden"
                                onChange={(e) =>
                                  handleMediaFileUpload(e.target.files?.[0])
                                }
                              />
                            </div>
                            <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] truncate">
                              {selectedElement.mediaName ?? t('builder.media.noFile')}
                            </p>
                            {uploadProgress !== null && (
                              <div className="space-y-1" role="progressbar" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
                                <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-2)] font-medium">
                                  <span className="truncate">{uploadFileName ?? t('builder.media.uploading')}</span>
                                  <span className="font-mono-tabular shrink-0">{uploadProgress}%</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                                  <div
                                    className="h-full bg-[var(--brand-action)] transition-all duration-200"
                                    style={{ width: `${uploadProgress}%` }}
                                  />
                                </div>
                              </div>
                            )}
                            {uploadError && (
                              <div
                                role="alert"
                                className="p-2.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 text-[11px] text-[var(--semantic-danger)] flex items-start gap-2"
                              >
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                                <span>{uploadError}</span>
                              </div>
                            )}
                            {selectedElement.type === 'image' && (
                              <div>
                                <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                                  {t('builder.media.altTextRequired')}
                                </label>
                                <input
                                  value={selectedElement.altText ?? ''}
                                  onChange={(e) =>
                                    updateSelectedElement({ altText: e.target.value })
                                  }
                                  placeholder={t('builder.media.altTextPlaceholder')}
                                  className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {selectedElement.type === 'mcq' && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[var(--text-ink-2)]">
                                {t('builder.mcq.optionsHeading')}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSelectedElement(
                                    {
                                      options: [
                                        ...(selectedElement.options ?? []),
                                        `Option ${(selectedElement.options?.length ?? 0) + 1}`,
                                      ],
                                    },
                                    true
                                  )
                                }
                                className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                              >
                                {t('builder.mcq.addOption')}
                              </button>
                            </div>
                            {(selectedElement.options ?? []).map((opt, idx) => (
                              <div key={idx} className="flex items-center gap-1.5">
                                <input
                                  type="radio"
                                  name={`mcq-key-${selectedElement.id}`}
                                  checked={selectedElement.correctOptionIndex === idx}
                                  onChange={() =>
                                    updateSelectedElement(
                                      { correctOptionIndex: idx },
                                      true
                                    )
                                  }
                                  title={t('builder.mcq.markCorrect')}
                                  className="text-[var(--brand-text)]"
                                />
                                <input
                                  value={opt}
                                  onChange={(e) => {
                                    const copy = [...(selectedElement.options ?? [])];
                                    copy[idx] = e.target.value;
                                    updateSelectedElement({ options: copy });
                                  }}
                                  className="flex-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs"
                                />
                                {(selectedElement.options?.length ?? 0) > 2 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const copy = (selectedElement.options ?? []).filter(
                                        (_, i) => i !== idx
                                      );
                                      updateSelectedElement(
                                        {
                                          options: copy,
                                          correctOptionIndex: Math.min(
                                            selectedElement.correctOptionIndex ?? 0,
                                            copy.length - 1
                                          ),
                                        },
                                        true
                                      );
                                    }}
                                    className="text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {selectedElement.type === 'short_answer' && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              {t('builder.field.referenceAnswerKey')}
                            </label>
                            <textarea
                              rows={3}
                              value={selectedElement.answerKeyText ?? ''}
                              onChange={(e) =>
                                updateSelectedElement({
                                  answerKeyText: e.target.value,
                                })
                              }
                              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                            />
                          </div>
                        )}

                        {selectedElement.type === 'gap_fill' && (
                          <div className="space-y-2.5">
                            <div>
                              <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                                {t('builder.gapFill.sentenceLabel')}
                              </label>
                              <textarea
                                rows={3}
                                value={selectedElement.gapTemplate ?? ''}
                                onChange={(e) =>
                                  updateSelectedElement({
                                    gapTemplate: e.target.value,
                                  })
                                }
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                                {t('builder.gapFill.answersLabel')}
                              </label>
                              <input
                                value={(selectedElement.gapAnswers ?? []).join(', ')}
                                onChange={(e) =>
                                  updateSelectedElement({
                                    gapAnswers: e.target.value
                                      .split(',')
                                      .map((s) => s.trim()),
                                  })
                                }
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                              />
                            </div>
                          </div>
                        )}

                        {selectedElement.type === 'sort_list' && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              {t('builder.sortList.orderLabel')}
                            </label>
                            <textarea
                              rows={4}
                              value={(selectedElement.sortItems ?? []).join('\n')}
                              onChange={(e) =>
                                updateSelectedElement({
                                  sortItems: e.target.value
                                    .split('\n')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                            />
                          </div>
                        )}

                        {selectedElement.type === 'pair_match' && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[var(--text-ink-2)]">
                                {t('builder.pairMatch.heading')}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSelectedElement(
                                    {
                                      pairs: [
                                        ...(selectedElement.pairs ?? []),
                                        { left: 'Term', right: 'Definition' },
                                      ],
                                    },
                                    true
                                  )
                                }
                                className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                              >
                                {t('builder.pairMatch.addPair')}
                              </button>
                            </div>
                            {(selectedElement.pairs ?? []).map((pair, idx) => (
                              <div
                                key={idx}
                                className="p-2 rounded-xl bg-[var(--bg-canvas)] space-y-1.5"
                              >
                                <input
                                  value={pair.left}
                                  onChange={(e) => {
                                    const copy = [...(selectedElement.pairs ?? [])];
                                    copy[idx] = { ...copy[idx], left: e.target.value };
                                    updateSelectedElement({ pairs: copy });
                                  }}
                                  placeholder={t('builder.pairMatch.leftPlaceholder')}
                                  className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium"
                                />
                                <input
                                  value={pair.right}
                                  onChange={(e) => {
                                    const copy = [...(selectedElement.pairs ?? [])];
                                    copy[idx] = { ...copy[idx], right: e.target.value };
                                    updateSelectedElement({ pairs: copy });
                                  }}
                                  placeholder={t('builder.pairMatch.rightPlaceholder')}
                                  className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        )}

                        {selectedElement.type === 'writing' && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              {t('builder.field.minWordCount')}
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={selectedElement.minWords ?? 50}
                              onChange={(e) =>
                                updateSelectedElement({
                                  minWords: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-28 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
                            />
                          </div>
                        )}

                        {selectedElement.type === 'explainer' && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[var(--text-ink-2)]">
                                {t('builder.explainer.heading')}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSelectedElement(
                                    {
                                      explainerSteps: [
                                        ...(selectedElement.explainerSteps ?? []),
                                        {
                                          heading: `Step ${(selectedElement.explainerSteps?.length ?? 0) + 1}`,
                                          detail: 'Explain this step clearly.',
                                        },
                                      ],
                                    },
                                    true
                                  )
                                }
                                className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                              >
                                {t('builder.explainer.addStep')}
                              </button>
                            </div>
                            {(selectedElement.explainerSteps ?? []).map((st, idx) => (
                              <div
                                key={idx}
                                className="p-2.5 rounded-xl bg-[var(--bg-canvas)] space-y-1.5"
                              >
                                <input
                                  value={st.heading}
                                  onChange={(e) => {
                                    const copy = [
                                      ...(selectedElement.explainerSteps ?? []),
                                    ];
                                    copy[idx] = { ...copy[idx], heading: e.target.value };
                                    updateSelectedElement({ explainerSteps: copy });
                                  }}
                                  className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold"
                                />
                                <textarea
                                  rows={2}
                                  value={st.detail}
                                  onChange={(e) => {
                                    const copy = [
                                      ...(selectedElement.explainerSteps ?? []),
                                    ];
                                    copy[idx] = { ...copy[idx], detail: e.target.value };
                                    updateSelectedElement({ explainerSteps: copy });
                                  }}
                                  className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}

                    {/* LAYOUT TAB */}
                    {inspectorTab === 'layout' && (
                      <>
                        <div className="space-y-2">
                          <label className="block font-semibold text-[var(--text-ink-2)]">
                            {t('builder.layout.columnWidth')}
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedElement({ layoutWidth: 'full' }, true)
                              }
                              className={`p-3 rounded-2xl border text-left space-y-1.5 transition-all ${
                                (selectedElement.layoutWidth ?? 'full') === 'full'
                                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                              }`}
                            >
                              <RectangleHorizontal className="w-4 h-4" />
                              <p className="font-semibold text-[11.5px]">{t('builder.layout.fullWidth')}</p>
                              <p className="text-[10px] opacity-75">{t('builder.layout.oneColHint')}</p>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedElement({ layoutWidth: 'half' }, true)
                              }
                              className={`p-3 rounded-2xl border text-left space-y-1.5 transition-all ${
                                selectedElement.layoutWidth === 'half'
                                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                              }`}
                            >
                              <Columns2 className="w-4 h-4" />
                              <p className="font-semibold text-[11.5px]">{t('builder.layout.halfWidth')}</p>
                              <p className="text-[10px] opacity-75">{t('builder.layout.twoColHint')}</p>
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.layout.pacingLabel')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={selectedElement.plannedMinutes ?? 0}
                            onChange={(e) =>
                              updateSelectedElement({
                                plannedMinutes: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-28 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
                          />
                          <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
                            {t('builder.layout.pacingHint')}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                          <p className="font-semibold text-[var(--text-ink-2)]">{t('builder.layout.position')}</p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => moveElementByDelta(selectedElement.id, -1)}
                              className="py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                              {t('builder.block.moveUp')}
                            </button>
                            <button
                              type="button"
                              onClick={() => moveElementByDelta(selectedElement.id, 1)}
                              className="py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                              {t('builder.block.moveDown')}
                            </button>
                          </div>
                        </div>
                      </>
                    )}

                    {/* GRADING TAB */}
                    {inspectorTab === 'grading' && (
                      <>
                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.grading.pointsValue')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={selectedElement.points}
                            onChange={(e) =>
                              updateSelectedElement({
                                points: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-28 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.grading.explanationLabel')}
                          </label>
                          <textarea
                            rows={4}
                            value={selectedElement.explanation ?? ''}
                            onChange={(e) =>
                              updateSelectedElement({ explanation: e.target.value })
                            }
                            placeholder={t('builder.grading.explanationPlaceholder')}
                            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs leading-relaxed"
                          />
                        </div>

                        {selectedBlockIssues.length > 0 && (
                          <div className="p-3 rounded-2xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 space-y-1.5">
                            <p className="font-semibold text-[var(--semantic-danger)] flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {t('builder.grading.blockersHeading')}
                            </p>
                            {selectedBlockIssues.map((issue, idx) => (
                              <p key={idx} className="text-[11px] text-[var(--semantic-danger)]">
                                {issue.issue}
                              </p>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              ) : (
                /* PAGE SETTINGS (WHEN NO BLOCK IS SELECTED) */
                <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
                  <div className="pb-3 border-b border-[var(--border-subtle)]">
                    <p className="text-xs font-bold text-[var(--text-ink)]">
                      {t('builder.pageSettings.title', { target: targetBadgeLabel })}
                    </p>
                    <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                      {t('builder.pageSettings.subtitle')}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                      <p className="text-[10px] text-[var(--text-ink-3)]">{t('builder.pageSettings.blocks')}</p>
                      <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                        {currentElements.length}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                      <p className="text-[10px] text-[var(--text-ink-3)]">{t('builder.pageSettings.points')}</p>
                      <p className="text-sm font-bold font-mono-tabular text-[var(--brand-text)] mt-0.5">
                        {totalPoints}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                      <p className="text-[10px] text-[var(--text-ink-3)]">{t('builder.pageSettings.estTime')}</p>
                      <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                        {t('builder.pageSettings.minutesShort', { count: totalMinutes })}
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                      {t('builder.field.title')}
                    </label>
                    <input
                      value={currentTitle}
                      onChange={(e) => handleUpdateTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                    />
                  </div>

                  {targetType === 'lesson' && lesson && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.pageSettings.week')}
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={lesson.week}
                            onChange={(e) =>
                              updateLessonElements(lesson.id, currentElements, {
                                week: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.pageSettings.duration')}
                          </label>
                          <input
                            value={lesson.duration}
                            onChange={(e) =>
                              updateLessonElements(lesson.id, currentElements, {
                                duration: e.target.value,
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                          {t('builder.pageSettings.topic')}
                        </label>
                        <input
                          value={lesson.topic}
                          onChange={(e) =>
                            updateLessonElements(lesson.id, currentElements, {
                              topic: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {targetType === 'assignment' && assignment && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.pageSettings.dueDate')}
                          </label>
                          <input
                            type="date"
                            value={assignment.dueDate}
                            onChange={(e) =>
                              updateAssignmentElements(assignment.id, currentElements, {
                                dueDate: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            {t('builder.pageSettings.dueTime')}
                          </label>
                          <input
                            value={assignment.dueTime}
                            onChange={(e) =>
                              updateAssignmentElements(assignment.id, currentElements, {
                                dueTime: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                          {t('builder.pageSettings.totalPoints')}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={assignment.points}
                          onChange={(e) =>
                            updateAssignmentElements(assignment.id, currentElements, {
                              points: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-28 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowImport(true)}
                      className="w-full py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      {t('builder.pageSettings.importBtn')}
                    </button>
                  </div>
                </div>
              )}
          </CollapsiblePane>
        </div>
      </div>

      {/* ============================================================
          PRE-PUBLISH CHECK MODAL
         ============================================================ */}
      <AnimatedModal
        open={showPrePublish}
        onBackdropClick={() => setShowPrePublish(false)}
        panelClassName="bg-[var(--bg-surface)] rounded-[24px] shadow-2xl max-w-lg w-full overflow-hidden"
        ariaLabel={t('builder.prePublish.title')}
      >
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">{t('builder.prePublish.title')}</h3>
              <button
                type="button"
                onClick={() => setShowPrePublish(false)}
                aria-label={t('builder.prePublish.closeAria')}
                className="w-8 h-8 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--border-strong)]/70 flex items-center justify-center text-[var(--text-ink-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto text-xs">
              <div className="space-y-2">
                <p className="font-semibold text-[var(--semantic-danger)]">
                  {t('builder.prePublish.mustFixHeading', { count: prePublishReport.mustFix.length })}
                </p>
                {prePublishReport.mustFix.length === 0 ? (
                  <p className="text-[var(--semantic-success)] flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" />
                    {t('builder.prePublish.allPassed')}
                  </p>
                ) : (
                  prePublishReport.mustFix.map((m, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--semantic-danger)]">{m.title}</p>
                        <p className="text-[var(--semantic-danger)] mt-0.5">{m.issue}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(m.elementId);
                          setShowRightPanel(true);
                          setInspectorTab('content');
                          setShowPrePublish(false);
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--semantic-danger)]/40 text-[11px] font-semibold text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-2)]"
                      >
                        {t('builder.prePublish.jumpToBlock')}
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <p className="font-semibold text-[var(--semantic-warning)]">
                  {t('builder.prePublish.suggestionsHeading', { count: prePublishReport.suggestions.length })}
                </p>
                {prePublishReport.suggestions.length === 0 ? (
                  <p className="text-[var(--text-ink-3)]">{t('builder.prePublish.noSuggestions')}</p>
                ) : (
                  prePublishReport.suggestions.map((s, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--semantic-warning)]">{s.title}</p>
                        <p className="text-[var(--semantic-warning)] mt-0.5">{s.tip}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(s.elementId);
                          setShowRightPanel(true);
                          setInspectorTab('grading');
                          setShowPrePublish(false);
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 text-[11px] font-semibold text-[var(--semantic-warning)] hover:bg-[var(--bg-surface-2)]"
                      >
                        {t('builder.prePublish.jumpToBlock')}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--text-ink-2)]">
                {prePublishReport.mustFix.length > 0
                  ? t('builder.prePublish.disabledHint', { count: prePublishReport.mustFix.length })
                  : t('builder.prePublish.readyHint')}
              </p>
              <button
                type="button"
                onClick={handlePublishLive}
                disabled={prePublishReport.mustFix.length > 0 || targetType !== 'live_class' || !liveSession}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                {t('builder.toolbar.publish')}
              </button>
            </div>
      </AnimatedModal>

      {/* ============================================================
          VERSION HISTORY MODAL
         ============================================================ */}
      <AnimatedModal
        open={showVersions}
        onBackdropClick={() => setShowVersions(false)}
        panelClassName="bg-[var(--bg-surface)] rounded-[24px] shadow-2xl max-w-md w-full overflow-hidden"
        ariaLabel={t('builder.versions.title')}
      >
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">{t('builder.versions.title')}</h3>
              <button
                type="button"
                onClick={() => setShowVersions(false)}
                className="w-8 h-8 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--border-strong)]/70 flex items-center justify-center text-[var(--text-ink-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto text-xs">
              {versions.length === 0 ? (
                <p className="text-[var(--text-ink-3)] text-center py-8">
                  {t('builder.versions.empty')}
                </p>
              ) : (
                versions.map((ver) => (
                  <div
                    key={ver.id}
                    className="p-3 rounded-2xl bg-[var(--bg-canvas)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-ink)] truncate">{ver.label}</p>
                      <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] mt-0.5">
                        {ISO_TIMESTAMP_RE.test(ver.savedAt) ? formatDateTime(ver.savedAt) : ver.savedAt} ·{' '}
                        {t('builder.blockCount', { count: ver.elements.length })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreVersion(ver.id)}
                      className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)] shrink-0"
                    >
                      {t('files.action.restore')}
                    </button>
                  </div>
                ))
              )}
            </div>
      </AnimatedModal>

      {/* ============================================================
          IMPORT DOCUMENT / NOTES MODAL
         ============================================================ */}
      <AnimatedModal
        open={showImport}
        onBackdropClick={() => setShowImport(false)}
        panelClassName="bg-[var(--bg-surface)] rounded-[24px] shadow-2xl max-w-lg w-full overflow-hidden"
        ariaLabel={t('builder.palette.importNotes')}
      >
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">{t('builder.palette.importNotes')}</h3>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="w-8 h-8 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--border-strong)]/70 flex items-center justify-center text-[var(--text-ink-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-[var(--text-ink-3)]">
                {t('builder.import.hintBeforeHeading')}{' '}
                <code className="px-1 py-0.5 bg-[var(--bg-surface-3)] rounded font-mono">
                  {t('builder.import.headingExample')}
                </code>
                {t('builder.import.hintBetween')}{' '}
                <code className="px-1 py-0.5 bg-[var(--bg-surface-3)] rounded font-mono">.txt</code>/
                <code className="px-1 py-0.5 bg-[var(--bg-surface-3)] rounded font-mono">.md</code>{' '}
                {t('builder.import.hintAfter')}
              </p>
              <input
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleImportDocumentFile(file);
                }}
                className="block w-full text-xs text-[var(--text-ink-2)] file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-[var(--brand-tint)] file:text-[var(--brand-text)]"
              />
              <textarea
                rows={7}
                value={importDocText}
                onChange={(e) => setImportDocText(e.target.value)}
                placeholder={t('builder.import.placeholder')}
                className="w-full px-3 py-2.5 rounded-2xl border border-[var(--border-subtle)] text-xs"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-ink-2)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleImportDocument}
                  className="px-4 py-2 rounded-full bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)]"
                >
                  {t('builder.import.convertBtn')}
                </button>
              </div>
            </div>
      </AnimatedModal>

      <AnimatedModal
        open={Boolean(
          conflictInfo &&
            (conflictInfo.serverRevision !== undefined ||
              conflictInfo.merged !== undefined ||
              conflictInfo.conflicts !== undefined)
        )}
        onBackdropClick={() => setConflictInfo(null)}
        scrimClassName="bg-[var(--scrim-strong)]"
        panelClassName="bento-card w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden bg-[var(--bg-surface)]"
        ariaLabelledBy="builder-conflict-title"
      >
        {conflictInfo && (
          <>
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="builder-conflict-title"
                    className="text-base font-semibold text-[var(--text-ink)]"
                  >
                    {t('builder.conflict409.title')}
                  </h2>
                  <p className="text-xs text-[var(--text-ink-2)] mt-0.5">
                    {t('builder.conflict409.description')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConflictInfo(null)}
                  className="px-2 py-1 rounded-lg text-xs text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
                >
                  {t('common.close')}
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {conflictInfo.merged && (!conflictInfo.conflicts || conflictInfo.conflicts.length === 0) ? (
                  <div className="rounded-xl border border-[var(--semantic-success)]/35 bg-[var(--semantic-success-tint)] p-3.5 space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-ink)]">
                      {t('builder.conflict409.cleanMerge', { count: conflictInfo.merged.length })}
                    </p>
                    <ul className="text-xs text-[var(--text-ink-2)] space-y-1 max-h-48 overflow-y-auto">
                      {conflictInfo.merged.map((el, idx) => (
                        <li key={el.id || idx} className="font-mono">
                          {idx + 1}. {el.title || t(ELEMENT_TYPE_LABEL_KEYS[el.type])} ({el.id})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--text-ink)]">
                      {t('builder.conflict409.conflictsHeading', {
                        count: conflictInfo.conflicts?.length ?? 0,
                      })}
                    </p>
                    {(conflictInfo.conflicts ?? []).map((c, idx) => {
                      const formatVal = (val: unknown) => {
                        if (val === undefined) return t('builder.conflict409.deletedValue');
                        if (typeof val === 'string') return val || t('builder.conflict409.emptyValue');
                        return JSON.stringify(val);
                      };
                      return (
                        <div
                          key={`${c.elementId}:${c.field}:${idx}`}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-3 space-y-1.5 text-xs"
                        >
                          <div className="font-semibold text-[var(--text-ink)]">
                            {t('builder.conflict409.blockPrefix')}{' '}
                            <span className="font-mono">{c.elementId}</span> ·{' '}
                            {t('builder.conflict409.fieldPrefix')}{' '}
                            <span className="font-mono">{c.field}</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                              <div className="text-[11px] font-semibold text-[var(--brand-text)] mb-0.5">
                                {t('builder.conflict409.yours')}
                              </div>
                              <div className="text-[var(--text-ink-2)] break-words whitespace-pre-wrap">
                                {formatVal(c.incoming)}
                              </div>
                            </div>
                            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                              <div className="text-[11px] font-semibold text-[var(--semantic-info)] mb-0.5">
                                {t('builder.conflict409.server')}
                              </div>
                              <div className="text-[var(--text-ink-2)] break-words whitespace-pre-wrap">
                                {formatVal(c.current)}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-end gap-2 bg-[var(--bg-surface)]">
                <button
                  type="button"
                  onClick={() => {
                    const serverElements = conflictInfo.theirs;
                    const serverRev = conflictInfo.serverRevision;
                    setConflictInfo(null);
                    setLocalElements(null);
                    baseElementsRef.current = serverElements;
                    serverRevisionRef.current = serverRev;
                    if (targetType === 'live_class' && liveSession) {
                      acceptLiveSessionServerVersion(liveSession.id, serverRev, serverElements);
                    }
                    pendingRequestIdRef.current = null;
                    setQueuedChanges(0);
                    setSaveStatus('saved');
                    setAutosaveError(null);
                    clearLocalDraft();
                    pushToast(t('builder.conflict409.toastTakeServer'), 'info');
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('builder.conflict409.takeServer')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const yours = conflictInfo.yours;
                    const serverRev = conflictInfo.serverRevision;
                    const serverElements = conflictInfo.theirs;
                    setConflictInfo(null);
                    await saveElements(yours, undefined, undefined, {
                      revision: serverRev,
                      elements: serverElements,
                    });
                    pushToast(t('builder.conflict409.toastKeepMine'), 'success');
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                >
                  {t('builder.conflict409.keepMine')}
                </button>
                {conflictInfo.merged && (
                  <button
                    type="button"
                    onClick={async () => {
                      const merged = conflictInfo.merged!;
                      const serverRev = conflictInfo.serverRevision;
                      const serverElements = conflictInfo.theirs;
                      setConflictInfo(null);
                      await saveElements(merged, 'Merged conflict result', undefined, {
                        revision: serverRev,
                        elements: serverElements,
                      });
                      pushToast(t('builder.conflict409.toastAcceptMerged'), 'success');
                    }}
                    className="btn-brand px-3.5 py-2 rounded-xl text-xs font-semibold"
                  >
                    {t('builder.conflict409.acceptMerged')}
                  </button>
                )}
              </div>
          </>
        )}
      </AnimatedModal>

      {conflictInfo &&
        conflictInfo.serverRevision === undefined &&
        conflictInfo.merged === undefined &&
        conflictInfo.conflicts === undefined && (
          <ConflictDialog
            open={Boolean(conflictInfo)}
            title={t('builder.conflictDialog.title')}
            description={t('builder.conflictDialog.description')}
            fields={(() => {
              const ids = Array.from(
                new Set([
                  ...conflictInfo.yours.map((e) => e.id),
                  ...conflictInfo.theirs.map((e) => e.id),
                ])
              );
              const result: ConflictField[] = [];
              ids.forEach((id, idx) => {
                const baseEl = conflictInfo.base.find((e) => e.id === id);
                const yoursEl = conflictInfo.yours.find((e) => e.id === id);
                const theirsEl = conflictInfo.theirs.find((e) => e.id === id);
                const blockName =
                  yoursEl?.title ??
                  theirsEl?.title ??
                  t('builder.conflictDialog.blockFallback', { index: idx + 1 });
                result.push({
                  id: `${id}::instruction`,
                  label: t('builder.conflictDialog.instructionField', { block: blockName }),
                  base: baseEl?.instruction ?? '',
                  yours: yoursEl?.instruction ?? '',
                  theirs: theirsEl?.instruction ?? '',
                });
                if ((yoursEl?.title ?? '') !== (theirsEl?.title ?? '')) {
                  result.push({
                    id: `${id}::title`,
                    label: t('builder.conflictDialog.titleField', { block: blockName }),
                    base: baseEl?.title ?? '',
                    yours: yoursEl?.title ?? '',
                    theirs: theirsEl?.title ?? '',
                  });
                }
              });
              return result;
            })()}
            onCancel={() => setConflictInfo(null)}
            onMergeAndSave={async (resolved) => {
              const merged = conflictInfo.yours.map((el) => ({
                ...el,
                instruction: resolved[`${el.id}::instruction`] ?? el.instruction,
                title: resolved[`${el.id}::title`] ?? el.title,
              }));
              setConflictInfo(null);
              await saveElements(merged, 'Hasil penggabungan konflik');
              pushToast(t('builder.conflictDialog.toastMerged'), 'success');
            }}
          />
        )}

        <ConfirmDialog
          open={leaveConfirmOpen}
          title={t('builder.leaveGuard.title')}
          itemName={currentTitle}
          description={t('builder.leaveGuard.description')}
          confirmLabel={t('builder.leaveGuard.confirm')}
          cancelLabel={t('builder.leaveGuard.cancel')}
          destructive={false}
          onCancel={() => resolveLeaveConfirm(false)}
          onConfirm={() => resolveLeaveConfirm(true)}
        />
    </div>
  );
};
