import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignLeft,
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Code2,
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
  MapPin,
  MessageSquare,
  Monitor,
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
  ActivityMeta,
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
  isSafeBuilderUrl,
  type BuilderElementLike,
  type MergeConflict,
  type PublishIssue,
} from '../shared/publishIssues';
import { findReferencedFileIdsInValue } from '../shared/fileVisibility';
import {
  addActivity,
  appendDocs,
  buildDocFromGroups,
  importGroupDefs,
  duplicateActivity,
  materializeDoc,
  moveActivity,
  moveElementByDelta as moveElementInDoc,
  newActivityId,
  placeElement,
  pruneEmptiedActivities,
  removeActivity,
  removeElementFromDoc,
  sectionStats,
  toSections,
  updateActivity,
  type BuilderDoc,
  type BuilderSection,
  type PlaceLocation,
} from '../shared/activityBuilder';
import type { LegacyActivityMode } from '../shared/activities';
import {
  checkAssignmentPublishIssues,
  buildRubricCriterion,
  deriveAssignmentBriefFromElements,
} from '../shared/assignmentBuilder';
import { ActivityElementRenderer, ELEMENT_TYPE_LABEL_KEYS } from './ActivityElementRenderer';
import { LessonReader } from './activities/LessonReader';
import { LiveStudentPreview } from './live/LiveStudentPreview';
import { computeLiveSessionWindow } from '../shared/liveClassHelpers';
import { isSafeHttpUrl } from '../utils/formatters';
import { AnimatedModal, PANE_SPRING } from './motion';
import { BackButton } from './ui/BackButton';
import { AssignmentPageSettingsPanel } from './builder/AssignmentPageSettingsPanel';
import {
  AssignmentAiDraftModal,
  type GeneratedAssignmentDraft,
} from './builder/AssignmentAiDraftModal';
import { NewElementInspectors } from './builder/NewElementInspectors';
import {
  InspectorTabs,
  PanelHeader,
  PanelToggle,
  SegmentedControl,
  ToolbarDivider,
  ToolbarIconButton,
  ToolbarPrimaryButton,
  ToolbarSecondaryButton,
  useWorkspacePanelState,
  WorkspacePanel,
  WorkspaceShell,
  WorkspaceToolbar,
  WS_CONTROL_H,
  WS_CONTROL_RADIUS,
} from './workspace';
import {
  ApiError,
  type AssignmentBuilderMetaUpdate,
  Result,
  api,
  generateRequestId,
  getActiveMockMode,
  unwrapResult,
} from '../data/api';
import {
  LogoLoader,
  ConfirmDialog,
  ConflictDialog,
  ConflictField,
  ErrorState,
  ForbiddenState,
  NotFoundState,
  OfflineBanner,
  SaveStatus,
  SaveStatusKind,
} from './states';
import { useI18n, type TranslateFn, type TranslationKey } from '../i18n';
import { Select } from './ui/controls';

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
  multi_select: 'builder.elementShort.multi_select',
  short_answer: 'builder.elementShort.short_answer',
  gap_fill: 'builder.elementShort.gap_fill',
  sort_list: 'builder.elementShort.sort_list',
  pair_match: 'builder.elementShort.pair_match',
  categorize: 'builder.elementShort.categorize',
  flashcards: 'builder.elementShort.flashcards',
  accordion: 'builder.elementShort.accordion',
  hotspot: 'builder.elementShort.hotspot',
  likert_poll: 'builder.elementShort.likert_poll',
  code_math: 'builder.elementShort.code_math',
  file_upload: 'builder.elementShort.file_upload',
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
  multi_select: 'builder.elementDesc.multi_select',
  short_answer: 'builder.elementDesc.short_answer',
  gap_fill: 'builder.elementDesc.gap_fill',
  sort_list: 'builder.elementDesc.sort_list',
  pair_match: 'builder.elementDesc.pair_match',
  categorize: 'builder.elementDesc.categorize',
  flashcards: 'builder.elementDesc.flashcards',
  accordion: 'builder.elementDesc.accordion',
  hotspot: 'builder.elementDesc.hotspot',
  likert_poll: 'builder.elementDesc.likert_poll',
  code_math: 'builder.elementDesc.code_math',
  file_upload: 'builder.elementDesc.file_upload',
  writing: 'builder.elementDesc.writing',
  reflection: 'builder.elementDesc.reflection',
  read_confirm: 'builder.elementDesc.read_confirm',
};

const WIDGET_CATEGORY_LABEL_KEYS: Record<
  'content' | 'study' | 'questions' | 'writing',
  TranslationKey
> = {
  content: 'builder.category.content',
  study: 'builder.category.study',
  questions: 'builder.category.questions',
  writing: 'builder.category.writing',
};

