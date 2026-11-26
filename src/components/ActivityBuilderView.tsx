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
import { useLMS } from '../context/LMSContext';
import {
  ActivityElement,
  ActivityElementType,
  ActivityVersion,
  BuilderTargetType,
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
import { checkPublishIssues, type BuilderElementLike, type MergeConflict } from '../shared/publishIssues';
import { ActivityElementRenderer } from './ActivityElementRenderer';
import { isSafeHttpUrl } from '../utils/formatters';
import { ApiError, Result, api, generateRequestId, getActiveMockMode, unwrapResult } from '../data/api';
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
} from './states';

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
    liveSession?.title ?? lesson?.title ?? assignment?.title ?? 'Untitled Activity';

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
    pushToast('Salinan aktivitas berhasil diunduh.', 'success');
  }, [currentElements, currentTitle, pushToast, resolvedId, targetType]);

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
    pushToast('Undid last change', 'info');
  }, [undoStack, currentElements, saveElements, pushToast]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, JSON.parse(JSON.stringify(currentElements))]);
    saveElements(next);
    pushToast('Redid change', 'info');
  }, [redoStack, currentElements, saveElements, pushToast]);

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
      pushToast(`Added ${created.title}`, 'info');
    },
    [currentElements, selectedId, commitElements, pushToast]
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
      pushToast('Duplicated block', 'info');
    },
    [currentElements, commitElements, pushToast]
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
        isSideDrop ? `Paired "${itemToPlace.title}" in a 2-column row` : `Added "${itemToPlace.title}"`,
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
    const tpl = BUILDER_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const generated = tpl.build();
    const next = mode === 'replace' ? generated : [...currentElements, ...generated];
    commitElements(next, true);
    setSelectedId(generated[0]?.id ?? null);
    pushToast(
      mode === 'replace'
        ? `Loaded "${tpl.name}" template`
        : `Appended "${tpl.name}" blocks`,
      'success'
    );
  };

  // Pre-Publish Checks
  const prePublishReport = useMemo(() => {
    const shared = checkPublishIssues(currentElements as unknown as BuilderElementLike[]);
    const mustFix: { elementId: string; title: string; issue: string }[] = [...shared.mustFix];
    const suggestions: { elementId: string; title: string; tip: string }[] = [];

    for (const el of currentElements) {
      if (el.type === 'link_file' && el.linkUrl && !isSafeHttpUrl(el.linkUrl)) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: 'Link URL must start with http:// or https://.',
        });
      }
      if (
        el.type === 'mcq' &&
        (el.correctOptionIndex === undefined || !el.options?.length)
      ) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: 'Multiple choice block needs an answer key.',
        });
      }
      if (!el.plannedMinutes) {
        suggestions.push({
          elementId: el.id,
          title: el.title,
          tip: 'Add an optional pacing estimate so students know how long to spend.',
        });
      }
      if (el.points > 0 && !el.explanation) {
        suggestions.push({
          elementId: el.id,
          title: el.title,
          tip: 'Add a short post-review explanation to reinforce learning.',
        });
      }
    }
    return { mustFix, suggestions };
  }, [currentElements]);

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
    pushToast(`Imported ${created.length} block(s) from document`, 'success');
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
      pushToast(err instanceof Error ? err.message : 'Document import failed.', 'error');
    }
  };

  const handleImportDocumentFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      pushToast('Document exceeds the 1 MiB limit.', 'error');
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
        pushToast(err instanceof Error ? err.message : 'Document import failed.', 'error');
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
        ? 'gambar (JPG, PNG, WebP)'
        : selectedElement.type === 'audio'
        ? 'audio (MP3, WAV, M4A)'
        : 'video (MP4, WebM)';

    if (file.type && !file.type.startsWith(expectedPrefix)) {
      const reason = `Jenis berkas tidak sesuai untuk blok ini. Unggah berkas ${expectedLabel}.`;
      setUploadError(reason);
      setUploadProgress(null);
      setUploadFileName(file.name);
      pushToast(reason, 'error');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      const reason = `Ukuran berkas terlalu besar (${mb} MB). Batas maksimal unggah adalah 20 MB.`;
      setUploadError(reason);
      setUploadProgress(null);
      setUploadFileName(file.name);
      pushToast(reason, 'error');
      return;
    }

    const activeMock = getActiveMockMode();
    if (isOffline || activeMock === 'offline') {
      const reason = 'Koneksi terputus sehingga berkas gagal diunggah. Periksa internet Anda lalu coba lagi.';
      setUploadError(reason);
      setUploadProgress(null);
      setUploadFileName(file.name);
      pushToast(reason, 'error');
      return;
    }
    if (activeMock === 'error') {
      const reason = 'Server penyimpanan menolak unggahan ini. Coba ulang beberapa saat lagi.';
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
      const reason = 'Berkas tidak dapat dibaca dari perangkat Anda. Pilih berkas lain dan coba lagi.';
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
      pushToast(`${file.name} berhasil dilampirkan`, 'success');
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
      pushToast('Selesaikan semua pemeriksaan wajib sebelum menerbitkan aktivitas.', 'error');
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
    if (targetType === 'lesson') {
      navigate({ view: 'course', courseId, tab: 'ringkasan' });
    } else if (targetType === 'assignment' && assignment) {
      navigate({ view: 'assignment', courseId, assignmentId: assignment.id });
    } else {
      navigate({ view: 'course', courseId, tab: 'jadwal' });
    }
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
        <LoadingSkeleton variant="detail" label="Memuat studio aktivitas" />
      </div>
    );
  }

  if (workspaceError && !course) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-10">
        <ErrorState
          title="Studio aktivitas gagal dimuat"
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
          title="Aktivitas tidak ditemukan"
          description="Sesi, materi, atau tugas yang ingin Anda sunting sudah dihapus atau tidak tersedia lagi."
          actionLabel="Kembali ke Kelas"
          onBack={() => navigate({ view: 'kelas' })}
        />
      </div>
    );
  }

  const targetBadgeLabel =
    targetType === 'lesson'
      ? 'Lesson'
      : targetType === 'assignment'
      ? 'Assignment'
      : 'Live Class';

  const totalPoints = currentElements.reduce((sum, el) => sum + (el.points || 0), 0);
  const totalMinutes = currentElements.reduce(
    (sum, el) => sum + (el.plannedMinutes || 0),
    0
  );

  const filteredWidgets = BUILDER_WIDGETS.filter((w) => {
    const q = widgetQuery.trim().toLowerCase();
    if (!q) return true;
    return (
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
              title="Exit Visual Builder"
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
              aria-label="Activity title"
              className="w-36 sm:w-52 lg:w-64 px-2 py-1 rounded-lg bg-transparent hover:bg-[var(--bg-surface)] focus:bg-[var(--bg-surface)] border border-transparent focus:border-[var(--border-strong)] text-[13.5px] font-bold text-[var(--text-ink)] tracking-tight truncate focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />

            <div className="h-5 w-px bg-[var(--border-subtle)]/80 mx-0.5 hidden md:block" />

            <div className="hidden md:flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo (⌘Z)"
                aria-label="Undo"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (⌘⇧Z)"
                aria-label="Redo"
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
              aria-label="Preview screen width"
              className="hidden sm:inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-surface-3)]/90 border border-[var(--border-subtle)]"
            >
              {(
                [
                  { id: 'desktop', label: 'Desktop (920px)', icon: Monitor },
                  { id: 'tablet', label: 'Tablet (720px)', icon: Tablet },
                  { id: 'mobile', label: 'Mobile (390px)', icon: Smartphone },
                ] as const
              ).map((vp) => {
                const Icon = vp.icon;
                const active = viewport === vp.id;
                return (
                  <button
                    key={vp.id}
                    type="button"
                    onClick={() => setViewport(vp.id)}
                    title={vp.label}
                    aria-label={vp.label}
                    aria-pressed={active}
                    className={`w-7 h-7 rounded-[9px] flex items-center justify-center transition-all ${
                      active
                        ? 'bg-[var(--bg-surface)] text-[var(--brand-text)] shadow-xs'
                        : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-surface-3)]/90 border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setPreviewMode(false)}
                className={`px-2.5 h-7 rounded-[9px] text-[11.5px] font-semibold transition-all whitespace-nowrap ${
                  !previewMode
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                Design
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode(true)}
                className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-[9px] text-[11.5px] font-semibold transition-all whitespace-nowrap ${
                  previewMode
                    ? 'bg-[var(--brand-action)] text-white shadow-xs'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview</span>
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
                  title={showLeftPanel ? 'Hide elements panel' : 'Show elements panel'}
                  aria-label="Toggle left elements panel"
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
                  title={showRightPanel ? 'Hide inspector panel' : 'Show inspector panel'}
                  aria-label="Toggle right inspector panel"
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
              title="Pemeriksaan wajib sebelum diterbitkan"
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                prePublishReport.mustFix.length > 0
                  ? 'border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]/70'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Pemeriksaan</span>
              {prePublishReport.mustFix.length > 0 && (
                <span className="font-mono-tabular">{prePublishReport.mustFix.length}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowVersions(true)}
              title="Riwayat versi"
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
              <span>Simpan</span>
            </button>

            {targetType === 'live_class' && liveSession && (
              <button
                type="button"
                onClick={handlePublishLive}
                disabled={prePublishReport.mustFix.length > 0}
                title={
                  prePublishReport.mustFix.length > 0
                    ? `Belum dapat diterbitkan: ada ${prePublishReport.mustFix.length} item pemeriksaan yang wajib dilengkapi.`
                    : 'Terbitkan aktivitas ke kelas'
                }
                aria-disabled={prePublishReport.mustFix.length > 0}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-[var(--semantic-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-[var(--on-success-solid)] text-[11.5px] font-semibold shadow-[0_6px_16px_rgba(34,197,94,0.28)] transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Terbitkan</span>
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
              <span>
                Penyimpanan otomatis gagal. Perubahan tetap tersimpan di peramban ini agar tidak hilang.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--semantic-danger)]/40 bg-[var(--bg-surface)] text-[var(--text-ink)] font-semibold hover:bg-[var(--bg-surface-2)]"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Unduh salinan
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
                Coba lagi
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
          {!previewMode && showLeftPanel && (
            <aside className="w-[260px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex flex-col overflow-hidden">
              {/* 3-Tab Switcher */}
              <div className="p-2.5 border-b border-[var(--border-subtle)] shrink-0">
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[var(--border-subtle)]/60">
                  {(
                    [
                      { id: 'elements', label: 'Elements', icon: LayoutGrid },
                      { id: 'templates', label: 'Templates', icon: LayoutTemplate },
                      { id: 'outline', label: 'Outline', icon: Layers },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = leftTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setLeftTab(t.id)}
                        className={`flex items-center justify-center gap-1 py-1.5 rounded-[9px] text-[11px] font-semibold transition-all whitespace-nowrap ${
                          active
                            ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                            : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.label}</span>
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
                        placeholder="Search widgets..."
                        className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                      />
                      {widgetQuery && (
                        <button
                          type="button"
                          onClick={() => setWidgetQuery('')}
                          aria-label="Clear widget search"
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
                            {cat.label}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            {items.map((w) => {
                              const Icon = getWidgetIcon(w.type);
                              return (
                                <button
                                  key={w.type}
                                  type="button"
                                  draggable
                                  onDragStart={(e) => handleStartDragNew(e, w.type)}
                                  onDragEnd={handleDragEnd}
                                  onClick={() => insertNewElement(w.type)}
                                  title={`${w.label} - Drag onto canvas or click to add`}
                                  className="group p-2.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/60 hover:bg-[var(--brand-tint)]/40 shadow-[var(--tile-shadow)] flex flex-col items-center justify-center text-center gap-1.5 cursor-grab active:cursor-grabbing transition-all"
                                >
                                  <span className="w-8 h-8 rounded-xl bg-[var(--bg-canvas)] group-hover:bg-[var(--brand-tint)]/80 text-[var(--text-ink-2)] group-hover:text-[var(--brand-text)] flex items-center justify-center transition-colors">
                                    <Icon className="w-4 h-4" />
                                  </span>
                                  <span className="text-[11px] font-semibold text-[var(--text-ink-2)] group-hover:text-[var(--text-ink)] leading-tight line-clamp-1">
                                    {w.shortLabel}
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
                        <span>Import from Notes</span>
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
                    return (
                      <div
                        key={tpl.id}
                        className="p-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 transition-colors space-y-2.5"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[var(--text-ink)] truncate">
                              {tpl.name}
                            </p>
                            {tpl.hasTwoCol && (
                              <span className="text-[10px] font-semibold text-[var(--brand-text)] shrink-0">
                                2-Col
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--text-ink-3)] leading-snug">
                            {tpl.tagline}
                          </p>
                          <p className="text-[10.5px] font-mono-tabular text-[var(--text-ink-3)]">
                            {previewBlocks.length} blocks ·{' '}
                            {previewBlocks.reduce((s, b) => s + (b.points || 0), 0)} pts
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyTemplate(tpl.id, 'append')}
                            className="py-1.5 px-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] text-[11px] font-semibold text-[var(--text-ink-2)] transition-colors"
                          >
                            Append
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplate(tpl.id, 'replace')}
                            className="py-1.5 px-2 rounded-xl bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-[11px] font-semibold text-white transition-colors"
                          >
                            Replace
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
                      No blocks on canvas yet.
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
                            aria-label="Remove block"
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
            </aside>
          )}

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
                      Mobile Student View · 390px
                    </>
                  ) : (
                    <>
                      <Tablet className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      Tablet Student View · 720px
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
                    {lesson ? ` · Week ${lesson.week}` : ''}
                    {assignment ? ` · ${assignment.category}` : ''}
                  </p>
                  <h2 className="text-lg sm:text-xl font-bold text-[var(--text-ink)] tracking-tight truncate mt-0.5">
                    {currentTitle}
                  </h2>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                  <span>{currentElements.length} blocks</span>
                  {totalPoints > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--brand-text)] font-semibold">
                        {totalPoints} pts
                      </span>
                    </>
                  )}
                  {totalMinutes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>~{totalMinutes} min</span>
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
                        Drop your first widget here
                      </p>
                      <p className="text-xs text-[var(--text-ink-3)]">
                        Drag any element from the left palette or start from a template.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => insertNewElement('text')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Text Block
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTemplate('tpl-interactive-lesson', 'replace')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
                      >
                        <LayoutTemplate className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                        Interactive Lesson
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTemplate('tpl-quick-quiz', 'replace')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
                      >
                        <ListChecks className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                        Quick Quiz
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {rows.map((row) => (
                      <div
                        key={row.id}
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
                                    Drop left · 2-Col
                                  </span>
                                </div>
                              )}
                              {dropPos === 'right' && (
                                <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 z-30 rounded-r-2xl bg-[var(--brand-action)]/12 border-2 border-dashed border-[var(--brand-action)] flex items-center justify-center">
                                  <span className="px-2.5 py-1 rounded-full bg-[var(--brand-action)] text-white text-[11px] font-semibold shadow-sm">
                                    Drop right · 2-Col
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
                                    title="Drag to reorder or drop beside another block for 2 columns"
                                    className="w-6 h-6 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleElementWidth(element.id)}
                                    title={
                                      element.layoutWidth === 'half'
                                        ? 'Expand to full width (1 column)'
                                        : 'Make half width (2 columns)'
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
                                    title="Move up"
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
                                    title="Move down"
                                    className={`w-6 h-6 rounded-full flex items-center justify-center disabled:opacity-35 ${
                                      isSelected ? 'hover:bg-white/20' : 'hover:bg-[var(--bg-surface-3)]'
                                    }`}
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => duplicateElement(element.id)}
                                    title="Duplicate (⌘D)"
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
                                    title="Edit in inspector"
                                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                      isSelected ? 'hover:bg-white/20' : 'hover:bg-[var(--bg-surface-3)]'
                                    }`}
                                  >
                                    <SlidersHorizontal className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeElement(element.id)}
                                    title="Delete block"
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
                                  Needs fix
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
                                    placeholder="Block title..."
                                    aria-label="Inline block title"
                                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--brand-action)]/25/80 text-xs font-semibold text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                                  />
                                  <input
                                    type="text"
                                    value={element.instruction}
                                    onChange={(e) =>
                                      updateSelectedElement({ instruction: e.target.value })
                                    }
                                    placeholder="Student instruction..."
                                    aria-label="Inline student instruction"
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
                                2nd Column Slot
                              </p>
                              <p className="text-[11px] text-[var(--text-ink-3)]">
                                Drop a widget here or expand left block to full width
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
                                + Add paired block
                              </button>
                            </div>
                          )}
                      </div>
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
                            ? 'Release to add block here'
                            : 'Drag a widget from the left palette - drop on edges for 2-column rows'}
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
          {!previewMode && showRightPanel && (
            <aside className="w-[312px] shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col overflow-hidden">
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
                          {BUILDER_WIDGETS.find((w) => w.type === selectedElement.type)
                            ?.label ?? selectedElement.type}
                        </p>
                        <p className="text-[10.5px] text-[var(--text-ink-3)] truncate">
                          Block Inspector
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => duplicateElement(selectedElement.id)}
                        title="Duplicate block"
                        className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeElement(selectedElement.id)}
                        title="Delete block"
                        className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        title="Show page settings"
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
                          { id: 'content', label: 'Content' },
                          { id: 'layout', label: 'Layout' },
                          { id: 'grading', label: 'Grading' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setInspectorTab(tab.id)}
                          className={`py-1.5 rounded-[9px] text-[11px] font-semibold transition-all ${
                            inspectorTab === tab.id
                              ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                              : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                          }`}
                        >
                          {tab.label}
                          {tab.id === 'grading' && selectedBlockIssues.length > 0 && (
                            <span className="ml-1 text-[var(--semantic-danger)]">
                              ({selectedBlockIssues.length})
                            </span>
                          )}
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
                            Title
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
                            Instruction / Prompt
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
                            Show German main text
                          </label>
                          {selectedElement.showGerman && (
                            <input
                              value={selectedElement.instructionDe}
                              onChange={(e) =>
                                updateSelectedElement({
                                  instructionDe: e.target.value,
                                })
                              }
                              placeholder="German main text..."
                              className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                            />
                          )}
                          <input
                            value={selectedElement.instructionId ?? ''}
                            onChange={(e) => updateSelectedElement({ instructionId: e.target.value })}
                            placeholder="Indonesian subtitle (optional)"
                            aria-label="Indonesian subtitle"
                            className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                          />
                          <label className="inline-flex items-center gap-2 font-semibold text-[var(--text-ink-2)] cursor-pointer">
                            <input type="checkbox" checked={selectedElement.showIndonesianSubtitle !== false} onChange={(e) => {
                              const enabled = e.target.checked;
                              commitElements(currentElements.map((element) => ({ ...element, showIndonesianSubtitle: enabled })));
                            }} />
                            Show subtitles for this activity
                          </label>
                        </div>

                        {/* Type-Specific Content Editors */}
                        {selectedElement.type === 'text' && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              Body Content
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
                              Reading Passage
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
                                Button Label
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
                                URL (http:// or https://)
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
                                {selectedElement.type} Asset
                              </span>
                              <button
                                type="button"
                                onClick={() => mediaInputRef.current?.click()}
                                className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)]"
                              >
                                Upload (max 20 MB)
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
                              {selectedElement.mediaName ?? 'Belum ada berkas terlampir'}
                            </p>
                            {uploadProgress !== null && (
                              <div className="space-y-1" role="progressbar" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
                                <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-2)] font-medium">
                                  <span className="truncate">{uploadFileName ?? 'Mengunggah berkas...'}</span>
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
                                  Alt Text (required)
                                </label>
                                <input
                                  value={selectedElement.altText ?? ''}
                                  onChange={(e) =>
                                    updateSelectedElement({ altText: e.target.value })
                                  }
                                  placeholder="Describe this image for screen readers"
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
                                Options & Correct Key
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
                                + Add option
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
                                  title="Mark as correct answer"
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
                              Reference Answer Key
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
                                Sentence (use ___ for blanks)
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
                                Correct Answers (comma separated)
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
                              Correct Order (one item per line)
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
                                Matching Pairs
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
                                + Add pair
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
                                  placeholder="Left term"
                                  className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium"
                                />
                                <input
                                  value={pair.right}
                                  onChange={(e) => {
                                    const copy = [...(selectedElement.pairs ?? [])];
                                    copy[idx] = { ...copy[idx], right: e.target.value };
                                    updateSelectedElement({ pairs: copy });
                                  }}
                                  placeholder="Matching definition"
                                  className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        )}

                        {selectedElement.type === 'writing' && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              Minimum Word Count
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
                                Walkthrough Steps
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
                                + Add step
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
                            Column Width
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
                              <p className="font-semibold text-[11.5px]">Full Width</p>
                              <p className="text-[10px] opacity-75">1-column row</p>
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
                              <p className="font-semibold text-[11.5px]">Half Width</p>
                              <p className="text-[10px] opacity-75">Pairs in 2-col row</p>
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                            Suggested Pacing (minutes)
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
                            Shown as an informal guide only — never locks students out.
                          </p>
                        </div>

                        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                          <p className="font-semibold text-[var(--text-ink-2)]">Position</p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => moveElementByDelta(selectedElement.id, -1)}
                              className="py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                              Move Up
                            </button>
                            <button
                              type="button"
                              onClick={() => moveElementByDelta(selectedElement.id, 1)}
                              className="py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                              Move Down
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
                            Points Value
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
                            Post-Review Explanation
                          </label>
                          <textarea
                            rows={4}
                            value={selectedElement.explanation ?? ''}
                            onChange={(e) =>
                              updateSelectedElement({ explanation: e.target.value })
                            }
                            placeholder="Explain why the answer is right so students learn from feedback..."
                            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs leading-relaxed"
                          />
                        </div>

                        {selectedBlockIssues.length > 0 && (
                          <div className="p-3 rounded-2xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 space-y-1.5">
                            <p className="font-semibold text-[var(--semantic-danger)] flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Pre-Publish Blockers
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
                      {targetBadgeLabel} Settings
                    </p>
                    <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                      Click any block on the canvas to customize it, or adjust page details here.
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                      <p className="text-[10px] text-[var(--text-ink-3)]">Blocks</p>
                      <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                        {currentElements.length}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                      <p className="text-[10px] text-[var(--text-ink-3)]">Points</p>
                      <p className="text-sm font-bold font-mono-tabular text-[var(--brand-text)] mt-0.5">
                        {totalPoints}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                      <p className="text-[10px] text-[var(--text-ink-3)]">Est. Time</p>
                      <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                        {totalMinutes}m
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                      Title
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
                            Week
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
                            Duration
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
                          Topic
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
                            Due Date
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
                            Due Time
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
                          Total Points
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
                      Import Text / Questions
                    </button>
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>

      {/* ============================================================
          PRE-PUBLISH CHECK MODAL
         ============================================================ */}
      {showPrePublish && (
        <div className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] rounded-[24px] shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">Pemeriksaan Sebelum Terbit</h3>
              <button
                type="button"
                onClick={() => setShowPrePublish(false)}
                aria-label="Tutup pemeriksaan sebelum terbit"
                className="w-8 h-8 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--border-strong)]/70 flex items-center justify-center text-[var(--text-ink-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto text-xs">
              <div className="space-y-2">
                <p className="font-semibold text-[var(--semantic-danger)]">
                  Wajib diperbaiki ({prePublishReport.mustFix.length})
                </p>
                {prePublishReport.mustFix.length === 0 ? (
                  <p className="text-[var(--semantic-success)] flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" />
                    Semua pemeriksaan wajib lolos dan siap diterbitkan untuk mahasiswa.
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
                        Lompat ke blok
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <p className="font-semibold text-[var(--semantic-warning)]">
                  Saran tambahan ({prePublishReport.suggestions.length})
                </p>
                {prePublishReport.suggestions.length === 0 ? (
                  <p className="text-[var(--text-ink-3)]">Semua panduan durasi dan penjelasan sudah lengkap.</p>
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
                        Lompat ke blok
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--text-ink-2)]">
                {prePublishReport.mustFix.length > 0
                  ? `Terbitkan dinonaktifkan karena masih ada ${prePublishReport.mustFix.length} masalah wajib diperbaiki.`
                  : 'Semua persyaratan terpenuhi dan siap diterbitkan.'}
              </p>
              <button
                type="button"
                onClick={handlePublishLive}
                disabled={prePublishReport.mustFix.length > 0 || targetType !== 'live_class' || !liveSession}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Terbitkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          VERSION HISTORY MODAL
         ============================================================ */}
      {showVersions && (
        <div className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] rounded-[24px] shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">Version History</h3>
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
                  Click Save in the toolbar to create a version snapshot.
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
                        {ver.savedAt} · {ver.elements.length} blocks
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreVersion(ver.id)}
                      className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)] shrink-0"
                    >
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          IMPORT DOCUMENT / NOTES MODAL
         ============================================================ */}
      {showImport && (
        <div className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] rounded-[24px] shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">Import from Notes</h3>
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
                Paste Markdown/text headings (e.g. <code className="px-1 py-0.5 bg-[var(--bg-surface-3)] rounded font-mono"># Topic</code>) and paragraphs, or upload a <code className="px-1 py-0.5 bg-[var(--bg-surface-3)] rounded font-mono">.txt</code>/<code className="px-1 py-0.5 bg-[var(--bg-surface-3)] rounded font-mono">.md</code> file (max 1 MiB).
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
                placeholder={'# Week 1 Topic\nKey passage or overview...'}
                className="w-full px-3 py-2.5 rounded-2xl border border-[var(--border-subtle)] text-xs"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-ink-2)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleImportDocument}
                  className="px-4 py-2 rounded-full bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)]"
                >
                  Convert to Blocks
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {conflictInfo &&
        (conflictInfo.serverRevision !== undefined ||
        conflictInfo.merged !== undefined ||
        conflictInfo.conflicts !== undefined ? (
          <div
            className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-center justify-center p-4 bg-[var(--scrim-strong)]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="builder-conflict-title"
          >
            <div className="bento-card w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden bg-[var(--bg-surface)]">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="builder-conflict-title"
                    className="text-base font-semibold text-[var(--text-ink)]"
                  >
                    Activity Conflict (409)
                  </h2>
                  <p className="text-xs text-[var(--text-ink-2)] mt-0.5">
                    This session changed on the server while you were editing. Choose how to resolve it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConflictInfo(null)}
                  className="px-2 py-1 rounded-lg text-xs text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
                >
                  Close
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {conflictInfo.merged && (!conflictInfo.conflicts || conflictInfo.conflicts.length === 0) ? (
                  <div className="rounded-xl border border-[var(--semantic-success)]/35 bg-[var(--semantic-success-tint)] p-3.5 space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-ink)]">
                      Clean merge available ({conflictInfo.merged.length} blocks)
                    </p>
                    <ul className="text-xs text-[var(--text-ink-2)] space-y-1 max-h-48 overflow-y-auto">
                      {conflictInfo.merged.map((el, idx) => (
                        <li key={el.id || idx} className="font-mono">
                          {idx + 1}. {el.title || el.type} ({el.id})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--text-ink)]">
                      Conflicts ({conflictInfo.conflicts?.length ?? 0})
                    </p>
                    {(conflictInfo.conflicts ?? []).map((c, idx) => {
                      const formatVal = (val: unknown) => {
                        if (val === undefined) return '(deleted)';
                        if (typeof val === 'string') return val || '(empty)';
                        return JSON.stringify(val);
                      };
                      return (
                        <div
                          key={`${c.elementId}:${c.field}:${idx}`}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-3 space-y-1.5 text-xs"
                        >
                          <div className="font-semibold text-[var(--text-ink)]">
                            Block <span className="font-mono">{c.elementId}</span> · field{' '}
                            <span className="font-mono">{c.field}</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                              <div className="text-[11px] font-semibold text-[var(--brand-text)] mb-0.5">
                                Yours
                              </div>
                              <div className="text-[var(--text-ink-2)] break-words whitespace-pre-wrap">
                                {formatVal(c.incoming)}
                              </div>
                            </div>
                            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                              <div className="text-[11px] font-semibold text-[var(--semantic-info)] mb-0.5">
                                Server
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
                    pushToast('Loaded latest server version.', 'info');
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                >
                  Take server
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
                    pushToast('Kept your version and saved.', 'success');
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                >
                  Keep mine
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
                      pushToast('Accepted merged result and saved.', 'success');
                    }}
                    className="btn-brand px-3.5 py-2 rounded-xl text-xs font-semibold"
                  >
                    Accept merged
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <ConflictDialog
            open={Boolean(conflictInfo)}
            title="Aktivitas diubah di sesi atau tab lain"
            description="Terdapat perubahan berbeda antara draf Anda dan versi terbaru di server. Pilih perubahan yang ingin dipertahankan."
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
                const blockName = yoursEl?.title ?? theirsEl?.title ?? `Blok ${idx + 1}`;
                result.push({
                  id: `${id}::instruction`,
                  label: `${blockName} (Instruksi)`,
                  base: baseEl?.instruction ?? '',
                  yours: yoursEl?.instruction ?? '',
                  theirs: theirsEl?.instruction ?? '',
                });
                if ((yoursEl?.title ?? '') !== (theirsEl?.title ?? '')) {
                  result.push({
                    id: `${id}::title`,
                    label: `${blockName} (Judul)`,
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
              pushToast('Perubahan berhasil digabungkan dan disimpan.', 'success');
            }}
          />
        ))}
    </div>
  );
};