const TEMPLATE_KEYS: Record<string, { name: TranslationKey; tagline: TranslationKey }> = {
  'tpl-two-part-writing': {
    name: 'builder.template.twoPartWriting.name',
    tagline: 'builder.template.twoPartWriting.tagline',
  },
  'tpl-auto-quiz': {
    name: 'builder.template.autoQuiz.name',
    tagline: 'builder.template.autoQuiz.tagline',
  },
  'tpl-blank-assignment': {
    name: 'builder.template.blankAssignment.name',
    tagline: 'builder.template.blankAssignment.tagline',
  },
  'tpl-interactive-lesson': {
    name: 'builder.template.interactiveLesson.name',
    tagline: 'builder.template.interactiveLesson.tagline',
  },
  'tpl-concept-exploration': {
    name: 'builder.template.conceptExploration.name',
    tagline: 'builder.template.conceptExploration.tagline',
  },
  'tpl-active-checkin': {
    name: 'builder.template.activeCheckin.name',
    tagline: 'builder.template.activeCheckin.tagline',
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
    case 'multiSelectAnswerMissing':
      return t('builder.issue.multiSelectAnswerMissing');
    case 'categorizeInvalid':
      return t('builder.issue.categorizeInvalid');
    case 'flashcardsEmpty':
      return t('builder.issue.flashcardsEmpty');
    case 'accordionEmpty':
      return t('builder.issue.accordionEmpty');
    case 'hotspotImageMissing':
      return t('builder.issue.hotspotImageMissing');
    case 'hotspotZonesMissing':
      return t('builder.issue.hotspotZonesMissing');
    case 'codeMathEmpty':
      return t('builder.issue.codeMathEmpty');
    case 'videoCaptionsSuggested':
      return t('builder.issue.videoCaptionsSuggested');
    case 'activityEmpty':
      return t('builder.issue.activityEmpty');
    case 'activityTitleMissing':
      return t('builder.issue.activityTitleMissing');
    case 'assignmentTitleMissing':
      return t('builder.issue.assignmentTitleMissing');
    case 'assignmentPointsInvalid':
      return t('builder.issue.assignmentPointsInvalid');
    case 'assignmentNoAnswerableBlock':
      return t('builder.issue.assignmentNoAnswerableBlock');
    case 'gapFillKeyMissing':
      return t('builder.issue.gapFillKeyMissing');
    case 'pairMatchKeyMissing':
      return t('builder.issue.pairMatchKeyMissing');
    case 'sortListItemsMissing':
      return t('builder.issue.sortListItemsMissing');
    case 'rubricCriterionTitleMissing':
      return t('builder.issue.rubricCriterionTitleMissing');
    case 'rubricCriterionPointsInvalid':
      return t('builder.issue.rubricCriterionPointsInvalid');
    case 'rubricSumMismatch':
      return issue.issue;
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

interface UndoSnapshot {
  elements: ActivityElement[];
  activities: ActivityMeta[] | null;
}

const FLAT_SECTION_ID = '__flat__';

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
    case 'flashcards':
      return Layers;
    case 'accordion':
      return ChevronsUpDown;
    case 'hotspot':
      return MapPin;
    case 'mcq':
      return ListChecks;
    case 'multi_select':
      return CheckCircle2;
    case 'short_answer':
      return TextCursorInput;
    case 'gap_fill':
      return AlignLeft;
    case 'sort_list':
      return ListOrdered;
    case 'pair_match':
      return SplitSquareHorizontal;
    case 'categorize':
      return LayoutGrid;
    case 'likert_poll':
      return BarChart3;
    case 'code_math':
      return Code2;
    case 'file_upload':
      return FileUp;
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
    courseSectionsByCourse,
    submissions,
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
    deleteAssignment,
    navigate,
    goBack,
    registerNavigationGuard,
    pushToast,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    isOffline,
    files,
    setBulkFilesVisibility,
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
  // undefined = follow the server's activities; null/array = local (possibly unsaved) value
  const [localActivities, setLocalActivities] = useState<ActivityMeta[] | null | undefined>(undefined);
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
    yoursActivities?: ActivityMeta[] | null;
    theirsActivities?: ActivityMeta[] | null;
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
          activities?: ActivityMeta[] | null;
        };
        if (typeof parsed.baseRevision === 'number') {
          serverRevisionRef.current = parsed.baseRevision;
        }
        if (Array.isArray(parsed.baseElements)) {
          baseElementsRef.current = parsed.baseElements;
        }
        if (Array.isArray(parsed.elements)) {
          setLocalElements(parsed.elements);
          setLocalActivities(
            Array.isArray(parsed.activities)
              ? parsed.activities
              : parsed.activities === null
              ? null
              : undefined
          );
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
    setLocalActivities(undefined);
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
      if (hydratedInitial.length > 0) {
        void updateAssignmentElements(assignment.id, hydratedInitial);
      }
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

  const supportsActivities =
    targetType === 'live_class' || targetType === 'lesson' || targetType === 'assignment';
  const legacyMode: LegacyActivityMode =
    targetType === 'live_class' ? 'per-element' : 'single';
  const serverActivities: ActivityMeta[] | null =
    (targetType === 'live_class' ? liveSession?.activities : undefined) ??
    (targetType === 'lesson' ? lesson?.activities : undefined) ??
    (targetType === 'assignment' ? assignment?.activities : undefined) ??
    null;
  const currentActivities: ActivityMeta[] | null =
    localActivities !== undefined ? localActivities : serverActivities;

  // The builder always edits the materialized shape: exactly the step structure students get.
  const viewDoc = useMemo<BuilderDoc | null>(
    () =>
      supportsActivities
        ? materializeDoc(currentElements, currentActivities, legacyMode)
        : null,
    [supportsActivities, currentElements, currentActivities, legacyMode]
  );
  const workingDoc: BuilderDoc = useMemo(
    () => viewDoc ?? { elements: currentElements, activities: [] },
    [viewDoc, currentElements]
  );
  const canvasSections: BuilderSection[] = useMemo(
    () =>
      viewDoc
        ? toSections(viewDoc)
        : [{ meta: { id: FLAT_SECTION_ID, title: '' }, elements: currentElements }],
    [viewDoc, currentElements]
  );

  const versions: ActivityVersion[] = useMemo(() => {
    if (targetType === 'live_class' && liveSession) return liveSession.versions;
    if (targetType === 'lesson' && lesson) return lesson.versions ?? [];
    if (targetType === 'assignment' && assignment) return assignment.versions ?? [];
    return [];
  }, [targetType, liveSession, lesson, assignment]);

  const currentTitle =
    liveSession?.title ?? lesson?.title ?? assignment?.title ?? t('builder.untitledActivity');

  const [assignmentTitleDraft, setAssignmentTitleDraft] = useState(assignment?.title ?? '');
  useEffect(() => {
    if (targetType === 'assignment' && assignment) {
      setAssignmentTitleDraft(assignment.title);
    }
  }, [targetType, assignment?.id, assignment?.title]);

  const displayTitle = targetType === 'assignment' ? assignmentTitleDraft : currentTitle;

  const { reducedMotion } = useMotionPreference();

  // Unified collapsible panels & studio UI state
  const leftPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:builder:left',
    defaultOpen: true,
  });
  const rightPanel = useWorkspacePanelState({
    storageKey: 'larasv2:ws:builder:right',
    defaultOpen: true,
  });
  const openRightPanel = rightPanel.open;
  const [leftTab, setLeftTab] = useState<LeftTab>('elements');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('content');
  const [widgetQuery, setWidgetQuery] = useState('');
  const [viewport, setViewport] = useState<ViewportSize>('desktop');
  const [previewMode, setPreviewMode] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(
    () => currentElements[0]?.id ?? null
  );
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [collapsedOutline, setCollapsedOutline] = useState<Set<string>>(() => new Set());
  const [pendingDeleteActivityId, setPendingDeleteActivityId] = useState<string | null>(null);
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({});

  // Modals / Popovers
  const [showVersions, setShowVersions] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showPrePublish, setShowPrePublish] = useState(false);
  const [showAiDraft, setShowAiDraft] = useState(false);
  const [confirmDiscardDraftOpen, setConfirmDiscardDraftOpen] = useState(false);
  const [confirmUnpublishOpen, setConfirmUnpublishOpen] = useState(false);
  const [publishingAssignment, setPublishingAssignment] = useState(false);
  const [importDocText, setImportDocText] = useState('');
  const [importAsActivities, setImportAsActivities] = useState(true);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  // Undo / Redo stacks (40-step history)
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<UndoSnapshot[]>([]);

  // Drag-and-drop state
  const dragRef = useRef<DragPayload | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);
  const [bottomDropActive, setBottomDropActive] = useState(false);
  const [sectionDropId, setSectionDropId] = useState<string | null>(null);
  const [newActivityDropIndex, setNewActivityDropIndex] = useState<number | null>(null);

  useEffect(() => {
    if (selectedId) setSelectedActivityId(null);
  }, [selectedId]);

  const persistLocalDraft = useCallback(
    (elements: ActivityElement[], queued: number, activities?: ActivityMeta[] | null) => {
      try {
        localStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            elements,
            ...(activities !== undefined ? { activities } : {}),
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
      overrideBase?: { revision?: number; elements?: ActivityElement[] },
      nextActivities?: ActivityMeta[] | null
    ) => {
      setLocalElements(next);
      if (nextActivities !== undefined) setLocalActivities(nextActivities);
      const draftActivities = nextActivities !== undefined ? nextActivities : localActivities;
      dirtyRef.current = true;
      const reqId = reuseRequestId ?? generateRequestId();
      pendingRequestIdRef.current = reqId;

      if (isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false) || getActiveMockMode() === 'offline') {
        const nextQueued = queuedChanges + 1;
        setQueuedChanges(nextQueued);
        setSaveStatus('offline');
        setAutosaveError(null);
        persistLocalDraft(next, nextQueued, draftActivities);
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
          ...(nextActivities !== undefined ? { activities: nextActivities } : {}),
        });
      } else if (targetType === 'lesson' && lesson) {
        result = await updateLessonElements(
          lesson.id,
          next,
          {
            saveVersionLabel,
            ...(nextActivities !== undefined ? { activities: nextActivities } : {}),
          },
          reqId
        );
      } else if (targetType === 'assignment' && assignment) {
        result = await updateAssignmentElements(
          assignment.id,
          next,
          {
            saveVersionLabel,
            ...(nextActivities !== undefined ? { activities: nextActivities } : {}),
          },
          reqId
        );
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
        persistLocalDraft(next, nextQueued, draftActivities);

        if (apiErr.code === 'OFFLINE' || apiErr.code === 'NETWORK_ERROR') {
          setSaveStatus('offline');
        } else if (apiErr.code === 'CONFLICT') {
          setSaveStatus('error');
          setAutosaveError(apiErr);
          const payload = apiErr.payload as
            | {
                serverVersion?: {
                  revision?: number;
                  elements?: ActivityElement[];
                  activities?: ActivityMeta[];
                };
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
            yoursActivities:
              nextActivities !== undefined
                ? nextActivities
                : localActivities !== undefined
                ? localActivities
                : serverActivities,
            theirsActivities: payload?.serverVersion?.activities ?? null,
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
      localActivities,
      persistLocalDraft,
      queuedChanges,
      serverActivities,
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
        void saveElements(
          localElements,
          undefined,
          pendingRequestIdRef.current ?? undefined,
          undefined,
          localActivities
        );
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      channel?.close();
      window.removeEventListener('online', onOnline);
    };
  }, [hydratedInitial, localActivities, localElements, queuedChanges, resolvedId, saveElements, targetType]);

  const handleDownloadBackup = useCallback(() => {
    const payload = {
      title: currentTitle,
      targetType,
      targetId: resolvedId,
      exportedAt: new Date().toISOString(),
      elements: currentElements,
      ...(currentActivities ? { activities: currentActivities } : {}),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(currentTitle || 'aktivitas').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-salinan.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(t('builder.toast.backupDownloaded'), 'success');
  }, [currentActivities, currentElements, currentTitle, pushToast, resolvedId, t, targetType]);

  const snapshotCurrent = useCallback(
    (): UndoSnapshot => ({
      elements: JSON.parse(JSON.stringify(currentElements)),
      activities: JSON.parse(JSON.stringify(currentActivities)),
    }),
    [currentElements, currentActivities]
  );

  // Commit with undo history snapshot (elements + activity structure travel together)
  const commitElements = useCallback(
    (next: ActivityElement[], recordUndo = true, nextActivities?: ActivityMeta[] | null) => {
      if (recordUndo) {
        setUndoStack((prev) => [...prev.slice(-39), snapshotCurrent()]);
        setRedoStack([]);
      }
      saveElements(next, undefined, undefined, undefined, nextActivities);
    },
    [saveElements, snapshotCurrent]
  );

  // Structural edits operate on the materialized doc so activityIds always stay consistent.
  const commitDoc = useCallback(
    (doc: BuilderDoc, recordUndo = true) => {
      if (!supportsActivities) {
        // Assignments have no activities: never leak activityId into their elements.
        commitElements(
          doc.elements.map(({ activityId: _drop, ...rest }) => rest as ActivityElement),
          recordUndo
        );
        return;
      }
      commitElements(doc.elements, recordUndo, doc.activities);
    },
    [commitElements, supportsActivities]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, snapshotCurrent()]);
    saveElements(previous.elements, undefined, undefined, undefined, previous.activities);
    pushToast(t('builder.toast.undid'), 'info');
  }, [undoStack, snapshotCurrent, saveElements, pushToast, t]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, snapshotCurrent()]);
    saveElements(next.elements, undefined, undefined, undefined, next.activities);
    pushToast(t('builder.toast.redid'), 'info');
  }, [redoStack, snapshotCurrent, saveElements, pushToast, t]);

  const handleUpdateTitle = (nextTitle: string) => {
    if (targetType === 'live_class' && liveSession) {
      updateLiveSessionMeta(liveSession.id, { title: nextTitle });
    } else if (targetType === 'lesson' && lesson) {
      updateLessonElements(lesson.id, currentElements, { title: nextTitle });
    } else if (targetType === 'assignment' && assignment) {
      const trimmed = nextTitle.trim();
      if (!trimmed || trimmed === assignment.title) return;
      updateAssignmentElements(assignment.id, currentElements, {
        title: trimmed,
        activities: currentActivities,
      });
    }
  };

  const handleTitleInputChange = (nextTitle: string) => {
    if (targetType === 'assignment') {
      setAssignmentTitleDraft(nextTitle);
    } else {
      handleUpdateTitle(nextTitle);
    }
  };

  const commitAssignmentTitle = () => {
    if (targetType !== 'assignment' || !assignment) return;
    const trimmed = assignmentTitleDraft.trim();
    if (!trimmed) {
      setAssignmentTitleDraft(assignment.title);
      return;
    }
    if (trimmed !== assignment.title) {
      setAssignmentTitleDraft(trimmed);
      updateAssignmentElements(assignment.id, currentElements, {
        title: trimmed,
        activities: currentActivities,
      });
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

  const activityDefaultTitle = useCallback(
    (index: number) => t('builder.activity.label', { n: index + 1 }),
    [t]
  );

  const insertNewElement = useCallback(
    (
      type: ActivityElementType,
      opts: { afterElementId?: string; activityId?: string; width?: 'full' | 'half' } = {}
    ) => {
      const created = createDefaultElement(type, opts.width ?? 'full');
      const sections = toSections(workingDoc);
      let loc: PlaceLocation;
      if (sections.length === 0) {
        loc = { kind: 'new-activity', meta: { id: newActivityId(), title: created.title } };
      } else if (opts.afterElementId) {
        loc = { kind: 'after', elementId: opts.afterElementId };
      } else if (opts.activityId) {
        loc = { kind: 'end', activityId: opts.activityId };
      } else if (selectedElement) {
        loc = { kind: 'after', elementId: selectedElement.id };
      } else if (selectedActivityId && sections.some((sec) => sec.meta.id === selectedActivityId)) {
        loc = { kind: 'end', activityId: selectedActivityId };
      } else {
        loc = { kind: 'end', activityId: sections[sections.length - 1].meta.id };
      }
      commitDoc(placeElement(workingDoc, created, loc), true);
      setSelectedId(created.id);
      openRightPanel();
      setInspectorTab('content');
      pushToast(t('builder.toast.added', { title: created.title }), 'info');
    },
    [workingDoc, selectedElement, selectedActivityId, commitDoc, openRightPanel, pushToast, t]
  );

  const duplicateElement = useCallback(
    (id: string) => {
      const source = workingDoc.elements.find((e) => e.id === id);
      if (!source) return;
      const clone: ActivityElement = {
        ...JSON.parse(JSON.stringify(source)),
        id: makeElementId('el'),
        title: `${source.title} (Copy)`,
      };
      commitDoc(placeElement(workingDoc, clone, { kind: 'after', elementId: id }), true);
      setSelectedId(clone.id);
      pushToast(t('builder.toast.duplicated'), 'info');
    },
    [workingDoc, commitDoc, pushToast, t]
  );

  const removeElement = useCallback(
    (id: string) => {
      const idx = workingDoc.elements.findIndex((e) => e.id === id);
      const next = pruneEmptiedActivities(workingDoc, removeElementFromDoc(workingDoc, id));
      commitDoc(next, true);
      if (selectedId === id) {
        const fallback =
          next.elements[Math.max(0, idx - 1)]?.id ?? next.elements[0]?.id ?? null;
        setSelectedId(fallback);
      }
    },
    [workingDoc, selectedId, commitDoc]
  );

  const moveElementByDelta = useCallback(
    (id: string, delta: number) => {
      if (delta !== -1 && delta !== 1) return;
      const next = moveElementInDoc(workingDoc, id, delta);
      if (next === workingDoc) return;
      commitDoc(pruneEmptiedActivities(workingDoc, next), true);
    },
    [workingDoc, commitDoc]
  );

  // ---- Activity (container) operations
  const handleAddActivity = useCallback(
    (index?: number) => {
      if (!supportsActivities) return;
      const at = index ?? canvasSections.length;
      const meta: ActivityMeta = { id: newActivityId(), title: activityDefaultTitle(at) };
      const next = addActivity(workingDoc, meta, at);
      if (next === workingDoc) return;
      commitDoc(next, true);
      setSelectedId(null);
      setSelectedActivityId(meta.id);
      openRightPanel();
      pushToast(t('builder.toast.activityAdded'), 'info');
    },
    [supportsActivities, canvasSections.length, activityDefaultTitle, workingDoc, commitDoc, openRightPanel, pushToast, t]
  );

  const handleMoveActivity = useCallback(
    (id: string, delta: number) => {
      const next = moveActivity(workingDoc, id, delta);
      if (next !== workingDoc) commitDoc(next, true);
    },
    [workingDoc, commitDoc]
  );

  const handleDuplicateActivity = useCallback(
    (id: string) => {
      const newId = newActivityId();
      const next = duplicateActivity(workingDoc, id, {
        activityId: newId,
        makeElementId: () => makeElementId('el'),
      });
      if (next === workingDoc) return;
      commitDoc(next, true);
      setSelectedId(null);
      setSelectedActivityId(newId);
      pushToast(t('builder.toast.activityDuplicated'), 'info');
    },
    [workingDoc, commitDoc, pushToast, t]
  );

  const handleRemoveActivity = useCallback(
    (id: string, mode: 'delete' | 'merge') => {
      const next = removeActivity(workingDoc, id, mode);
      if (next === workingDoc) return;
      commitDoc(next, true);
      if (selectedActivityId === id) setSelectedActivityId(null);
      if (selectedId && !next.elements.some((e) => e.id === selectedId)) setSelectedId(null);
      pushToast(
        mode === 'merge' ? t('builder.toast.activityUngrouped') : t('builder.toast.activityDeleted'),
        'info'
      );
    },
    [workingDoc, commitDoc, selectedActivityId, selectedId, pushToast, t]
  );

  const requestDeleteActivity = useCallback(
    (id: string) => {
      const section = canvasSections.find((sec) => sec.meta.id === id);
      if (!section) return;
      if (section.elements.length === 0) handleRemoveActivity(id, 'delete');
      else setPendingDeleteActivityId(id);
    },
    [canvasSections, handleRemoveActivity]
  );

  const updateActivityMeta = useCallback(
    (id: string, patch: Partial<Omit<ActivityMeta, 'id'>>, recordUndo = false) => {
      commitDoc(updateActivity(workingDoc, id, patch), recordUndo);
    },
    [workingDoc, commitDoc]
  );

  const moveElementToActivity = useCallback(
    (elementId: string, activityId: string) => {
      const item = workingDoc.elements.find((e) => e.id === elementId);
      if (!item) return;
      const sections = toSections(workingDoc);
      let loc: PlaceLocation;
      let targetTitle: string;
      if (activityId === '__new__') {
        const meta: ActivityMeta = { id: newActivityId(), title: activityDefaultTitle(sections.length) };
        loc = { kind: 'new-activity', meta };
        targetTitle = meta.title;
      } else {
        const target = sections.find((sec) => sec.meta.id === activityId);
        if (!target || target.meta.id === item.activityId) return;
        loc = { kind: 'end', activityId };
        targetTitle = target.meta.title || t('builder.activity.untitled');
      }
      commitDoc(pruneEmptiedActivities(workingDoc, placeElement(workingDoc, item, loc)), true);
      pushToast(t('builder.toast.movedToActivity', { title: targetTitle }), 'info');
    },
    [workingDoc, commitDoc, activityDefaultTitle, pushToast, t]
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
    setSectionDropId(null);
    setNewActivityDropIndex(null);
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

  const resolveDragItem = (payload: DragPayload, width: 'full' | 'half'): ActivityElement | null => {
    if (payload.kind === 'new' && payload.elementType) {
      return createDefaultElement(payload.elementType, width);
    }
    if (payload.kind === 'move' && payload.elementId) {
      const found = workingDoc.elements.find((el) => el.id === payload.elementId);
      return found ? { ...found, layoutWidth: width } : null;
    }
    return null;
  };

  const announceDrop = (payload: DragPayload, item: ActivityElement, paired = false) => {
    setSelectedId(item.id);
    if (payload.kind === 'new') {
      openRightPanel();
      setInspectorTab('content');
      pushToast(
        paired
          ? t('builder.toast.pairedTwoCol', { title: item.title })
          : t('builder.toast.addedQuoted', { title: item.title }),
        'info'
      );
    }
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
    const item = resolveDragItem(payload, isSideDrop ? 'half' : 'full');
    if (!item) return;

    let base = workingDoc;
    let loc: PlaceLocation;
    const sections = toSections(workingDoc);
    if (!base.elements.some((el) => el.id === targetBlockId)) {
      loc =
        sections.length > 0
          ? { kind: 'end', activityId: sections[sections.length - 1].meta.id }
          : { kind: 'new-activity', meta: { id: newActivityId(), title: item.title } };
    } else {
      if (isSideDrop) {
        // Pair both blocks side-by-side into a 2-column row
        base = {
          ...base,
          elements: base.elements.map((el) =>
            el.id === targetBlockId ? { ...el, layoutWidth: 'half' } : el
          ),
        };
      }
      loc = {
        kind: pos === 'before' || pos === 'left' ? 'before' : 'after',
        elementId: targetBlockId,
      };
    }

    commitDoc(pruneEmptiedActivities(workingDoc, placeElement(base, item, loc)), true);
    announceDrop(payload, item, isSideDrop);
  };

  // Drop on an activity container's empty area: append to that activity
  const handleSectionDrop = (e: React.DragEvent, activityId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    handleDragEnd();
    if (!payload) return;
    const item = resolveDragItem(payload, 'full');
    if (!item) return;
    commitDoc(
      pruneEmptiedActivities(workingDoc, placeElement(workingDoc, item, { kind: 'end', activityId })),
      true
    );
    announceDrop(payload, item);
  };

  // Drop between activities (or at the very bottom): starts a new activity with the element
  const dropIntoNewActivity = (payload: DragPayload, index: number) => {
    const item = resolveDragItem(payload, 'full');
    if (!item) return;
    const sections = toSections(workingDoc);
    let loc: PlaceLocation;
    if (!supportsActivities && sections.length > 0) {
      loc = { kind: 'end', activityId: sections[sections.length - 1].meta.id };
    } else {
      loc = { kind: 'new-activity', meta: { id: newActivityId(), title: item.title }, index };
    }
    commitDoc(pruneEmptiedActivities(workingDoc, placeElement(workingDoc, item, loc)), true);
    announceDrop(payload, item);
  };

  const handleNewActivityDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    handleDragEnd();
    if (!payload) return;
    dropIntoNewActivity(payload, index);
  };

  const handleBottomDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const payload = readDragPayload(e);
    handleDragEnd();
    if (!payload) return;
    dropIntoNewActivity(payload, canvasSections.length);
  };

  const handleSectionDragOver = (e: React.DragEvent, activityId: string) => {
    const payload = readDragPayload(e);
    if (!payload) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = payload.kind === 'new' ? 'copy' : 'move';
    setBottomDropActive(false);
    setDropTarget(null);
    setNewActivityDropIndex(null);
    setSectionDropId(activityId);
  };

  const handleNewActivityDragOver = (e: React.DragEvent, index: number) => {
    const payload = readDragPayload(e);
    if (!payload) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = payload.kind === 'new' ? 'copy' : 'move';
    setBottomDropActive(false);
    setDropTarget(null);
    setSectionDropId(null);
    setNewActivityDropIndex(index);
  };

  // Starter Templates
  const applyTemplate = (templateId: string, mode: 'replace' | 'append') => {
    const tpl = BUILDER_TEMPLATES.find((item) => item.id === templateId);
    if (!tpl) return;
    const generated = tpl.build();
    if (supportsActivities) {
      // Templates arrive pre-grouped into activities (steps), not as loose elements.
      const tplDoc = buildDocFromGroups(generated, tpl.groups);
      const nextDoc = mode === 'replace' ? tplDoc : appendDocs(workingDoc, tplDoc);
      if (targetType === 'assignment' && assignment && mode === 'replace') {
        setUndoStack((prev) => [...prev.slice(-39), snapshotCurrent()]);
        setRedoStack([]);
        setLocalElements(nextDoc.elements);
        setLocalActivities(nextDoc.activities);
        const metaPatch: AssignmentBuilderMetaUpdate = {
          activities: nextDoc.activities,
        };
        if (tpl.defaultCategory) metaPatch.category = tpl.defaultCategory;
        if (tpl.defaultPoints) metaPatch.points = tpl.defaultPoints;
        if (tpl.defaultRubric !== undefined) {
          metaPatch.rubric = tpl.defaultRubric.map((r) => buildRubricCriterion(r));
        }
        const targetAssignmentId = assignment.id;
        metaPatchQueueRef.current = metaPatchQueueRef.current
          .then(async () => {
            await updateAssignmentElements(targetAssignmentId, nextDoc.elements, metaPatch);
          })
          .catch(() => undefined);
      } else {
        commitDoc(nextDoc, true);
      }
    } else {
      commitElements(mode === 'replace' ? generated : [...currentElements, ...generated], true);
    }
    setSelectedId(generated[0]?.id ?? null);
    const tplName = TEMPLATE_KEYS[tpl.id] ? t(TEMPLATE_KEYS[tpl.id].name) : tpl.name;
    pushToast(
      mode === 'replace'
        ? t('builder.toast.templateLoaded', { name: tplName })
        : t('builder.toast.templateAppended', { name: tplName }),
      'success'
    );
  };

  // Lecturer-only files used here would fail to open for students
  const hiddenFileIds = useMemo(() => {
    const lecturerOnly = new Set(
      files.filter((f) => f.courseId === courseId && !f.trashed && f.visibility === 'lecturer_only').map((f) => f.id)
    );
    return [...findReferencedFileIdsInValue([currentElements, viewDoc], lecturerOnly)];
  }, [files, courseId, currentElements, viewDoc]);
  const [showingFiles, setShowingFiles] = useState(false);
  const showHiddenFilesInActivity = async () => {
    setShowingFiles(true);
    try {
      await setBulkFilesVisibility(courseId, { fileIds: hiddenFileIds, visibility: 'activities_only' });
    } finally {
      setShowingFiles(false);
    }
  };

  // Pre-Publish Checks
  const prePublishReport = useMemo(() => {
    const shared =
      targetType === 'assignment' && assignment
        ? checkAssignmentPublishIssues({
            title: assignmentTitleDraft.trim() || assignment.title,
            points: assignment.points,
            elements: currentElements,
            activities: viewDoc ? viewDoc.activities : null,
            rubric: assignment.rubric,
          })
        : checkPublishIssues(
            currentElements as unknown as BuilderElementLike[],
            viewDoc ? viewDoc.activities : null
          );
    const mustFix: { elementId: string; title: string; issue: string }[] = shared.mustFix.map(
      (item) => ({
        elementId: item.elementId,
        title: item.title,
        issue: formatPublishIssue(item, currentElements, t),
      })
    );
    const suggestions: { elementId: string; title: string; tip: string }[] = [];
    for (const warning of shared.warnings) {
      if (warning.code === 'activityTitleMissing') {
        suggestions.push({
          elementId: warning.elementId,
          title: warning.title,
          tip: formatPublishIssue(warning, currentElements, t),
        });
      }
    }

    for (const el of currentElements) {
      if (el.type === 'link_file' && el.linkUrl && !isSafeHttpUrl(el.linkUrl) && !isSafeBuilderUrl(el.linkUrl)) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: t('builder.issue.linkUrlProtocol'),
        });
      }
      if (
        el.type === 'mcq' &&
        (el.correctOptionIndex === undefined || !el.options?.length) &&
        !mustFix.some((m) => m.elementId === el.id)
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
  }, [targetType, assignment, assignmentTitleDraft, currentElements, viewDoc, t]);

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
    if (supportsActivities && created.length > 0) {
      if (importAsActivities) {
        // A heading starts a new activity (student step); the paragraphs under it join it.
        const importedDoc = buildDocFromGroups(created, importGroupDefs(created));
        commitDoc(appendDocs(workingDoc, importedDoc), true);
      } else {
        const sections = toSections(workingDoc);
        let doc = workingDoc;
        let loc: PlaceLocation =
          sections.length > 0
            ? { kind: 'end', activityId: sections[sections.length - 1].meta.id }
            : { kind: 'new-activity', meta: { id: newActivityId(), title: created[0].title } };
        for (const item of created) {
          doc = placeElement(doc, item, loc);
          loc = { kind: 'end', activityId: toSections(doc)[toSections(doc).length - 1].meta.id };
        }
        commitDoc(doc, true);
      }
    } else {
      commitElements([...currentElements, ...created], true);
    }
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
      selectedElement.type === 'image' || selectedElement.type === 'hotspot'
        ? 'image/'
        : selectedElement.type === 'audio'
        ? 'audio/'
        : 'video/';
    const expectedLabel =
      selectedElement.type === 'image' || selectedElement.type === 'hotspot'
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
      `Saved ${currentElements.length} block${currentElements.length === 1 ? '' : 's'}`,
      undefined,
      undefined,
      currentActivities
    );
  };

  const latestElementsRef = useRef(currentElements);
  latestElementsRef.current = currentElements;
  const latestActivitiesRef = useRef(currentActivities);
  latestActivitiesRef.current = currentActivities;
  const metaPatchQueueRef = useRef<Promise<void>>(Promise.resolve());

  const handlePatchAssignmentMeta = useCallback(
    (meta: AssignmentBuilderMetaUpdate): Promise<void> => {
      if (targetType !== 'assignment' || !assignment) return Promise.resolve();
      const targetAssignmentId = assignment.id;
      const run = metaPatchQueueRef.current.then(async () => {
        const res = await updateAssignmentElements(targetAssignmentId, latestElementsRef.current, {
          ...meta,
          ...(latestActivitiesRef.current !== undefined
            ? { activities: latestActivitiesRef.current }
            : {}),
        });
        if (!res.ok && meta.sectionId !== undefined) {
          pushToast(
            (res.error.code as string) === 'task_class_in_use'
              ? t('courseAsg.classInUse')
              : res.error.message,
            'error'
          );
        }
      });
      metaPatchQueueRef.current = run.catch(() => undefined);
      return run;
    },
    [targetType, assignment?.id, updateAssignmentElements, pushToast, t]
  );

  const handleApplyAiDraft = useCallback(
    async (draft: GeneratedAssignmentDraft) => {
      if (targetType !== 'assignment' || !assignment) return;
      setUndoStack((prev) => [...prev.slice(-39), snapshotCurrent()]);
      setRedoStack([]);
      setLocalElements(draft.doc.elements);
      setLocalActivities(draft.doc.activities);
      const res = await updateAssignmentElements(assignment.id, draft.doc.elements, {
        ...(draft.title ? { title: draft.title } : {}),
        ...(draft.brief ? { brief: draft.brief } : {}),
        ...(draft.instructions ? { instructions: draft.instructions } : {}),
        ...(draft.rubric ? { rubric: draft.rubric } : {}),
        ...(draft.points ? { points: draft.points } : {}),
        activities: draft.doc.activities,
        saveVersionLabel: 'AI Draft',
      });
      if (res.ok) {
        setSelectedId(draft.doc.elements[0]?.id ?? null);
        pushToast(t('courseAsg.toastAiPopulated'), 'success');
      } else {
        pushToast(res.error.message || t('courseAsg.toastAiFailed'), 'error');
      }
    },
    [targetType, assignment, snapshotCurrent, updateAssignmentElements, pushToast, t]
  );

  const handlePublishLive = async () => {
    if (prePublishReport.mustFix.length > 0) {
      setShowPrePublish(true);
      pushToast(t('builder.toast.mustFixBeforePublish'), 'error');
      return;
    }
    if (liveSession) {
      await saveElements(currentElements, 'Published Live', undefined, undefined, currentActivities);
      await publishLiveSession(liveSession.id, 'live');
      navigate({ view: 'live_class', courseId: course!.id, sessionId: liveSession.id });
    }
  };

  const handlePublishAssignment = async () => {
    if (!assignment || !course || publishingAssignment) return;
    if (prePublishReport.mustFix.length > 0) {
      setShowPrePublish(true);
      pushToast(t('builder.toast.mustFixBeforePublish'), 'error');
      return;
    }
    setPublishingAssignment(true);
    try {
      const effectiveTitle = assignmentTitleDraft.trim() || assignment.title;
      const effectiveBrief = deriveAssignmentBriefFromElements(
        assignment.brief,
        currentElements
      );
      const res = await updateAssignmentElements(assignment.id, currentElements, {
        title: effectiveTitle,
        brief: effectiveBrief,
        activities: viewDoc ? viewDoc.activities : currentActivities,
        published: true,
        saveVersionLabel: 'Published',
      });
      if (!res.ok) {
        pushToast(res.error.message || t('builder.toast.mustFixBeforePublish'), 'error');
        return;
      }
      dirtyRef.current = false;
      setQueuedChanges(0);
      setSaveStatus('saved');
      clearLocalDraft();
      setShowPrePublish(false);
      pushToast(t('builder.assignment.toastPublished'), 'success');
      navigate({ view: 'assignment', courseId: course.id, assignmentId: assignment.id });
    } finally {
      setPublishingAssignment(false);
    }
  };

  const handlePublishPrimary = async () => {
    if (targetType === 'assignment') {
      await handlePublishAssignment();
    } else {
      await handlePublishLive();
    }
  };

  const handleUnpublishAssignment = async () => {
    if (!assignment) return;
    const res = await updateAssignmentElements(assignment.id, currentElements, {
      published: false,
      activities: viewDoc ? viewDoc.activities : currentActivities,
    });
    if (res.ok) {
      pushToast(t('builder.assignment.toastUnpublished'), 'info');
    } else {
      pushToast(res.error.message || t('common.error'), 'error');
    }
  };

  const handleDiscardDraft = async () => {
    if (!assignment || !course) return;
    const ok = await deleteAssignment(assignment.id);
    if (!ok) return;
    dirtyRef.current = false;
    setQueuedChanges(0);
    clearLocalDraft();
    navigate({ view: 'course', courseId: course.id, tab: 'tugas' });
  };

  const handleRestoreVersion = (versionId: string) => {
    let pending: Promise<unknown> | undefined;
    if (targetType === 'live_class' && liveSession) {
      pending = restoreLiveSessionVersion(liveSession.id, versionId);
    } else if (targetType === 'lesson' && lesson) {
      pending = restoreLessonVersion(lesson.id, versionId);
    } else if (targetType === 'assignment' && assignment) {
      pending = restoreAssignmentVersion(assignment.id, versionId);
    }
    // A restored version carries its own activity structure; drop local overrides so the
    // canvas follows the server again.
    void Promise.resolve(pending).then(() => {
      setLocalElements(null);
      setLocalActivities(undefined);
    });
    setShowVersions(false);
  };

  const sortedTemplates = useMemo(() => {
    const score = (rec: string) =>
      rec === targetType ? 0 : rec === 'any' ? 1 : 2;
    return [...BUILDER_TEMPLATES].sort((a, b) => score(a.recommendedFor) - score(b.recommendedFor));
  }, [targetType]);

  const backFallback: LegacyRoute =
    targetType === 'lesson'
      ? { view: 'course', courseId, tab: 'materi' }
      : targetType === 'assignment'
      ? { view: 'course', courseId, tab: 'tugas' }
      : { view: 'course', courseId, tab: 'materi' };

  if (role !== 'dosen') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => goBack({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading) {
    return <LogoLoader label={t('builder.loading')} />;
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

  const canvasElementCount = workingDoc.elements.length;
  const sectionOffsets = canvasSections.reduce<number[]>((acc, sec, i) => {
    acc.push(i === 0 ? 0 : acc[i - 1] + canvasSections[i - 1].elements.length);
    return acc;
  }, []);
  const selectedSection =
    supportsActivities && selectedActivityId
      ? canvasSections.find((sec) => sec.meta.id === selectedActivityId)
      : undefined;
  const selectedElementActivityId = selectedElement
    ? workingDoc.elements.find((el) => el.id === selectedElement.id)?.activityId
    : undefined;

  const selectActivity = (id: string) => {
    setSelectedId(null);
    setSelectedActivityId(id);
    openRightPanel();
  };

  const jumpToIssueTarget = (targetId: string, tab: InspectorTab = 'content') => {
    if (targetId === '__assignment__' || targetId === '__rubric__') {
      setSelectedId(null);
      setSelectedActivityId(null);
      openRightPanel();
    } else if (supportsActivities && canvasSections.some((sec) => sec.meta.id === targetId)) {
      selectActivity(targetId);
    } else {
      setSelectedId(targetId);
      openRightPanel();
      setInspectorTab(tab);
    }
    setShowPrePublish(false);
  };

  const startAddingToActivity = (id: string) => {
    selectActivity(id);
    setLeftTab('elements');
    leftPanel.open();
  };

  const toggleOutlineSection = (id: string) =>
    setCollapsedOutline((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Preview must be exactly what students see: the real student components, not a lookalike.
  const studentPreviewActive =
    previewMode &&
    ((targetType === 'lesson' && Boolean(lesson)) || targetType === 'live_class');
  const previewClassMinutes = (() => {
    if (targetType !== 'live_class' || !liveSession) return undefined;
    const win = computeLiveSessionWindow(liveSession, new Date(), 'en');
    if (!win.startsAt || !win.endsAt) return undefined;
    const minutes = Math.round((win.endsAt.getTime() - win.startsAt.getTime()) / 60_000);
    // Seeded demo classes have no real end time; only show a pill for a believable class length.
    return minutes >= 5 && minutes <= 480 ? minutes : undefined;
  })();

  const canvasWidthClass =
    viewport === 'mobile'
      ? 'w-[390px] max-w-full'
      : viewport === 'tablet'
      ? 'w-[720px] max-w-full'
      : 'w-full max-w-[920px]';

  const selectedBlockIssues = selectedElement
    ? prePublishReport.mustFix.filter((m) => m.elementId === selectedElement.id)
    : [];

  const taskClasses = assignment ? courseSectionsByCourse[assignment.courseId] ?? [] : [];
  const taskClass = taskClasses.find((c) => c.id === assignment?.sectionId);
  const assignmentSubmissionCount =
    targetType === 'assignment' && assignment
      ? submissions.filter((s) => s.assignmentId === assignment.id).length
      : 0;

  const hasPublishAction =
    (targetType === 'live_class' && Boolean(liveSession)) ||
    (targetType === 'assignment' && Boolean(assignment && !assignment.published));

  return (
    <div className="w-full max-w-[1640px] mx-auto px-4 sm:px-6 pb-5 pt-1">
      <WorkspaceShell
        workspaceId="builder"
        variant="framed"
        className="h-[calc(100vh-116px)] min-h-[560px]"
        closePanelLabel={t('workspace.closePanel')}
        leftPanelOpen={!previewMode && leftPanel.isOpen}
        onLeftPanelClose={leftPanel.close}
        leftPanelTitle={t('builder.panel.elementsTitle')}
        leftPanelAriaLabel={t('builder.panel.elementsTitle')}
        leftPanelWidthClass="w-[260px]"
        leftPanelClassName="border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)]"
        rightPanelOpen={!previewMode && rightPanel.isOpen}
        onRightPanelClose={rightPanel.close}
        rightPanelTitle={t('builder.panel.inspectorTitle')}
        rightPanelAriaLabel={t('builder.panel.inspectorTitle')}
        rightPanelWidthClass="w-[312px]"
        hideRightDrawerHeader
        toolbar={
          <WorkspaceToolbar
            density="dense"
            leading={
              <>
                <BackButton fallback={backFallback} variant="icon" />

                {!previewMode && (
                  <PanelToggle
                    side="left"
                    open={leftPanel.isOpen}
                    onToggle={leftPanel.toggle}
                    label={t('builder.panel.toggleElementsAria')}
                    title={
                      leftPanel.isOpen
                        ? t('builder.panel.hideElements')
                        : t('builder.panel.showElements')
                    }
                  />
                )}

                <span className="hidden 2xl:inline-flex items-center px-2 py-0.5 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold whitespace-nowrap shrink-0">
                  {targetBadgeLabel}
                </span>

                {targetType === 'assignment' && assignment && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${
                      assignment.published
                        ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                        : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        assignment.published
                          ? 'bg-[var(--semantic-success)]'
                          : 'bg-[var(--semantic-warning)]'
                      }`}
                      aria-hidden="true"
                    />
                    {assignment.published
                      ? t('builder.assignment.statusPublished')
                      : t('builder.assignment.statusDraft')}
                  </span>
                )}

                <input
                  type="text"
                  value={displayTitle}
                  onChange={(e) => handleTitleInputChange(e.target.value)}
                  onBlur={commitAssignmentTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && targetType === 'assignment') {
                      commitAssignmentTitle();
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label={t('builder.toolbar.titleAria')}
                  className={`hidden sm:block w-32 sm:w-40 2xl:w-56 ${WS_CONTROL_H} px-2 ${WS_CONTROL_RADIUS} bg-transparent hover:bg-[var(--bg-surface-2)] focus:bg-[var(--bg-surface)] border border-transparent focus:border-[var(--border-strong)] text-[13.5px] font-semibold text-[var(--text-ink)] tracking-tight truncate focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35`}
                />

                <ToolbarDivider className="hidden md:block" />

                <div className="hidden md:flex items-center gap-0.5 shrink-0">
                  <ToolbarIconButton
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    title={t('builder.toolbar.undoTitle')}
                    label={t('builder.toolbar.undoAria')}
                    icon={<Undo2 className="w-4 h-4" aria-hidden="true" />}
                  />
                  <ToolbarIconButton
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    title={t('builder.toolbar.redoTitle')}
                    label={t('builder.toolbar.redoAria')}
                    icon={<Redo2 className="w-4 h-4" aria-hidden="true" />}
                  />
                </div>
              </>
            }
            center={
              <>
                <div className="hidden sm:block">
                <SegmentedControl<ViewportSize>
                  ariaLabel={t('builder.viewport.groupAria')}
                  layoutId="builder-viewport-pill"
                  value={viewport}
                  onChange={setViewport}
                  options={[
                    {
                      id: 'desktop',
                      label: t('builder.viewport.desktop'),
                      icon: <Monitor className="w-3.5 h-3.5" aria-hidden="true" />,
                      iconOnlyBelow: 'always',
                    },
                    {
                      id: 'tablet',
                      label: t('builder.viewport.tablet'),
                      icon: <Tablet className="w-3.5 h-3.5" aria-hidden="true" />,
                      iconOnlyBelow: 'always',
                    },
                    {
                      id: 'mobile',
                      label: t('builder.viewport.mobile'),
                      icon: <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />,
                      iconOnlyBelow: 'always',
                    },
                  ]}
                />
                </div>

                <SegmentedControl<'design' | 'preview'>
                  ariaLabel={t('builder.mode.groupAria')}
                  layoutId="builder-mode-pill"
                  value={previewMode ? 'preview' : 'design'}
                  onChange={(next) => setPreviewMode(next === 'preview')}
                  options={[
                    {
                      id: 'design',
                      label: t('builder.mode.design'),
                    },
                    {
                      id: 'preview',
                      label: t('builder.mode.preview'),
                      icon: <Eye className="w-3.5 h-3.5" aria-hidden="true" />,
                    },
                  ]}
                />
              </>
            }
            trailing={
              <>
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

                {targetType === 'assignment' && assignment && (
                  <ToolbarSecondaryButton
                    onClick={() => setShowAiDraft(true)}
                    icon={<Sparkles className="w-3.5 h-3.5 shrink-0 text-[var(--brand-text)]" aria-hidden="true" />}
                    label={t('builder.aiDraft.toolbarBtn')}
                    title={t('builder.aiDraft.title')}
                    collapseLabelBelow="xl"
                  >
                    {t('builder.aiDraft.toolbarBtn')}
                  </ToolbarSecondaryButton>
                )}

                <ToolbarSecondaryButton
                  onClick={() => setShowPrePublish(true)}
                  tone={prePublishReport.mustFix.length > 0 ? 'danger' : 'neutral'}
                  icon={<ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  label={t('builder.toolbar.checks')}
                  title={t('builder.toolbar.checksTitle')}
                  collapseLabelBelow="2xl"
                  badge={
                    prePublishReport.mustFix.length > 0 ? (
                      <span className="font-mono-tabular">{prePublishReport.mustFix.length}</span>
                    ) : undefined
                  }
                >
                  {t('builder.toolbar.checks')}
                </ToolbarSecondaryButton>

                <div className="hidden sm:block">
                  <ToolbarSecondaryButton
                    onClick={() => setShowVersions(true)}
                    icon={<History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    label={t('files.version.history')}
                    title={t('files.version.history')}
                    badge={
                      <span className="hidden 2xl:inline font-mono-tabular">{versions.length}</span>
                    }
                  />
                </div>

                {hasPublishAction ? (
                  <>
                    <ToolbarSecondaryButton
                      onClick={handleSaveSnapshot}
                      icon={<Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      label={t('common.save')}
                      collapseLabelBelow="2xl"
                    >
                      {t('common.save')}
                    </ToolbarSecondaryButton>
                    <ToolbarPrimaryButton
                      onClick={handlePublishPrimary}
                      disabled={prePublishReport.mustFix.length > 0 || publishingAssignment}
                      aria-disabled={prePublishReport.mustFix.length > 0 || publishingAssignment}
                      icon={<Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      label={
                        targetType === 'assignment'
                          ? t('builder.assignment.publishBtn')
                          : t('builder.toolbar.publish')
                      }
                      title={
                        prePublishReport.mustFix.length > 0
                          ? t('builder.toolbar.publishBlockedTitle', {
                              count: prePublishReport.mustFix.length,
                            })
                          : t('builder.toolbar.publishTitle')
                      }
                      collapseLabelBelow="sm"
                    >
                      {targetType === 'assignment'
                        ? t('builder.assignment.publishBtn')
                        : t('builder.toolbar.publish')}
                    </ToolbarPrimaryButton>
                  </>
                ) : (
                  <ToolbarPrimaryButton
                    onClick={handleSaveSnapshot}
                    icon={<Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    label={t('common.save')}
                    collapseLabelBelow="sm"
                  >
                    {t('common.save')}
                  </ToolbarPrimaryButton>
                )}

                {!previewMode && (
                  <PanelToggle
                    side="right"
                    open={rightPanel.isOpen}
                    onToggle={rightPanel.toggle}
                    label={t('builder.panel.toggleInspectorAria')}
                    title={
                      rightPanel.isOpen
                        ? t('builder.panel.hideInspector')
                        : t('builder.panel.showInspector')
                    }
                  />
                )}
              </>
            }
          />
        }
        banners={
          <>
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

            {hiddenFileIds.length > 0 && (
              <div
                role="status"
                className="px-3.5 py-2.5 border-b border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
              >
                <div className="flex items-center gap-2 text-[var(--semantic-warning)] font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('builder.hiddenFiles.message', { count: hiddenFileIds.length })}</span>
                </div>
                <button
                  type="button"
                  disabled={showingFiles || isOffline}
                  onClick={() => void showHiddenFilesInActivity()}
                  className="inline-flex items-center px-3 py-1 rounded-full border border-[var(--semantic-warning)]/40 bg-[var(--bg-surface)] text-[var(--text-ink)] font-semibold hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                >
                  {t('builder.hiddenFiles.action')}
                </button>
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
          </>
        }
        leftPanel={
          <WorkspacePanel surface="muted">
            <InspectorTabs<LeftTab>
              ariaLabel={t('builder.leftTab.aria')}
              layoutId="builder-left-tab"
              activeTab={leftTab}
              onChange={setLeftTab}
              className="bg-[var(--bg-surface-2)]/70"
              tabs={[
                {
                  id: 'elements',
                  label: t('builder.leftTab.elements'),
                },
                {
                  id: 'templates',
                  label: t('builder.leftTab.templates'),
                },
                {
                  id: 'outline',
                  label: t('builder.leftTab.outline'),
                },
              ]}
            />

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
                    {selectedSection && (
                      <p className="px-2.5 py-2 rounded-xl bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25 text-[11px] leading-snug text-[var(--brand-text)]">
                        <span className="font-semibold">
                          {selectedSection.meta.title || t('builder.activity.untitled')}
                        </span>
                        {' · '}
                        {t('builder.activity.insertHint')}
                      </p>
                    )}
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
                  {sortedTemplates.map((tpl) => {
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
                            {supportsActivities && (
                              <>
                                {t('builder.activityCount', { count: tpl.groups?.length ?? 1 })} ·{' '}
                              </>
                            )}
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

              {/* TAB 3: OUTLINE (activities -> elements) */}
              {leftTab === 'outline' && (
                <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
                  {(supportsActivities
                    ? canvasSections.length === 0
                    : currentElements.length === 0) ? (
                    <p className="text-xs text-[var(--text-ink-3)] text-center py-8">
                      {t('builder.outline.empty')}
                    </p>
                  ) : (
                    <>
                      {canvasSections.map((section, sIdx) => {
                        const collapsed = supportsActivities && collapsedOutline.has(section.meta.id);
                        const stats = sectionStats(section);
                        const sectionActive = supportsActivities && selectedActivityId === section.meta.id;
                        const dropActive = sectionDropId === section.meta.id;
                        return (
                          <div key={section.meta.id} className="space-y-1">
                            {supportsActivities && (
                              <div
                                onDragOver={(e) => handleSectionDragOver(e, section.meta.id)}
                                onDrop={(e) => handleSectionDrop(e, section.meta.id)}
                                onClick={() => selectActivity(section.meta.id)}
                                className={`group flex items-center gap-1.5 px-1.5 py-1.5 rounded-xl text-xs cursor-pointer transition-colors border ${
                                  dropActive
                                    ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)]'
                                    : sectionActive
                                    ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                                    : 'border-transparent bg-[var(--bg-surface)] text-[var(--text-ink)] hover:border-[var(--border-subtle)]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleOutlineSection(section.meta.id);
                                  }}
                                  aria-label={
                                    collapsed ? t('builder.activity.expand') : t('builder.activity.collapse')
                                  }
                                  aria-expanded={!collapsed}
                                  className="w-5 h-5 rounded-md flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                                >
                                  {collapsed ? (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <Layers className="w-3.5 h-3.5 shrink-0 text-[var(--brand-text)]" />
                                <span className="flex-1 truncate font-semibold">
                                  {sIdx + 1}. {section.meta.title || t('builder.activity.untitled')}
                                </span>
                                <span className="text-[10px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                                  {stats.elementCount}
                                </span>
                              </div>
                            )}
                            {!collapsed &&
                              section.elements.map((el, elIdx) => {
                                const idx = sectionOffsets[sIdx] + elIdx;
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
                                      openRightPanel();
                                    }}
                                    className={`group flex items-center gap-2 py-2 pr-2.5 rounded-xl text-xs cursor-pointer transition-colors ${
                                      supportsActivities ? 'pl-5' : 'pl-2.5'
                                    } ${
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
                              })}
                          </div>
                        );
                      })}
                      {supportsActivities && (
                        <button
                          type="button"
                          onClick={() => handleAddActivity()}
                          className="w-full mt-1 py-2 px-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--brand-tint)]/50 hover:border-[var(--brand-action)]/50 text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)] flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {t('builder.activity.add')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
          </WorkspacePanel>
        }
        main={
          studentPreviewActive ? (
            <div
              data-builder-student-preview=""
              className="flex-1 min-w-0 overflow-y-auto px-2 sm:px-4 py-4 bg-[var(--bg-canvas)] relative"
            >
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
              <div
                className={`@container mx-auto transition-[width,max-width] duration-200 ease-out overflow-x-hidden ${canvasWidthClass}`}
              >
                {targetType === 'lesson' && lesson ? (
                  <LessonReader
                    preview
                    role="mahasiswa"
                    lesson={{
                      id: lesson.id,
                      title: currentTitle,
                      week: lesson.week,
                      topic: lesson.topic,
                      duration: lesson.duration,
                      elements: workingDoc.elements,
                      activities: workingDoc.activities,
                      attachments: lesson.attachments ?? [],
                      contentBlocks: lesson.contentBlocks ?? [],
                      slides: lesson.slides,
                      completed: false,
                      studentsCompletedCount: 0,
                    }}
                    onToggleComplete={() => undefined}
                  />
                ) : (
                  <LiveStudentPreview
                    courseLabel={course ? `${course.code} · ${course.title}` : ''}
                    title={currentTitle}
                    elements={workingDoc.elements}
                    activities={workingDoc.activities}
                    classMinutes={previewClassMinutes}
                  />
                )}
              </div>
            </div>
          ) : (
          <div
            onClick={() => {
              if (!previewMode) {
                setSelectedId(null);
                setSelectedActivityId(null);
              }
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
              className={`@container mx-auto transition-[width,max-width] duration-200 ease-out bg-[var(--bg-surface)] rounded-[24px] shadow-[0_14px_38px_rgba(15,23,42,0.07)] border border-[var(--border-subtle)] overflow-hidden ${canvasWidthClass}`}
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
                    {assignment && taskClasses.length > 0 && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(null);
                            setSelectedActivityId(null);
                            rightPanel.open();
                          }}
                          className="underline underline-offset-2 hover:text-[var(--brand-action-hover)]"
                        >
                          {taskClass ? t('sections.label', { name: taskClass.name }) : t('courseAsg.classAll')}
                        </button>
                      </>
                    )}
                  </p>
                  <h2 className="text-lg sm:text-xl font-bold text-[var(--text-ink)] tracking-tight truncate mt-0.5">
                    {displayTitle || currentTitle}
                  </h2>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                  {supportsActivities && (
                    <>
                      <span>{t('builder.activityCount', { count: canvasSections.length })}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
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
                {(supportsActivities
                  ? canvasSections.length === 0
                  : currentElements.length === 0) ? (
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
                      {targetType === 'assignment' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => applyTemplate('tpl-two-part-writing', 'replace')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] transition-colors"
                          >
                            <LayoutTemplate className="w-3.5 h-3.5" />
                            {t('builder.template.twoPartWriting.name')}
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplate('tpl-auto-quiz', 'replace')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
                          >
                            <ListChecks className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                            {t('builder.template.autoQuiz.name')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowAiDraft(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                            {t('builder.aiDraft.toolbarBtn')}
                          </button>
                        </>
                      ) : (
                        <>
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
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {canvasSections.map((section, sIdx) => {
                      const showChrome = supportsActivities;
                      const offset = sectionOffsets[sIdx] ?? 0;
                      const sectionRows = groupElementsIntoRows(section.elements).map((r) => ({
                        ...r,
                        items: r.items.map((it) => ({ ...it, index: it.index + offset })),
                      }));
                      const stats = sectionStats(section);
                      const isActivitySelected =
                        showChrome && !previewMode && selectedActivityId === section.meta.id;
                      const isDropHereSection =
                        showChrome &&
                        isDragging &&
                        (sectionDropId === section.meta.id ||
                          (dropTarget
                            ? section.elements.some((el) => el.id === dropTarget.targetId)
                            : false));
                      const dividerActive = newActivityDropIndex === sIdx;
                      return (
                    <React.Fragment key={section.meta.id}>
                      {showChrome && !previewMode && sIdx > 0 && (
                        <div
                          onDragOver={(e) => handleNewActivityDragOver(e, sIdx)}
                          onDrop={(e) => handleNewActivityDrop(e, sIdx)}
                          className="group/divider relative flex items-center justify-center h-6 -my-2"
                        >
                          <span
                            aria-hidden="true"
                            className={`absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-full transition-all ${
                              dividerActive
                                ? 'h-[3px] bg-[var(--brand-action)]'
                                : 'h-px bg-transparent group-hover/divider:bg-[var(--border-strong)]'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => handleAddActivity(sIdx)}
                            className={`relative z-10 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-[var(--bg-surface)] transition-opacity ${
                              dividerActive
                                ? 'opacity-100 border-[var(--brand-action)] text-[var(--brand-text)]'
                                : isDragging
                                ? 'opacity-100 border-dashed border-[var(--brand-action)]/50 text-[var(--text-ink-3)]'
                                : 'opacity-0 group-hover/divider:opacity-100 focus:opacity-100 border-[var(--border-subtle)] text-[var(--text-ink-2)]'
                            }`}
                          >
                            <Plus className="w-3 h-3" />
                            {dividerActive ? t('builder.activity.dropNew') : t('builder.activity.addHere')}
                          </button>
                        </div>
                      )}
                      <div
                        onDragOver={
                          showChrome && !previewMode
                            ? (e) => handleSectionDragOver(e, section.meta.id)
                            : undefined
                        }
                        onDrop={
                          showChrome && !previewMode
                            ? (e) => handleSectionDrop(e, section.meta.id)
                            : undefined
                        }
                        className={
                          showChrome
                            ? `rounded-3xl border-2 p-3 sm:p-4 space-y-4 transition-colors ${
                                isDropHereSection
                                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)]'
                                  : isActivitySelected
                                  ? 'border-[var(--brand-action)]/60 bg-[var(--bg-surface-2)]/60'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40'
                              }`
                            : 'space-y-4'
                        }
                      >
                        {showChrome && (
                          <div
                            onClick={() => {
                              if (!previewMode) selectActivity(section.meta.id);
                            }}
                            className={`flex flex-wrap items-center gap-2 ${previewMode ? '' : 'cursor-pointer'}`}
                          >
                            <span className="w-6 h-6 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-bold font-mono-tabular flex items-center justify-center shrink-0">
                              {sIdx + 1}
                            </span>
                            {previewMode ? (
                              <h3 className="flex-1 min-w-0 text-sm font-bold text-[var(--text-ink)] truncate">
                                {section.meta.title || t('builder.activity.untitled')}
                              </h3>
                            ) : (
                              <input
                                type="text"
                                value={section.meta.title}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (selectedActivityId !== section.meta.id) selectActivity(section.meta.id);
                                }}
                                onChange={(e) =>
                                  updateActivityMeta(section.meta.id, { title: e.target.value })
                                }
                                placeholder={t('builder.activity.titlePlaceholder')}
                                aria-label={t('builder.activity.titleAria')}
                                className={`flex-1 min-w-[140px] ${WS_CONTROL_H} px-2 ${WS_CONTROL_RADIUS} bg-transparent hover:bg-[var(--bg-surface)] focus:bg-[var(--bg-surface)] border border-transparent focus:border-[var(--border-strong)] text-[13.5px] font-bold text-[var(--text-ink)] tracking-tight truncate focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35`}
                              />
                            )}
                            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                              {t('builder.activity.elementCount', { count: stats.elementCount })}
                              {stats.points > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[var(--brand-text)] font-semibold">
                                    {t('activity.pointsShort', { count: stats.points })}
                                  </span>
                                </>
                              )}
                              {stats.minutes > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  {t('activity.minutesApprox', { count: stats.minutes })}
                                </>
                              )}
                            </span>
                            {!previewMode && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-0.5 shrink-0"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleMoveActivity(section.meta.id, -1)}
                                  disabled={sIdx === 0}
                                  title={t('builder.activity.moveUp')}
                                  aria-label={t('builder.activity.moveUp')}
                                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)] disabled:opacity-35"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveActivity(section.meta.id, 1)}
                                  disabled={sIdx === canvasSections.length - 1}
                                  title={t('builder.activity.moveDown')}
                                  aria-label={t('builder.activity.moveDown')}
                                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)] disabled:opacity-35"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateActivity(section.meta.id)}
                                  title={t('builder.activity.duplicate')}
                                  aria-label={t('builder.activity.duplicate')}
                                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)]"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => requestDeleteActivity(section.meta.id)}
                                  title={t('builder.activity.delete')}
                                  aria-label={t('builder.activity.delete')}
                                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="space-y-4">
                    {sectionRows.map((row) => (
                      <motion.div
                        key={row.id}
                        layout="position"
                        transition={reducedMotion ? { duration: 0.01 } : PANE_SPRING}
                        className={
                          row.isTwoCol && viewport !== 'mobile'
                            ? 'grid grid-cols-1 @[600px]:grid-cols-2 gap-4 items-stretch'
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
                                    disabled={index === canvasElementCount - 1}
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
                                      openRightPanel();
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
                                    openRightPanel();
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
                                  className="px-4 pt-3 pb-2 bg-[var(--brand-tint-soft)] border-b border-[var(--brand-action)]/25/80 rounded-t-2xl grid grid-cols-1 @[480px]:grid-cols-2 gap-2"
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
                                  courseId={courseId}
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
                                  insertNewElement('short_answer', {
                                    afterElementId: row.items[0].element.id,
                                    width: 'half',
                                  })
                                }
                                className="mt-1 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[11px] font-semibold text-[var(--brand-text)] transition-colors"
                              >
                                {t('builder.slot.addPairedBlock')}
                              </button>
                            </div>
                          )}
                      </motion.div>
                    ))}
                        </div>

                        {showChrome && !previewMode && section.elements.length === 0 && (
                          <div className="rounded-2xl border-2 border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 p-6 text-center space-y-2">
                            <p className="text-xs font-semibold text-[var(--text-ink-2)]">
                              {isDropHereSection
                                ? t('builder.activity.dropHere')
                                : t('builder.activity.emptyTitle')}
                            </p>
                            <p className="text-[11px] text-[var(--text-ink-3)]">
                              {t('builder.activity.emptyHint')}
                            </p>
                            <button
                              type="button"
                              onClick={() => startAddingToActivity(section.meta.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[11px] font-semibold text-[var(--brand-text)] transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                              {t('builder.activity.addElement')}
                            </button>
                          </div>
                        )}
                        {showChrome && !previewMode && section.elements.length > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => startAddingToActivity(section.meta.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold text-[var(--text-ink-3)] hover:text-[var(--brand-text)] hover:bg-[var(--bg-surface)] transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                              {t('builder.activity.addElement')}
                            </button>
                            {isDropHereSection && (
                              <span className="text-[11px] font-semibold text-[var(--brand-text)]">
                                {t('builder.activity.dropHere')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </React.Fragment>
                      );
                    })}

                    {/* Bottom Drop Pad (Edit Mode) */}
                    {!previewMode && (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropTarget(null);
                          setSectionDropId(null);
                          setNewActivityDropIndex(null);
                          setBottomDropActive(true);
                        }}
                        onDragLeave={() => setBottomDropActive(false)}
                        onDrop={handleBottomDrop}
                        className={`rounded-2xl border-2 border-dashed py-5 px-4 text-center space-y-2 transition-all ${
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
                            : supportsActivities
                            ? t('builder.activity.dropNew')
                            : t('builder.drop.bottomHint')}
                        </p>
                        {supportsActivities && (
                          <button
                            type="button"
                            onClick={() => handleAddActivity()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[11px] font-semibold text-[var(--brand-text)] transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                            {t('builder.activity.add')}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
          )
        }
        rightPanel={({ isDrawer, close }) => (
          <WorkspacePanel>
              {selectedElement ? (
                <>
                  {/* Selected Block Header */}
                  <PanelHeader
                    leading={
                      <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                        {React.createElement(getWidgetIcon(selectedElement.type), {
                          className: 'w-3.5 h-3.5',
                        })}
                      </span>
                    }
                    title={t(ELEMENT_TYPE_LABEL_KEYS[selectedElement.type])}
                    subtitle={t('builder.inspector.subtitle')}
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={() => duplicateElement(selectedElement.id)}
                          title={t('builder.block.duplicate')}
                          aria-label={t('builder.block.duplicate')}
                          className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeElement(selectedElement.id)}
                          title={t('builder.block.delete')}
                          aria-label={t('builder.block.delete')}
                          className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </>
                    }
                    onClose={isDrawer ? close : () => setSelectedId(null)}
                    closeLabel={
                      isDrawer
                        ? t('workspace.closePanel')
                        : t('builder.inspector.showPageSettings')
                    }
                  />

                  {/* Inspector Tabs */}
                  <InspectorTabs<InspectorTab>
                    ariaLabel={t('builder.inspector.tabsAria')}
                    layoutId="builder-inspector-tab"
                    activeTab={inspectorTab}
                    onChange={setInspectorTab}
                    tabs={[
                      { id: 'content', label: t('builder.inspector.tabContent') },
                      { id: 'layout', label: t('builder.inspector.tabLayout') },
                      {
                        id: 'grading',
                        label: t('builder.inspector.tabGrading'),
                        badge:
                          selectedBlockIssues.length > 0 ? (
                            <span className="text-[var(--semantic-danger)] font-mono-tabular">
                              ({selectedBlockIssues.length})
                            </span>
                          ) : undefined,
                      },
                    ]}
                  />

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

                        {supportsActivities && canvasSections.length > 0 && (
                          <div>
                            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                              {t('builder.inspector.activity.assign')}
                            </label>
                            <Select
                              value={selectedElementActivityId ?? ''}
                              onChange={(e) =>
                                moveElementToActivity(selectedElement.id, e.target.value)
                              }
                              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                            >
                              {canvasSections.map((sec, i) => (
                                <option key={sec.meta.id} value={sec.meta.id}>
                                  {i + 1}. {sec.meta.title || t('builder.activity.untitled')}
                                </option>
                              ))}
                              <option value="__new__">{t('builder.inspector.activity.newOption')}</option>
                            </Select>
                          </div>
                        )}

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
                          <div className="space-y-1.5">
                            <label className="block font-semibold text-[var(--text-ink-2)]">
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
                            <p className="text-[11px] text-[var(--text-ink-3)] leading-relaxed">
                              {selectedElement.points > 0
                                ? t('builder.field.readingPassageGradedHint')
                                : t('builder.field.readingPassageReadOnlyHint')}
                            </p>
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

                        <NewElementInspectors
                          element={selectedElement}
                          onUpdate={updateSelectedElement}
                          onUploadImage={handleMediaFileUpload}
                          uploadProgress={uploadProgress}
                          uploadFileName={uploadFileName}
                          uploadError={uploadError}
                        />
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
              ) : selectedSection ? (
                /* ACTIVITY INSPECTOR (WHEN AN ACTIVITY CONTAINER IS SELECTED) */
                <>
                  <PanelHeader
                    leading={
                      <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                        <Layers className="w-3.5 h-3.5" />
                      </span>
                    }
                    title={t('builder.inspector.activity.title')}
                    subtitle={t('builder.inspector.activity.subtitle')}
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={() => handleDuplicateActivity(selectedSection.meta.id)}
                          title={t('builder.activity.duplicate')}
                          aria-label={t('builder.activity.duplicate')}
                          className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteActivity(selectedSection.meta.id)}
                          title={t('builder.activity.delete')}
                          aria-label={t('builder.activity.delete')}
                          className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </>
                    }
                    onClose={isDrawer ? close : () => setSelectedActivityId(null)}
                    closeLabel={
                      isDrawer
                        ? t('workspace.closePanel')
                        : t('builder.inspector.showPageSettings')
                    }
                  />
                  <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                    <div>
                      <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                        {t('builder.inspector.activity.titleField')}
                      </label>
                      <input
                        value={selectedSection.meta.title}
                        onChange={(e) =>
                          updateActivityMeta(selectedSection.meta.id, { title: e.target.value })
                        }
                        placeholder={t('builder.activity.titlePlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                        {t('builder.inspector.activity.titleDeField')}
                      </label>
                      <input
                        value={selectedSection.meta.titleDe ?? ''}
                        onChange={(e) =>
                          updateActivityMeta(selectedSection.meta.id, { titleDe: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                        {t('builder.inspector.activity.minutesField')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={600}
                        value={selectedSection.meta.plannedMinutes ?? ''}
                        placeholder={String(
                          selectedSection.elements.reduce((sum, el) => sum + (el.plannedMinutes ?? 0), 0)
                        )}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateActivityMeta(selectedSection.meta.id, {
                            plannedMinutes:
                              raw === '' ? undefined : Math.min(600, Math.max(0, Number(raw) || 0)),
                          });
                        }}
                        className="w-28 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                      />
                      <p className="mt-1 text-[11px] text-[var(--text-ink-3)]">
                        {t('builder.inspector.activity.minutesHelp')}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                        <p className="text-[10px] text-[var(--text-ink-3)]">{t('builder.pageSettings.blocks')}</p>
                        <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                          {selectedSection.elements.length}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                        <p className="text-[10px] text-[var(--text-ink-3)]">{t('builder.pageSettings.points')}</p>
                        <p className="text-sm font-bold font-mono-tabular text-[var(--brand-text)] mt-0.5">
                          {sectionStats(selectedSection).points}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] text-center">
                        <p className="text-[10px] text-[var(--text-ink-3)]">{t('builder.pageSettings.estTime')}</p>
                        <p className="text-sm font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                          {t('builder.pageSettings.minutesShort', {
                            count: sectionStats(selectedSection).minutes,
                          })}
                        </p>
                      </div>
                    </div>

                    <p className="text-[11px] leading-snug text-[var(--text-ink-3)]">
                      {t('builder.inspector.activity.studentView')}
                    </p>

                    <div className="space-y-1.5">
                      <p className="font-semibold text-[var(--text-ink-2)]">
                        {t('builder.inspector.activity.elementsHeading')}
                      </p>
                      {selectedSection.elements.length === 0 ? (
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('builder.activity.emptyHint')}
                        </p>
                      ) : (
                        selectedSection.elements.map((el) => {
                          const Icon = getWidgetIcon(el.type);
                          return (
                            <button
                              key={el.id}
                              type="button"
                              onClick={() => {
                                setSelectedId(el.id);
                                openRightPanel();
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] text-left text-xs text-[var(--text-ink-2)] transition-colors"
                            >
                              <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                              <span className="flex-1 truncate">{el.title}</span>
                            </button>
                          );
                        })
                      )}
                      <button
                        type="button"
                        onClick={() => startAddingToActivity(selectedSection.meta.id)}
                        className="w-full py-2 px-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--brand-tint)]/50 text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)] inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {t('builder.activity.addElement')}
                      </button>
                    </div>

                    <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleMoveActivity(selectedSection.meta.id, -1)}
                          disabled={canvasSections[0]?.meta.id === selectedSection.meta.id}
                          className="py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                          {t('builder.activity.moveUp')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveActivity(selectedSection.meta.id, 1)}
                          disabled={
                            canvasSections[canvasSections.length - 1]?.meta.id === selectedSection.meta.id
                          }
                          className="py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                          {t('builder.activity.moveDown')}
                        </button>
                      </div>
                      {selectedSection.elements.length > 0 && canvasSections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveActivity(selectedSection.meta.id, 'merge')}
                          className="w-full py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)]"
                        >
                          {t('builder.activity.ungroup')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => requestDeleteActivity(selectedSection.meta.id)}
                        className="w-full py-2 px-3 rounded-xl border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-xs font-semibold text-[var(--semantic-danger)] hover:opacity-90"
                      >
                        {t('builder.activity.delete')}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                /* PAGE SETTINGS (WHEN NO BLOCK IS SELECTED) */
                <>
                  <PanelHeader
                    title={t('builder.pageSettings.title', { target: targetBadgeLabel })}
                    subtitle={t('builder.pageSettings.subtitle')}
                    onClose={isDrawer ? close : undefined}
                    closeLabel={t('workspace.closePanel')}
                  />
                  <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">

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
                      value={displayTitle}
                      onChange={(e) => handleTitleInputChange(e.target.value)}
                      onBlur={commitAssignmentTitle}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && targetType === 'assignment') {
                          commitAssignmentTitle();
                          e.currentTarget.blur();
                        }
                      }}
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
                    <AssignmentPageSettingsPanel
                      assignment={assignment}
                      blocksTotalPoints={totalPoints}
                      submissionCount={assignmentSubmissionCount}
                      classes={taskClasses}
                      onPatchMeta={handlePatchAssignmentMeta}
                      onRequestUnpublish={() => setConfirmUnpublishOpen(true)}
                      onRequestDiscardDraft={() => setConfirmDiscardDraftOpen(true)}
                    />
                  )}

                  <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                    {supportsActivities && (
                      <button
                        type="button"
                        onClick={() => handleAddActivity()}
                        className="w-full py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5"
                      >
                        <Layers className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                        {t('builder.activity.add')}
                      </button>
                    )}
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
                </>
              )}
          </WorkspacePanel>
        )}
      />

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
                        onClick={() => jumpToIssueTarget(m.elementId, 'content')}
                        className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--semantic-danger)]/40 text-[11px] font-semibold text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-2)]"
                      >
                        {m.elementId === '__assignment__' || m.elementId === '__rubric__'
                          ? t('builder.prePublish.jumpToSettings')
                          : canvasSections.some((sec) => sec.meta.id === m.elementId)
                          ? t('builder.prePublish.jumpToActivity')
                          : t('builder.prePublish.jumpToBlock')}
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
                        onClick={() => jumpToIssueTarget(s.elementId, 'grading')}
                        className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 text-[11px] font-semibold text-[var(--semantic-warning)] hover:bg-[var(--bg-surface-2)]"
                      >
                        {canvasSections.some((sec) => sec.meta.id === s.elementId)
                          ? t('builder.prePublish.jumpToActivity')
                          : t('builder.prePublish.jumpToBlock')}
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
                onClick={handlePublishPrimary}
                disabled={
                  prePublishReport.mustFix.length > 0 ||
                  !hasPublishAction ||
                  publishingAssignment
                }
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-[var(--on-brand)] text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                {targetType === 'assignment'
                  ? t('builder.assignment.publishBtn')
                  : t('builder.toolbar.publish')}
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
              {supportsActivities && (
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={importAsActivities}
                    onChange={(e) => setImportAsActivities(e.target.checked)}
                    className="mt-0.5 rounded text-[var(--brand-text)]"
                  />
                  <span>
                    <span className="block font-semibold text-[var(--text-ink-2)]">
                      {t('builder.import.asActivities')}
                    </span>
                    <span className="block text-[11px] text-[var(--text-ink-3)]">
                      {t('builder.import.asActivitiesHint')}
                    </span>
                  </span>
                </label>
              )}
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
                    const serverActivitiesAtConflict = conflictInfo.theirsActivities;
                    setConflictInfo(null);
                    setLocalElements(null);
                    setLocalActivities(undefined);
                    baseElementsRef.current = serverElements;
                    serverRevisionRef.current = serverRev;
                    if (targetType === 'live_class' && liveSession) {
                      acceptLiveSessionServerVersion(
                        liveSession.id,
                        serverRev,
                        serverElements,
                        serverActivitiesAtConflict
                      );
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
                    await saveElements(
                      yours,
                      undefined,
                      undefined,
                      {
                        revision: serverRev,
                        elements: serverElements,
                      },
                      conflictInfo.yoursActivities
                    );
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
                      // A merge can pull in elements from the server's newer activities,
                      // so keep both sides' activity definitions (mine first).
                      const byId = new Map<string, ActivityMeta>();
                      for (const a of [
                        ...(conflictInfo.yoursActivities ?? []),
                        ...(conflictInfo.theirsActivities ?? []),
                      ]) {
                        if (!byId.has(a.id)) byId.set(a.id, a);
                      }
                      const mergedActivities =
                        conflictInfo.yoursActivities === undefined &&
                        conflictInfo.theirsActivities === undefined
                          ? undefined
                          : byId.size > 0
                          ? Array.from(byId.values())
                          : null;
                      setConflictInfo(null);
                      await saveElements(
                        merged,
                        'Merged conflict result',
                        undefined,
                        {
                          revision: serverRev,
                          elements: serverElements,
                        },
                        mergedActivities
                      );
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
      <ConfirmDialog
        open={pendingDeleteActivityId !== null}
        title={t('builder.activity.deleteConfirmTitle')}
        itemName={
          canvasSections.find((sec) => sec.meta.id === pendingDeleteActivityId)?.meta.title ||
          t('builder.activity.untitled')
        }
        description={t('builder.activity.deleteConfirmDesc', {
          count:
            canvasSections.find((sec) => sec.meta.id === pendingDeleteActivityId)?.elements.length ?? 0,
        })}
        confirmLabel={t('builder.activity.deleteConfirmBtn')}
        onCancel={() => setPendingDeleteActivityId(null)}
        onConfirm={() => {
          const id = pendingDeleteActivityId;
          setPendingDeleteActivityId(null);
          if (id) handleRemoveActivity(id, 'delete');
        }}
      />

      {targetType === 'assignment' && assignment && (
        <>
          <AssignmentAiDraftModal
            open={showAiDraft}
            courseId={course.id}
            courseTitle={course.title}
            currentTitle={assignment.title}
            currentPoints={assignment.points}
            onClose={() => setShowAiDraft(false)}
            onApplyDraft={(draft) => void handleApplyAiDraft(draft)}
            onError={(msg) => pushToast(msg, 'error')}
          />

          <ConfirmDialog
            open={confirmDiscardDraftOpen}
            title={t('builder.assignment.discardConfirmTitle')}
            itemName={assignment.title}
            description={t('builder.assignment.discardConfirmDesc')}
            confirmLabel={t('builder.assignment.discardDraftBtn')}
            onCancel={() => setConfirmDiscardDraftOpen(false)}
            onConfirm={() => {
              setConfirmDiscardDraftOpen(false);
              void handleDiscardDraft();
            }}
          />

          <ConfirmDialog
            open={confirmUnpublishOpen}
            title={t('builder.assignment.unpublishConfirmTitle')}
            itemName={assignment.title}
            description={t('builder.assignment.unpublishConfirmDesc')}
            confirmLabel={t('builder.assignment.unpublishBtn')}
            destructive={false}
            onCancel={() => setConfirmUnpublishOpen(false)}
            onConfirm={() => {
              setConfirmUnpublishOpen(false);
              void handleUnpublishAssignment();
            }}
          />
        </>
      )}
    </div>
  );
};
