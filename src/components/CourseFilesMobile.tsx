import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  BookOpen,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  History,
  Info,
  Lock,
  Maximize2,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  Users,
  X,
  WandSparkles,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLMS } from '../context/LMSContext';
import { useFilePreview } from '../context/FilePreviewContext';
import { useMotionPreference } from '../context/MotionContext';
import {
  CourseFile,
  CourseFileKind,
  CourseFileVisibility,
  CourseFolder,
  FileTagColor,
} from '../types/lms';
import { FILE_KIND_DETAIL_LABEL_KEYS, FINDER_TAGS, getTagMeta, MacFileIcon, MacFolderIcon } from './FinderIcons';
import { useT, type TKey } from '../i18n';
import { EmptyState, ErrorState, LogoLoader } from './states';
import { DRAWER_SPRING, FAST_TRANSITION } from './motion';
import { Select } from './ui/controls';
import { FilePreviewBody } from './preview/FilePreviewBody';
import { FileVisibilityBadge } from './files/FileVisibilityBadge';
import { TidyFilesModal } from './files/TidyFilesModal';
import { AutoFolderCheckbox } from './files/AutoFolderCheckbox';
import { FileVisibilityModal, type FileVisibilityTarget } from './files/FileVisibilityModal';

export type MobileFinderSortKey = 'name' | 'date' | 'size' | 'kind';

export type MobileFinderLocation =
  | { kind: 'all' }
  | { kind: 'recents' }
  | { kind: 'starred' }
  | { kind: 'ai_context' }
  | { kind: 'trash' }
  | { kind: 'course'; courseId: string }
  | { kind: 'tag'; tag: FileTagColor };

export function useIsDesktopLg(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

export interface CourseFilesMobileProps {
  filterCourseId?: string;
  embedded?: boolean;
  location: MobileFinderLocation;
  currentFolderId: string | null;
  folderAncestry: CourseFolder[];
  scopedFiles: CourseFile[];
  scopedFolders: CourseFolder[];
  sortedFolders: CourseFolder[];
  sortedFiles: CourseFile[];
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  visibilityFilter: 'any' | CourseFileVisibility;
  setVisibilityFilter: (v: 'any' | CourseFileVisibility) => void;
  sortKey: MobileFinderSortKey;
  sortAsc: boolean;
  onSortClick: (key: MobileFinderSortKey) => void;
  onSelectLocation: (loc: MobileFinderLocation, folderId: string | null) => void;
  onOpenFolder: (folder: CourseFolder) => void;
  aiActiveCount: number;
  trashCount: number;
  aiBusyId: string | null;
  onGetAiSuggestions: (file: CourseFile) => Promise<void>;
}

type MobilePane = 'locations' | 'list';
type PreviewTab = 'pratinjau' | 'versi' | 'info';
type RowDensity = 'normal' | 'compact';

const FILE_KIND_OPTIONS: { id: 'all' | CourseFileKind; labelKey: TKey }[] = [
  { id: 'all', labelKey: 'files.filter.allKinds' },
  { id: 'pdf', labelKey: 'files.kind.pdf' },
  { id: 'doc', labelKey: 'files.kind.doc' },
  { id: 'slides', labelKey: 'files.kind.slides' },
  { id: 'dataset', labelKey: 'files.kind.dataset' },
  { id: 'image', labelKey: 'files.kind.image' },
  { id: 'audio', labelKey: 'files.kind.audio' },
];

const SORT_OPTIONS: { key: MobileFinderSortKey; labelKey: TKey }[] = [
  { key: 'name', labelKey: 'files.col.name' },
  { key: 'date', labelKey: 'files.col.date' },
  { key: 'size', labelKey: 'files.col.size' },
  { key: 'kind', labelKey: 'files.col.kind' },
];

function detectFileKind(fileName: string): CourseFileKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.ppt') || lower.endsWith('.pptx') || lower.endsWith('.key')) return 'slides';
  if (lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.json')) return 'dataset';
  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp')
  ) {
    return 'image';
  }
  if (lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.m4a')) return 'audio';
  return 'doc';
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : '');
    };
    reader.onerror = () => reject(reader.error ?? new Error('Gagal membaca berkas'));
    reader.readAsDataURL(file);
  });
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]';

export const CourseFilesMobile: React.FC<CourseFilesMobileProps> = ({
  filterCourseId,
  embedded = false,
  location,
  currentFolderId,
  folderAncestry,
  scopedFiles,
  scopedFolders,
  sortedFolders,
  sortedFiles,
  searchQuery,
  setSearchQuery,
  visibilityFilter,
  setVisibilityFilter,
  sortKey,
  sortAsc,
  onSortClick,
  onSelectLocation,
  onOpenFolder,
  aiActiveCount,
  trashCount,
  aiBusyId,
  onGetAiSuggestions,
}) => {
  const {
    role,
    courses,
    courseSectionsByCourse: courseSections,
    files,
    folders,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    uploadCourseFile,
    downloadCourseFile,
    createFolder,
    renameFolder,
    deleteFolder,
    renameFile,
    moveFileToFolder,
    toggleFileStar,
    toggleFileTag,
    trashFile,
    restoreTrashedFile,
    permanentlyDeleteFile,
    emptyTrash,
    snapshotFileVersion,
    restoreFileVersion,
    toggleFileAIContext,
    pushToast,
  } = useLMS();

  const t = useT();
  const { openPreview } = useFilePreview();

  const isLecturer = role === 'dosen';

  // Screen 1 (Locations) vs Screen 2 (File List). Start on list if embedded inside a course.
  const [pane, setPane] = useState<MobilePane>(filterCourseId ? 'list' : 'locations');
  const [kindFilter, setKindFilter] = useState<'all' | CourseFileKind>('all');
  const [rowDensity, setRowDensity] = useState<RowDensity>('normal');

  // Menus & Bottom Sheets
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [actionSheetTarget, setActionSheetTarget] = useState<
    { type: 'file'; id: string } | { type: 'folder'; id: string } | null
  >(null);

  // Full-screen Preview
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('pratinjau');
  const [editingText, setEditingText] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [verLabel, setVerLabel] = useState('');

  // Dialog / Sheet Modals (Rename, New Folder, Move Folder Picker, Upload)
  const [renameTarget, setRenameTarget] = useState<{
    type: 'file' | 'folder';
    id: string;
    value: string;
  } | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [moveFileIds, setMoveFileIds] = useState<string[] | null>(null);
  const [visibilityTarget, setVisibilityTarget] = useState<FileVisibilityTarget | null>(null);

  // Upload bottom sheet
  const [uploadOpen, setUploadOpen] = useState(false);
  const [tidyOpen, setTidyOpen] = useState(false);
  const [uploadAutoFolder, setUploadAutoFolder] = useState(true);
  const [uploadCourseId, setUploadCourseId] = useState(
    filterCourseId ?? courses[0]?.id ?? ''
  );
  const [uploadName, setUploadName] = useState('');
  const [uploadKind, setUploadKind] = useState<CourseFileKind>('pdf');
  const [uploadSize, setUploadSize] = useState('340 KB');
  const [uploadText, setUploadText] = useState('');
  const [uploadMimeType, setUploadMimeType] = useState('text/plain');
  const [uploadBase64, setUploadBase64] = useState<string | undefined>(undefined);
  const [uploadVisibility, setUploadVisibility] = useState<CourseFileVisibility>('lecturer_only');
  const [uploadVisibleSectionIds, setUploadVisibleSectionIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  // Long-press multi-select state
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set());
  const isSelecting = selectedFileIds.size > 0;
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  // Keep pane synced if course context switches while embedded
  useEffect(() => {
    if (filterCourseId) {
      setPane('list');
      setUploadCourseId(filterCourseId);
    }
  }, [filterCourseId]);

  // Clear multi-select when switching location or folder
  useEffect(() => {
    setSelectedFileIds(new Set());
  }, [location, currentFolderId, pane]);

  // Close overlays on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (visibilityTarget) setVisibilityTarget(null);
      else if (renameTarget) setRenameTarget(null);
      else if (moveFileIds) setMoveFileIds(null);
      else if (newFolderOpen) setNewFolderOpen(false);
      else if (uploadOpen) setUploadOpen(false);
      else if (actionSheetTarget) setActionSheetTarget(null);
      else if (sortSheetOpen) setSortSheetOpen(false);
      else if (overflowMenuOpen) setOverflowMenuOpen(false);
      else if (previewFileId) setPreviewFileId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    visibilityTarget,
    renameTarget,
    moveFileIds,
    newFolderOpen,
    uploadOpen,
    actionSheetTarget,
    sortSheetOpen,
    overflowMenuOpen,
    previewFileId,
  ]);

  const previewFile = useMemo(
    () => (previewFileId ? files.find((f) => f.id === previewFileId) ?? null : null),
    [files, previewFileId]
  );

  useEffect(() => {
    setEditingText(false);
    setDraftText(previewFile?.extractedText ?? '');
    setVerLabel('');
  }, [previewFile?.id]);

  const activeCourseScopeId =
    filterCourseId ??
    (location.kind === 'course'
      ? location.courseId
      : currentFolderId
      ? folders.find((f) => f.id === currentFolderId)?.courseId
      : undefined);

  // Apply optional mobile file-kind filter on top of CourseFilesView's already-filtered sortedFiles
  const displayedFiles = useMemo(() => {
    if (kindFilter === 'all') return sortedFiles;
    return sortedFiles.filter((f) => f.kind === kindFilter);
  }, [sortedFiles, kindFilter]);

  const activeFilesAll = useMemo(
    () => scopedFiles.filter((f) => !f.trashed),
    [scopedFiles]
  );

  const starredCount = useMemo(
    () =>
      activeFilesAll.filter((f) => f.starred).length +
      scopedFolders.filter((fl) => fl.starred).length,
    [activeFilesAll, scopedFolders]
  );

  const locationTitle = useMemo(() => {
    if (currentFolderId) {
      return folders.find((f) => f.id === currentFolderId)?.name ?? t('files.kind.folder');
    }
    if (location.kind === 'all') return t('files.location.all');
    if (location.kind === 'recents') return t('files.location.recents');
    if (location.kind === 'starred') return t('files.location.starred');
    if (location.kind === 'ai_context') return t('files.location.aiContext');
    if (location.kind === 'trash') return t('files.location.trash');
    if (location.kind === 'tag') return t('files.location.tag', { name: t(getTagMeta(location.tag).labelKey) });
    const c = courses.find((cr) => cr.id === location.courseId);
    return c ? c.code : t('files.location.course');
  }, [currentFolderId, folders, location, courses, t]);

  const rootCrumbLabel = useMemo(() => {
    if (location.kind === 'all') return t('files.location.all');
    if (location.kind === 'recents') return t('files.location.recents');
    if (location.kind === 'starred') return t('files.location.starred');
    if (location.kind === 'ai_context') return t('files.location.aiContext');
    if (location.kind === 'trash') return t('files.location.trash');
    if (location.kind === 'tag') return t(getTagMeta(location.tag).labelKey);
    const c = courses.find((cr) => cr.id === location.courseId);
    return c ? c.code : t('files.location.course');
  }, [location, courses, t]);

  const openLocationScreen = (loc: MobileFinderLocation) => {
    onSelectLocation(loc, null);
    setKindFilter('all');
    setPane('list');
  };

  const handleBackNavigation = () => {
    if (currentFolderId) {
      const parentId = folders.find((f) => f.id === currentFolderId)?.parentId ?? null;
      onSelectLocation(location, parentId);
      return;
    }
    if (!filterCourseId) {
      setSearchQuery('');
      setKindFilter('all');
      setPane('locations');
    }
  };

  const openFilePreview = (fileId: string, initialTab: PreviewTab = 'pratinjau') => {
    setPreviewFileId(fileId);
    setPreviewTab(initialTab);
  };

  // Long-press helpers (cancelled automatically if pointer moves > 10px during scroll)
  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const startFileLongPress = (e: React.PointerEvent, fileId: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressTriggeredRef.current = false;
    clearLongPress();
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setSelectedFileIds((prev) => {
        const next = new Set(prev);
        next.add(fileId);
        return next;
      });
    }, 450);
  };

  const moveFileLongPress = (e: React.PointerEvent) => {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
      clearLongPress();
    }
  };

  const toggleFileSelection = (fileId: string) => {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  const handleFileRowTap = (file: CourseFile) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (isSelecting) {
      toggleFileSelection(file.id);
      return;
    }
    openFilePreview(file.id, 'pratinjau');
  };

  const handleBulkStar = () => {
    const ids = Array.from(selectedFileIds);
    ids.forEach((id) => {
      void toggleFileStar(id);
    });
    setSelectedFileIds(new Set());
  };

  const handleBulkTrash = () => {
    if (!isLecturer) return;
    const ids = Array.from(selectedFileIds);
    ids.forEach((id) => {
      void trashFile(id);
    });
    setSelectedFileIds(new Set());
  };

  const handleMoveToDestination = (destFolderId: string | null, destCourseId?: string) => {
    if (!moveFileIds || !isLecturer) return;
    moveFileIds.forEach((id) => {
      const file = files.find((f) => f.id === id);
      const targetCourse = destCourseId ?? file?.courseId;
      void moveFileToFolder(id, destFolderId, targetCourse);
    });
    setMoveFileIds(null);
    setSelectedFileIds(new Set());
  };

  const handleCommitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameTarget.value.trim()) return;
    if (renameTarget.type === 'folder') {
      await renameFolder(renameTarget.id, renameTarget.value.trim());
    } else {
      await renameFile(renameTarget.id, renameTarget.value.trim());
    }
    setRenameTarget(null);
  };

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || !isLecturer) return;
    const targetCourseId = activeCourseScopeId ?? courses[0]?.id;
    if (!targetCourseId) {
      pushToast(t('files.needCourse'), 'info');
      return;
    }
    const created = await createFolder(targetCourseId, currentFolderId, newFolderName.trim());
    if (!created) return;
    setNewFolderName('');
    setNewFolderOpen(false);
  };

  const handleMobileFilePicker = (file: File | undefined) => {
    if (!file) return;
    setUploadName(file.name);
    const kb = Math.max(1, Math.round(file.size / 1024));
    setUploadSize(kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);
    setUploadKind(detectFileKind(file.name));
    setUploadMimeType(file.type || 'application/octet-stream');

    readFileBase64(file)
      .then((b64) => setUploadBase64(b64))
      .catch(() => setUploadBase64(undefined));

    if (
      file.type.startsWith('text/') ||
      file.name.endsWith('.csv') ||
      file.name.endsWith('.md')
    ) {
      const reader = new FileReader();
      reader.onload = () => setUploadText(String(reader.result ?? '').slice(0, 4000));
      reader.readAsText(file);
    } else {
      setUploadText(
        `Teks terekstrak dari ${file.name}: Diindeks otomatis untuk pencarian Berkas dan Konteks AI.`
      );
    }
  };

  const openMobileUploadSheet = () => {
    setUploadCourseId(activeCourseScopeId ?? courses[0]?.id ?? '');
    setUploadVisibility('lecturer_only');
    setUploadVisibleSectionIds([]);
    setUploadOpen(true);
  };

  const handleMobileUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadName.trim() || !isLecturer) return;
    if (uploadVisibility === 'sections' && uploadVisibleSectionIds.length === 0) return;
    setUploading(true);
    try {
      const targetCourseId = activeCourseScopeId ?? (uploadCourseId || courses[0]?.id);
      if (!targetCourseId) {
        pushToast(t('files.needCourse'), 'info');
        return;
      }
      const created = await uploadCourseFile(
        targetCourseId,
        uploadName.trim(),
        uploadKind,
        uploadSize,
        uploadText.trim() || `Konten terekstrak dari ${uploadName.trim()}.`,
        currentFolderId,
        {
          mimeType: uploadMimeType,
          contentBase64: uploadBase64,
          visibility: uploadVisibility,
          visibleSectionIds: uploadVisibility === 'sections' ? uploadVisibleSectionIds : [],
          autoFolder: uploadAutoFolder && currentFolderId === null,
        }
      );
      if (created) {
        setUploadOpen(false);
        setUploadName('');
        setUploadText('');
        setUploadBase64(undefined);
        setUploadVisibility('lecturer_only');
        setUploadVisibleSectionIds([]);
      }
    } finally {
      setUploading(false);
    }
  };

  const getCourseForId = (courseId: string) => courses.find((c) => c.id === courseId);

  const actionFile =
    actionSheetTarget?.type === 'file'
      ? files.find((f) => f.id === actionSheetTarget.id) ?? null
      : null;
  const actionFolder =
    actionSheetTarget?.type === 'folder'
      ? folders.find((f) => f.id === actionSheetTarget.id) ?? null
      : null;

  const wrapperClass = embedded
    ? 'w-full max-w-full overflow-x-hidden pb-28'
    : 'w-full max-w-full overflow-x-hidden px-4 pt-3 pb-28';

  if (role === 'admin') {
    return null;
  }

  // Loading / Error States (Shared components)
  if (workspaceLoading && files.length === 0 && folders.length === 0) {
    return (
      <div className={wrapperClass}>
        <div className="mb-3">
          <h1 className="text-lg font-bold text-[var(--text-ink)]">{t('files.title')}</h1>
        </div>
        <LogoLoader embedded label={t('files.loading')} />
      </div>
    );
  }

  if (workspaceError && files.length === 0 && folders.length === 0) {
    return (
      <div className={wrapperClass}>
        <div className="mb-3">
          <h1 className="text-lg font-bold text-[var(--text-ink)]">{t('files.title')}</h1>
        </div>
        <ErrorState
          error={workspaceError}
          contextLabel={t('files.list.label')}
          onRetry={() => refreshWorkspace()}
        />
      </div>
    );
  }

  return (
    <div className={`${wrapperClass} ${isSelecting ? 'pb-36' : ''}`}>
      {/* ======================================================
          SCREEN 1: LOCATIONS LIST (DRILL-DOWN HOME)
          ====================================================== */}
      {pane === 'locations' && !filterCourseId ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold text-[var(--text-ink)] tracking-tight">{t('files.title')}</h1>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5 tabular-nums">
                {isLecturer
                  ? t('files.mobile.summary', { files: t('files.fileCount', { count: activeFilesAll.length }), ai: aiActiveCount })
                  : t('files.fileCount', { count: activeFilesAll.length })}
              </p>
            </div>
          </div>

          {/* Global quick search bar on locations screen jumps straight to filtered Semua Berkas */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-[var(--text-ink-3)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value.trim()) {
                  onSelectLocation({ kind: 'all' }, null);
                  setPane('list');
                }
              }}
              placeholder={t('files.search.placeholder')}
              aria-label={t('files.search.label')}
              className={`w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] ${FOCUS_RING}`}
            />
          </div>

          {/* Primary Locations */}
          <section aria-label={t('files.location.primary')} className="space-y-1.5">
            <h2 className="px-1 text-xs font-semibold text-[var(--text-ink-3)]">{t('files.location.heading')}</h2>
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
              <LocationRow
                icon={<HardDrive className="w-5 h-5 text-[var(--brand-text)]" aria-hidden="true" />}
                label={t('files.location.all')}
                count={activeFilesAll.length}
                onClick={() => openLocationScreen({ kind: 'all' })}
              />
              <LocationRow
                icon={<Clock className="w-5 h-5 text-[var(--semantic-info)]" aria-hidden="true" />}
                label={t('files.location.recents')}
                count={activeFilesAll.length}
                onClick={() => openLocationScreen({ kind: 'recents' })}
              />
              <LocationRow
                icon={<Star className="w-5 h-5 text-[var(--semantic-warning)]" aria-hidden="true" />}
                label={t('files.location.starred')}
                count={starredCount}
                onClick={() => openLocationScreen({ kind: 'starred' })}
              />
              {isLecturer && (
                <LocationRow
                  icon={<Sparkles className="w-5 h-5 text-[var(--semantic-success)]" aria-hidden="true" />}
                  label={t('files.location.aiContext')}
                  count={aiActiveCount}
                  onClick={() => openLocationScreen({ kind: 'ai_context' })}
                />
              )}
              {isLecturer && (
                <LocationRow
                  icon={<Trash2 className="w-5 h-5 text-[var(--text-ink-3)]" aria-hidden="true" />}
                  label={t('files.location.trash')}
                  count={trashCount}
                  onClick={() => openLocationScreen({ kind: 'trash' })}
                />
              )}
            </div>
          </section>

          {/* Courses Section */}
          <section aria-label={t('files.location.courses')} className="space-y-1.5">
            <h2 className="px-1 text-xs font-semibold text-[var(--text-ink-3)]">{t('files.location.courses')}</h2>
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
              {courses.map((course) => {
                const count = files.filter((f) => f.courseId === course.id && !f.trashed).length;
                return (
                  <LocationRow
                    key={course.id}
                    icon={
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: course.accentColor || 'var(--brand-action)' }}
                        aria-hidden="true"
                      />
                    }
                    label={course.code}
                    subtitle={course.title}
                    count={count}
                    onClick={() => openLocationScreen({ kind: 'course', courseId: course.id })}
                  />
                );
              })}
            </div>
          </section>

          {/* Tags Section (Lecturer only) */}
          {isLecturer && (
            <section aria-label={t('files.tags.title')} className="space-y-1.5">
              <h2 className="px-1 text-xs font-semibold text-[var(--text-ink-3)]">{t('files.tags.title')}</h2>
              <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
                {FINDER_TAGS.map((tag) => {
                  const count = activeFilesAll.filter((f) => f.tags?.includes(tag.color)).length;
                  return (
                    <LocationRow
                      key={tag.color}
                      icon={<span className={`w-3 h-3 rounded-full ${tag.dotClass} shrink-0`} aria-hidden="true" />}
                      label={t(tag.labelKey)}
                      count={count}
                      onClick={() => openLocationScreen({ kind: 'tag', tag: tag.color })}
                    />
                  );
                })}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* ======================================================
           SCREEN 2: FULL-WIDTH FILE LIST WITH BACK + BREADCRUMB
           ====================================================== */
        <div className="space-y-3">
          {/* Top Navigation Bar (Normal or Multi-Select Header) */}
          {isSelecting ? (
            <div className="flex items-center justify-between gap-2 min-h-[48px] px-2 py-1 rounded-2xl bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/30">
              <div className="flex items-center gap-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedFileIds(new Set())}
                  aria-label={t('files.select.clear')}
                  className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink)] hover:bg-[var(--bg-surface)]/70 ${FOCUS_RING}`}
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
                <span className="text-sm font-semibold text-[var(--text-ink)] tabular-nums truncate">
                  {t('files.select.count', { count: selectedFileIds.size })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (selectedFileIds.size === displayedFiles.length) {
                    setSelectedFileIds(new Set());
                  } else {
                    setSelectedFileIds(new Set(displayedFiles.map((f) => f.id)));
                  }
                }}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface)]/70 whitespace-nowrap ${FOCUS_RING}`}
              >
                {selectedFileIds.size === displayedFiles.length ? t('files.select.none') : t('files.select.all')}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1.5 min-h-[44px]">
              <div className="flex items-center gap-1 min-w-0 flex-1">
                {(!filterCourseId || currentFolderId) && (
                  <button
                    type="button"
                    onClick={handleBackNavigation}
                    aria-label={t('files.nav.back')}
                    className={`min-w-[44px] min-h-[44px] -ml-2 rounded-xl inline-flex items-center justify-center text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
                  >
                    <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <h1 className="text-base font-bold text-[var(--text-ink)] truncate">
                    {locationTitle}
                  </h1>
                  {/* Compact Scrollable Breadcrumb */}
                  <nav
                    aria-label={t('files.nav.path')}
                    className="flex items-center gap-1 text-[11px] text-[var(--text-ink-3)] overflow-x-auto no-scrollbar whitespace-nowrap"
                  >
                    {!filterCourseId && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setKindFilter('all');
                            setPane('locations');
                          }}
                          className={`hover:text-[var(--text-ink)] shrink-0 rounded px-0.5 py-0.5 ${FOCUS_RING}`}
                        >
                          {t('files.title')}
                        </button>
                        <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectLocation(location, null)}
                      className={`hover:text-[var(--text-ink)] shrink-0 rounded px-0.5 py-0.5 ${FOCUS_RING}`}
                    >
                      {rootCrumbLabel}
                    </button>
                    {folderAncestry.map((anc) => (
                      <React.Fragment key={anc.id}>
                        <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={() => onOpenFolder(anc)}
                          className={`hover:text-[var(--text-ink)] shrink-0 max-w-[140px] truncate rounded px-0.5 py-0.5 ${FOCUS_RING}`}
                        >
                          {anc.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </nav>
                </div>
              </div>

              {/* Overflow Menu ("⋯") */}
              <button
                type="button"
                onClick={() => setOverflowMenuOpen(true)}
                aria-label={t('files.menu.open')}
                className={`min-w-[44px] min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0 ${FOCUS_RING}`}
              >
                <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Toolbar: Search field + Sort/Filter icon button */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-[var(--text-ink-3)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('files.search.placeholder')}
                aria-label={t('files.search.label')}
                className={`w-full min-h-[44px] pl-10 pr-11 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] ${FOCUS_RING}`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('files.search.clear')}
                  className={`absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] ${FOCUS_RING}`}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSortSheetOpen(true)}
              aria-label={t('files.sort.openAria')}
              className={`relative min-w-[44px] min-h-[44px] rounded-xl border inline-flex items-center justify-center shrink-0 transition-colors ${FOCUS_RING} ${
                kindFilter !== 'all' || (isLecturer && visibilityFilter !== 'any')
                  ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Active filter summary line (quiet unboxed text) */}
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[var(--text-ink-3)]">
            <span className="truncate">
              {t('files.mobile.sortSummary', { label: t(SORT_OPTIONS.find((s) => s.key === sortKey)?.labelKey ?? 'files.col.name'), order: sortAsc ? 'A–Z' : 'Z–A' })}
              {kindFilter !== 'all'
                ? ` · ${t(FILE_KIND_OPTIONS.find((k) => k.id === kindFilter)?.labelKey ?? 'files.filter.allKinds')}`
                : ''}
              {isLecturer && visibilityFilter !== 'any'
                ? ` · ${
                    visibilityFilter === 'all'
                      ? t('files.visibility.optionAll')
                      : visibilityFilter === 'sections'
                      ? t('files.visibility.optionSections')
                      : visibilityFilter === 'activities_only'
                      ? t('files.visibility.badgeActivitiesOnly')
                      : t('files.visibility.optionLecturerOnly')
                  }`
                : ''}
            </span>
            <span className="font-mono-tabular shrink-0">
              {t('files.itemCount', { count: sortedFolders.length + displayedFiles.length })}
            </span>
          </div>

          {/* Trash Banner (Lecturer) */}
          {location.kind === 'trash' && trashCount > 0 && isLecturer && (
            <div className="p-3 rounded-2xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 flex items-center justify-between gap-3">
              <p className="text-xs text-[var(--semantic-warning)] leading-snug">
                {t('files.trash.notice')}
              </p>
              <button
                type="button"
                onClick={() => emptyTrash(filterCourseId)}
                className={`min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/35 text-xs font-semibold text-[var(--semantic-warning)] whitespace-nowrap shrink-0 ${FOCUS_RING}`}
              >
                {t('files.trash.empty')}
              </button>
            </div>
          )}

          {/* File & Folder Rows */}
          {sortedFolders.length === 0 && displayedFiles.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={t('files.empty.title')}
              description={
                searchQuery || kindFilter !== 'all' || (isLecturer && visibilityFilter !== 'any')
                  ? t('files.empty.noMatch')
                  : location.kind === 'trash'
                  ? t('files.trash.isEmpty')
                  : t('files.empty.none')
              }
              action={
                searchQuery || kindFilter !== 'all' || (isLecturer && visibilityFilter !== 'any')
                  ? {
                      label: t('files.filter.reset'),
                      onClick: () => {
                        setSearchQuery('');
                        setKindFilter('all');
                        setVisibilityFilter('any');
                      },
                    }
                  : isLecturer && location.kind !== 'trash'
                  ? {
                      label: t('files.action.upload'),
                      onClick: openMobileUploadSheet,
                    }
                  : undefined
              }
            />
          ) : (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
              {/* Folders */}
              {sortedFolders.map((folder) => {
                const course = getCourseForId(folder.courseId);
                return (
                  <div
                    key={folder.id}
                    className={`flex items-center gap-2 pl-3 pr-1 ${
                      rowDensity === 'compact' ? 'min-h-[52px] py-1.5' : 'min-h-[60px] py-2'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFolder(folder)}
                      className={`flex-1 min-w-0 flex items-center gap-3 text-left min-h-[44px] rounded-xl ${FOCUS_RING}`}
                    >
                      <MacFolderIcon size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                          {folder.name}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[var(--text-ink-3)]">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: course?.accentColor ?? 'var(--brand-action)' }}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {t('files.kind.folder')}{course ? ` · ${course.code}` : ''} · {folder.createdAt}
                          </span>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActionSheetTarget({ type: 'folder', id: folder.id })}
                      aria-label={t('files.row.optionsFolder', { name: folder.name })}
                      className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
                    >
                      <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}

              {/* Files */}
              {displayedFiles.map((file) => {
                const course = getCourseForId(file.courseId);
                const selected = selectedFileIds.has(file.id);
                return (
                  <div
                    key={file.id}
                    onPointerDown={(e) => startFileLongPress(e, file.id)}
                    onPointerMove={moveFileLongPress}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                    className={`flex items-center gap-2 pl-3 pr-1 select-none transition-colors ${
                      rowDensity === 'compact' ? 'min-h-[52px] py-1.5' : 'min-h-[60px] py-2'
                    } ${selected ? 'bg-[var(--brand-tint-soft)]' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleFileRowTap(file)}
                      className={`flex-1 min-w-0 flex items-center gap-3 text-left min-h-[44px] rounded-xl ${FOCUS_RING}`}
                    >
                      {isSelecting ? (
                        selected ? (
                          <CheckSquare
                            className="w-5 h-5 text-[var(--brand-text)] shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <Square
                            className="w-5 h-5 text-[var(--text-ink-3)] shrink-0"
                            aria-hidden="true"
                          />
                        )
                      ) : (
                        <MacFileIcon kind={file.kind} size="sm" />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                            {file.name}
                          </p>
                          {file.starred && (
                            <Star
                              className="w-3.5 h-3.5 text-[var(--semantic-warning)] fill-[var(--semantic-warning)] shrink-0"
                              aria-label={t('files.location.starred')}
                            />
                          )}
                          {isLecturer && file.attachedToAI && (
                            <Sparkles
                              className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0"
                              aria-label={t('files.ai.inContext')}
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[var(--text-ink-3)] flex-wrap">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: course?.accentColor ?? 'var(--brand-action)' }}
                            aria-hidden="true"
                          />
                          <span className="font-mono-tabular shrink-0">{file.size}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{file.uploadedAt}</span>
                          {isLecturer && file.uploadedByName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">
                                {t('files.uploader.by', { name: file.uploadedByName })}
                              </span>
                            </>
                          )}
                        </div>
                        {isLecturer && !file.trashed && (
                          <div className="mt-1">
                            <FileVisibilityBadge
                              visibility={file.visibility}
                              visibleSectionIds={file.visibleSectionIds}
                              sections={courseSections[file.courseId]}
                              compact
                            />
                          </div>
                        )}
                      </div>
                    </button>

                    {!isSelecting && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => setActionSheetTarget({ type: 'file', id: file.id })}
                        aria-label={t('files.row.optionsFile', { name: file.name })}
                        className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
                      >
                        <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!isSelecting && displayedFiles.length > 0 && (
            <p className="text-center text-[11px] text-[var(--text-ink-3)] pt-1">
              {t('files.mobile.longPressHint')}
            </p>
          )}
        </div>
      )}

      {/* ======================================================
          UPLOAD FLOATING ACTION BUTTON (LECTURER ONLY)
          Above the fixed mobile bottom nav (bottom-24 right-4)
          ====================================================== */}
      {isLecturer && location.kind !== 'trash' && !isSelecting && !previewFile && (
        <button
          type="button"
          onClick={openMobileUploadSheet}
          aria-label={t('files.action.uploadFile')}
          className={`fixed bottom-24 right-4 z-30 min-w-[52px] min-h-[52px] px-4 rounded-full btn-brand shadow-lg inline-flex items-center justify-center gap-2 text-sm font-semibold active:scale-95 transition-transform ${FOCUS_RING}`}
        >
          <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('files.action.upload')}</span>
        </button>
      )}

      {/* ======================================================
          MULTI-SELECT BOTTOM ACTION BAR (ABOVE BOTTOM NAV)
          ====================================================== */}
      {isSelecting && (() => {
        const selectedIds = Array.from(selectedFileIds);
        const selectedCourseIds = new Set(
          selectedIds
            .map((id) => files.find((f) => f.id === id)?.courseId)
            .filter((cid): cid is string => Boolean(cid))
        );
        const singleBulkCourseId =
          selectedCourseIds.size === 1 ? Array.from(selectedCourseIds)[0] : null;
        return (
          <div
            role="toolbar"
            aria-label={t('files.select.toolbar')}
            className="fixed bottom-20 left-3 right-3 z-40 rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-subtle)] shadow-[var(--pill-shadow)] p-1.5 flex items-center justify-around gap-1"
          >
            {isLecturer && location.kind !== 'trash' && (
              <button
                type="button"
                disabled={!singleBulkCourseId}
                title={
                  singleBulkCourseId
                    ? t('files.visibility.action')
                    : t('files.bulk.singleCourseOnly')
                }
                onClick={() => {
                  if (!singleBulkCourseId) return;
                  setVisibilityTarget({
                    mode: 'bulk',
                    courseId: singleBulkCourseId,
                    fileIds: selectedIds,
                  });
                }}
                className={`flex-1 min-h-[44px] rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 ${FOCUS_RING}`}
              >
                <Lock className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                <span>{t('files.visibility.action')}</span>
              </button>
            )}
            {isLecturer && location.kind !== 'trash' && (
              <button
                type="button"
                onClick={() => setMoveFileIds(selectedIds)}
                className={`flex-1 min-h-[44px] rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
              >
                <FolderInput className="w-4 h-4 text-[var(--semantic-info)]" aria-hidden="true" />
                <span>{t('files.action.move')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleBulkStar}
              className={`flex-1 min-h-[44px] rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
            >
              <Star className="w-4 h-4 text-[var(--semantic-warning)]" aria-hidden="true" />
              <span>{t('files.action.star')}</span>
            </button>
            {isLecturer && location.kind !== 'trash' && (
              <button
                type="button"
                onClick={handleBulkTrash}
                className={`flex-1 min-h-[44px] rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] ${FOCUS_RING}`}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>{t('files.action.delete')}</span>
              </button>
            )}
          </div>
        );
      })()}

      {isLecturer && activeCourseScopeId && (
        <TidyFilesModal open={tidyOpen} courseId={activeCourseScopeId} onClose={() => setTidyOpen(false)} />
      )}

      {/* ======================================================
          OVERFLOW ("⋯") MENU SHEET (New folder, density, sort)
          ====================================================== */}
      {overflowMenuOpen && (
        <BottomSheet title={t('files.menu.title')} onClose={() => setOverflowMenuOpen(false)}>
          <div className="divide-y divide-[var(--border-subtle)]">
            {isLecturer && location.kind !== 'trash' && (
              <SheetActionRow
                icon={<FolderPlus className="w-5 h-5 text-[var(--semantic-info)]" />}
                label={t('files.folder.new')}
                onClick={() => {
                  setOverflowMenuOpen(false);
                  setNewFolderOpen(true);
                }}
              />
            )}
            {isLecturer && location.kind !== 'trash' && activeCourseScopeId && (
              <SheetActionRow
                icon={<WandSparkles className="w-5 h-5 text-[var(--brand-text)]" />}
                label={t('files.tidy.button')}
                onClick={() => {
                  setOverflowMenuOpen(false);
                  setTidyOpen(true);
                }}
              />
            )}
            <SheetActionRow
              icon={<ArrowDownUp className="w-5 h-5 text-[var(--text-ink-2)]" />}
              label={t('files.sort.sheetTitle')}
              onClick={() => {
                setOverflowMenuOpen(false);
                setSortSheetOpen(true);
              }}
            />
            <SheetActionRow
              icon={<SlidersHorizontal className="w-5 h-5 text-[var(--text-ink-2)]" />}
              label={rowDensity === 'normal' ? t('files.mobile.densityCompact') : t('files.mobile.densityNormal')}
              onClick={() => {
                setRowDensity((d) => (d === 'normal' ? 'compact' : 'normal'));
                setOverflowMenuOpen(false);
              }}
            />
          </div>
        </BottomSheet>
      )}

      {/* ======================================================
          SORT & FILTER BOTTOM SHEET
          ====================================================== */}
      {sortSheetOpen && (
        <BottomSheet title={t('files.sort.sheetTitle')} onClose={() => setSortSheetOpen(false)}>
          <div className="p-4 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-ink-3)]">{t('files.sort.by')}</p>
              <div className="grid grid-cols-2 gap-2">
                {SORT_OPTIONS.map((opt) => {
                  const active = sortKey === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => onSortClick(opt.key)}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${FOCUS_RING} ${
                        active
                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                      }`}
                    >
                      <span>{t(opt.labelKey)}</span>
                      {active && (
                        <span className="text-[10px] font-mono-tabular">
                          {sortAsc ? t('files.sort.asc') : t('files.sort.desc')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-ink-3)]">{t('files.filter.kind')}</p>
              <div className="flex flex-wrap gap-2">
                {FILE_KIND_OPTIONS.map((opt) => {
                  const active = kindFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setKindFilter(opt.id)}
                      className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-medium ${FOCUS_RING} ${
                        active
                          ? 'border-[var(--brand-action)] bg-[var(--brand-action)] text-[var(--on-brand)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                      }`}
                    >
                      {t(opt.labelKey)}
                    </button>
                  );
                })}
              </div>
            </div>

            {isLecturer && location.kind !== 'trash' && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--text-ink-3)]">
                  {t('files.visibility.filterLabel')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'any', label: t('files.visibility.filterAll') },
                      { id: 'all', label: t('files.visibility.optionAll') },
                      { id: 'sections', label: t('files.visibility.optionSections') },
                      { id: 'activities_only', label: t('files.visibility.badgeActivitiesOnly') },
                      { id: 'lecturer_only', label: t('files.visibility.optionLecturerOnly') },
                    ] as const
                  ).map((opt) => {
                    const active = visibilityFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setVisibilityFilter(opt.id)}
                        className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-medium ${FOCUS_RING} ${
                          active
                            ? 'border-[var(--brand-action)] bg-[var(--brand-action)] text-[var(--on-brand)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </BottomSheet>
      )}

      {/* ======================================================
          ROW ACTION BOTTOM SHEET ("⋯" on each row)
          ====================================================== */}
      {actionFile && (
        <BottomSheet title={actionFile.name} onClose={() => setActionSheetTarget(null)}>
          <div className="divide-y divide-[var(--border-subtle)]">
            <SheetActionRow
              icon={<Eye className="w-5 h-5 text-[var(--text-ink-2)]" />}
              label={t('files.action.open')}
              onClick={() => {
                const id = actionFile.id;
                setActionSheetTarget(null);
                openFilePreview(id, 'pratinjau');
              }}
            />
            <SheetActionRow
              icon={<Download className="w-5 h-5 text-[var(--text-ink-2)]" />}
              label={t('files.action.download')}
              onClick={() => {
                void downloadCourseFile(actionFile.id);
                setActionSheetTarget(null);
              }}
            />
            {isLecturer && !actionFile.trashed && (
              <SheetActionRow
                icon={<Lock className="w-5 h-5 text-[var(--brand-text)]" />}
                label={t('files.visibility.action')}
                onClick={() => {
                  setVisibilityTarget({ mode: 'single', file: actionFile });
                  setActionSheetTarget(null);
                }}
              />
            )}
            {isLecturer && !actionFile.trashed && (
              <SheetActionRow
                icon={<Pencil className="w-5 h-5 text-[var(--text-ink-2)]" />}
                label={t('files.action.rename')}
                onClick={() => {
                  setRenameTarget({ type: 'file', id: actionFile.id, value: actionFile.name });
                  setActionSheetTarget(null);
                }}
              />
            )}
            {isLecturer && !actionFile.trashed && (
              <SheetActionRow
                icon={<FolderInput className="w-5 h-5 text-[var(--semantic-info)]" />}
                label={t('files.action.move')}
                onClick={() => {
                  setMoveFileIds([actionFile.id]);
                  setActionSheetTarget(null);
                }}
              />
            )}
            <SheetActionRow
              icon={
                <Star
                  className={`w-5 h-5 ${
                    actionFile.starred
                      ? 'text-[var(--semantic-warning)] fill-[var(--semantic-warning)]'
                      : 'text-[var(--text-ink-2)]'
                  }`}
                />
              }
              label={actionFile.starred ? t('files.action.unstar') : t('files.action.star')}
              onClick={() => {
                void toggleFileStar(actionFile.id);
                setActionSheetTarget(null);
              }}
            />
            {isLecturer && (
              <SheetActionRow
                icon={<History className="w-5 h-5 text-[var(--text-ink-2)]" />}
                label={t('files.version.label', { count: actionFile.versions?.length ?? 0 })}
                onClick={() => {
                  const id = actionFile.id;
                  setActionSheetTarget(null);
                  openFilePreview(id, 'versi');
                }}
              />
            )}
            {isLecturer && !actionFile.trashed && (
              <SheetActionRow
                icon={<Sparkles className="w-5 h-5 text-[var(--semantic-success)]" />}
                label={actionFile.attachedToAI ? t('files.ai.detach') : t('files.ai.attach')}
                onClick={() => {
                  void toggleFileAIContext(actionFile.id);
                  setActionSheetTarget(null);
                }}
              />
            )}
            {isLecturer &&
              (actionFile.trashed ? (
                <>
                  <SheetActionRow
                    icon={<RotateCcw className="w-5 h-5 text-[var(--semantic-success)]" />}
                    label={t('files.action.restore')}
                    onClick={() => {
                      void restoreTrashedFile(actionFile.id);
                      setActionSheetTarget(null);
                    }}
                  />
                  <SheetActionRow
                    icon={<Trash2 className="w-5 h-5 text-[var(--semantic-danger)]" />}
                    label={t('files.action.deletePermanent')}
                    danger
                    onClick={() => {
                      void permanentlyDeleteFile(actionFile.id);
                      setActionSheetTarget(null);
                    }}
                  />
                </>
              ) : (
                <SheetActionRow
                  icon={<Trash2 className="w-5 h-5 text-[var(--semantic-danger)]" />}
                  label={t('files.action.delete')}
                  danger
                  onClick={() => {
                    void trashFile(actionFile.id);
                    setActionSheetTarget(null);
                  }}
                />
              ))}
          </div>
        </BottomSheet>
      )}

      {actionFolder && (
        <BottomSheet title={actionFolder.name} onClose={() => setActionSheetTarget(null)}>
          <div className="divide-y divide-[var(--border-subtle)]">
            <SheetActionRow
              icon={<FolderOpen className="w-5 h-5 text-[var(--semantic-info)]" />}
              label={t('files.action.open')}
              onClick={() => {
                onOpenFolder(actionFolder);
                setActionSheetTarget(null);
              }}
            />
            {isLecturer && (
              <>
                <SheetActionRow
                  icon={<Lock className="w-5 h-5 text-[var(--brand-text)]" />}
                  label={t('files.visibility.action')}
                  onClick={() => {
                    setVisibilityTarget({
                      mode: 'folder',
                      courseId: actionFolder.courseId,
                      folderId: actionFolder.id,
                      folderName: actionFolder.name,
                    });
                    setActionSheetTarget(null);
                  }}
                />
                <SheetActionRow
                  icon={<Pencil className="w-5 h-5 text-[var(--text-ink-2)]" />}
                  label={t('files.action.rename')}
                  onClick={() => {
                    setRenameTarget({
                      type: 'folder',
                      id: actionFolder.id,
                      value: actionFolder.name,
                    });
                    setActionSheetTarget(null);
                  }}
                />
                <SheetActionRow
                  icon={<Trash2 className="w-5 h-5 text-[var(--semantic-danger)]" />}
                  label={t('files.action.delete')}
                  danger
                  onClick={() => {
                    void deleteFolder(actionFolder.id);
                    setActionSheetTarget(null);
                  }}
                />
              </>
            )}
          </div>
        </BottomSheet>
      )}

      {/* ======================================================
          FOLDER PICKER BOTTOM SHEET ("Pindahkan")
          ====================================================== */}
      {moveFileIds && isLecturer && (
        <BottomSheet
          title={
            moveFileIds.length > 1
              ? t('files.move.titleMany', { count: moveFileIds.length })
              : t('files.move.title')
          }
          onClose={() => setMoveFileIds(null)}
        >
          <div className="max-h-[60vh] overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {(filterCourseId
              ? courses.filter((c) => c.id === filterCourseId)
              : courses
            ).map((course) => (
              <button
                key={`root-${course.id}`}
                type="button"
                onClick={() => handleMoveToDestination(null, course.id)}
                className={`w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <HardDrive className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                  <span className="text-sm font-medium text-[var(--text-ink)] truncate">
                    {t('files.location.courseRootOf', { code: course.code })}
                  </span>
                </span>
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: course.accentColor || 'var(--brand-action)' }}
                  aria-hidden="true"
                />
              </button>
            ))}

            {folders
              .filter((fl) => !filterCourseId || fl.courseId === filterCourseId)
              .map((fl) => {
                const course = getCourseForId(fl.courseId);
                return (
                  <button
                    key={fl.id}
                    type="button"
                    onClick={() => handleMoveToDestination(fl.id, fl.courseId)}
                    className={`w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <MacFolderIcon size="sm" />
                      <span className="text-sm font-medium text-[var(--text-ink)] truncate">
                        {fl.name}
                      </span>
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                      {course?.code}
                    </span>
                  </button>
                );
              })}
          </div>
        </BottomSheet>
      )}

      {/* ======================================================
          RENAME SHEET
          ====================================================== */}
      {renameTarget && isLecturer && (
        <BottomSheet title={t('files.action.rename')} onClose={() => setRenameTarget(null)}>
          <form onSubmit={handleCommitRename} className="p-4 space-y-3">
            <label htmlFor="mobile-rename-input" className="block text-xs font-medium text-[var(--text-ink-2)]">
              {t('files.rename.newName')}
            </label>
            <input
              id="mobile-rename-input"
              autoFocus
              required
              value={renameTarget.value}
              onChange={(e) =>
                setRenameTarget((prev) => (prev ? { ...prev, value: e.target.value } : null))
              }
              className={`w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] ${FOCUS_RING}`}
            />
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className={`flex-1 min-h-[44px] rounded-xl bg-[var(--bg-surface-2)] text-sm font-semibold text-[var(--text-ink)] ${FOCUS_RING}`}
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className={`flex-1 min-h-[44px] rounded-xl btn-brand text-sm font-semibold ${FOCUS_RING}`}
              >
                {t('common.save')}
              </button>
            </div>
          </form>
        </BottomSheet>
      )}

      {/* ======================================================
          NEW FOLDER SHEET (LECTURER ONLY)
          ====================================================== */}
      {newFolderOpen && isLecturer && (
        <BottomSheet title={t('files.folder.new')} onClose={() => setNewFolderOpen(false)}>
          <form onSubmit={handleCreateFolderSubmit} className="p-4 space-y-3">
            <label htmlFor="mobile-new-folder-input" className="block text-xs font-medium text-[var(--text-ink-2)]">
              {t('files.folder.name')}
            </label>
            <input
              id="mobile-new-folder-input"
              autoFocus
              required
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={t('files.folder.namePlaceholder')}
              className={`w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] ${FOCUS_RING}`}
            />
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setNewFolderOpen(false);
                  setNewFolderName('');
                }}
                className={`flex-1 min-h-[44px] rounded-xl bg-[var(--bg-surface-2)] text-sm font-semibold text-[var(--text-ink)] ${FOCUS_RING}`}
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className={`flex-1 min-h-[44px] rounded-xl btn-brand text-sm font-semibold ${FOCUS_RING}`}
              >
                {t('files.folder.create')}
              </button>
            </div>
          </form>
        </BottomSheet>
      )}

      {/* ======================================================
          UPLOAD BOTTOM SHEET (LECTURER ONLY)
          ====================================================== */}
      {uploadOpen && isLecturer && (() => {
        const targetUploadCourseId = activeCourseScopeId ?? uploadCourseId;
        const uploadCourseSections = courseSections[targetUploadCourseId] ?? [];
        return (
          <BottomSheet title={t('files.action.uploadFile')} onClose={() => setUploadOpen(false)}>
            <form onSubmit={handleMobileUploadSubmit} className="p-4 space-y-3.5 max-h-[75vh] overflow-y-auto">
              {!activeCourseScopeId && (
                <div>
                  <label htmlFor="mobile-upload-course" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    {t('files.info.course')}
                  </label>
                  <Select
                    id="mobile-upload-course"
                    value={uploadCourseId}
                    onChange={(e) => {
                      setUploadCourseId(e.target.value);
                      setUploadVisibleSectionIds([]);
                    }}
                    className={`w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] ${FOCUS_RING}`}
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.title}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <label className="flex flex-col items-center justify-center gap-1.5 p-5 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] cursor-pointer text-xs text-[var(--text-ink-2)] text-center focus-within:ring-2 focus-within:ring-[var(--brand-action)] focus-within:ring-offset-2 focus-within:ring-offset-[var(--bg-surface)]">
                <Upload className="w-5 h-5 text-[var(--brand-text)]" aria-hidden="true" />
                <span className="font-medium break-all">
                  {uploadName || t('files.upload.chooseFile')}
                </span>
                <input
                  type="file"
                  className="sr-only"
                  onChange={(e) => handleMobileFilePicker(e.target.files?.[0])}
                />
              </label>

              <div className="space-y-3">
                <div>
                  <label htmlFor="mobile-upload-name" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    {t('files.upload.fileName')}
                  </label>
                  <input
                    id="mobile-upload-name"
                    required
                    value={uploadName}
                    onChange={(e) => {
                      setUploadName(e.target.value);
                      setUploadKind(detectFileKind(e.target.value));
                    }}
                    placeholder={t('files.mobile.uploadNamePlaceholder')}
                    className={`w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] ${FOCUS_RING}`}
                  />
                </div>

                <div>
                  <label htmlFor="mobile-upload-kind" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    {t('files.col.kind')}
                  </label>
                  <Select
                    id="mobile-upload-kind"
                    value={uploadKind}
                    onChange={(e) => setUploadKind(e.target.value as CourseFileKind)}
                    className={`w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] ${FOCUS_RING}`}
                  >
                    <option value="pdf">{t('files.kind.pdf')}</option>
                    <option value="doc">{t('files.kind.doc')}</option>
                    <option value="slides">{t('files.kind.slides')}</option>
                    <option value="dataset">{t('files.kind.dataset')}</option>
                    <option value="image">{t('files.kind.image')}</option>
                    <option value="audio">{t('files.kind.audio')}</option>
                  </Select>
                </div>

                {/* Visibility picker (defaults to lecturer_only) */}
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[var(--text-ink-2)]">
                    {t('files.visibility.label')}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {(
                      [
                        {
                          value: 'lecturer_only',
                          label: t('files.visibility.optionLecturerOnly'),
                          icon: Lock,
                        },
                        {
                          value: 'activities_only',
                          label: t('files.visibility.optionActivitiesOnly'),
                          icon: BookOpen,
                        },
                        {
                          value: 'all',
                          label: t('files.visibility.optionAll'),
                          icon: Globe,
                        },
                        {
                          value: 'sections',
                          label: t('files.visibility.optionSections'),
                          icon: Users,
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = uploadVisibility === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setUploadVisibility(opt.value)}
                          className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${FOCUS_RING} ${
                            active
                              ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{opt.label}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                  {uploadVisibility === 'sections' && (
                    <div className="pt-1">
                      {uploadCourseSections.length === 0 ? (
                        <p className="text-xs text-[var(--text-ink-3)]">
                          {t('files.visibility.noSectionsInCourse')}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {uploadCourseSections.map((sec) => {
                            const picked = uploadVisibleSectionIds.includes(sec.id);
                            return (
                              <button
                                key={sec.id}
                                type="button"
                                onClick={() =>
                                  setUploadVisibleSectionIds((prev) =>
                                    prev.includes(sec.id)
                                      ? prev.filter((id) => id !== sec.id)
                                      : [...prev, sec.id]
                                  )
                                }
                                className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${FOCUS_RING} ${
                                  picked
                                    ? 'border-[var(--brand-action)] bg-[var(--brand-action)] text-[var(--on-brand)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)]'
                                }`}
                              >
                                <span>{sec.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="mobile-upload-text" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    {t('files.upload.textLabelOptional')}
                  </label>
                  <textarea
                    id="mobile-upload-text"
                    rows={3}
                    value={uploadText}
                    onChange={(e) => setUploadText(e.target.value)}
                    placeholder={t('files.upload.textPlaceholder')}
                    className={`w-full p-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-xs font-mono-tabular text-[var(--text-ink)] ${FOCUS_RING}`}
                  />
                </div>
              </div>

              {currentFolderId === null && (
                <AutoFolderCheckbox checked={uploadAutoFolder} onChange={setUploadAutoFolder} fileName={uploadName} />
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className={`flex-1 min-h-[44px] rounded-xl bg-[var(--bg-surface-2)] text-sm font-semibold text-[var(--text-ink)] ${FOCUS_RING}`}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={
                    uploading ||
                    (uploadVisibility === 'sections' && uploadVisibleSectionIds.length === 0)
                  }
                  className={`flex-1 min-h-[44px] rounded-xl btn-brand text-sm font-semibold disabled:opacity-50 ${FOCUS_RING}`}
                >
                  {uploading ? t('files.upload.uploading') : t('files.action.upload')}
                </button>
              </div>
            </form>
          </BottomSheet>
        );
      })()}

      {/* ======================================================
          FULL-SCREEN PREVIEW (Pratinjau | Versi | Info)
          ====================================================== */}
      <AnimatePresence>
      {previewFile && (() => {
        const course = getCourseForId(previewFile.courseId);
        const folderName = previewFile.folderId
          ? folders.find((f) => f.id === previewFile.folderId)?.name ?? t('files.location.root')
          : t('files.location.root');

        return (
          <motion.div
            key={previewFile.id}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={DRAWER_SPRING}
            role="dialog"
            aria-modal="true"
            aria-label={t('files.preview.label', { name: previewFile.name })}
            className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--bg-canvas)] flex flex-col"
          >
            {/* Preview Header */}
            <div className="px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewFileId(null)}
                aria-label={t('files.preview.close')}
                className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-2 min-w-0 flex-1">
                <MacFileIcon kind={previewFile.kind} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                    {previewFile.name}
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] truncate">
                    {course?.code} · {previewFile.size}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    openPreview({
                      kind: 'courseFile',
                      fileId: previewFile.id,
                      fileName: previewFile.name,
                      subtitle: `${course?.code ?? ''} · ${previewFile.size}`,
                      extractedText: isLecturer ? previewFile.extractedText : undefined,
                      onDownload: () => void downloadCourseFile(previewFile.id),
                    })
                  }
                  aria-label={t('preview.action.openFullscreen')}
                  className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
                >
                  <Maximize2 className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleFileStar(previewFile.id)}
                  aria-label={previewFile.starred ? t('files.action.unstar') : t('files.action.addStar')}
                  className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
                >
                  <Star
                    className={`w-4 h-4 ${
                      previewFile.starred
                        ? 'text-[var(--semantic-warning)] fill-[var(--semantic-warning)]'
                        : 'text-[var(--text-ink-3)]'
                    }`}
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => void downloadCourseFile(previewFile.id)}
                  aria-label={t('files.action.downloadFile')}
                  className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Segmented Tab Bar: Pratinjau | (Versi for lecturer) | Info */}
            {(() => {
              const effectivePreviewTab: PreviewTab =
                !isLecturer && previewTab === 'versi' ? 'pratinjau' : previewTab;
              const previewVersions = previewFile.versions ?? [];
              const previewTabs: { id: PreviewTab; label: string; icon: typeof Eye }[] = isLecturer
                ? [
                    { id: 'pratinjau', label: t('files.preview.tabPreview'), icon: Eye },
                    { id: 'versi', label: t('files.version.label', { count: previewVersions.length }), icon: History },
                    { id: 'info', label: t('files.preview.tabInfo'), icon: Info },
                  ]
                : [
                    { id: 'pratinjau', label: t('files.preview.tabPreview'), icon: Eye },
                    { id: 'info', label: t('files.preview.tabInfo'), icon: Info },
                  ];

              return (
                <>
                  <div
                    role="tablist"
                    aria-label={t('files.preview.sections')}
                    className={`px-4 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] grid gap-1 shrink-0 ${
                      isLecturer ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {previewTabs.map((tab) => {
                      const Icon = tab.icon;
                      const active = effectivePreviewTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setPreviewTab(tab.id)}
                          className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${FOCUS_RING} ${
                            active
                              ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                              : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Scrollable Tab Panel */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {effectivePreviewTab === 'pratinjau' && (
                      <>
                        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden flex flex-col min-h-[320px]">
                          <FilePreviewBody
                            compact
                            keyboardEnabled={false}
                            target={{
                              kind: 'courseFile',
                              fileId: previewFile.id,
                              fileName: previewFile.name,
                              subtitle: `${course?.code ?? ''} · ${previewFile.size}`,
                              extractedText: isLecturer ? previewFile.extractedText : undefined,
                            }}
                            onDownload={() => void downloadCourseFile(previewFile.id)}
                          />
                        </div>

                        {isLecturer && (
                          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-[var(--text-ink-3)]">
                                {t('files.preview.content')}
                              </p>
                              {!previewFile.trashed && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingText((v) => !v);
                                    setDraftText(previewFile.extractedText ?? '');
                                  }}
                                  className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] ${FOCUS_RING}`}
                                >
                                  {editingText ? t('common.cancel') : t('files.version.edit')}
                                </button>
                              )}
                            </div>

                            {editingText ? (
                              <div className="space-y-2.5">
                                <textarea
                                  rows={6}
                                  value={draftText}
                                  onChange={(e) => setDraftText(e.target.value)}
                                  className={`w-full p-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-xs font-mono-tabular text-[var(--text-ink)] ${FOCUS_RING}`}
                                />
                                <input
                                  value={verLabel}
                                  onChange={(e) => setVerLabel(e.target.value)}
                                  placeholder={t('files.version.labelPlaceholder')}
                                  className={`w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] ${FOCUS_RING}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    void snapshotFileVersion(
                                      previewFile.id,
                                      verLabel || 'Catatan diperbarui',
                                      draftText
                                    );
                                    setEditingText(false);
                                  }}
                                  className={`w-full min-h-[44px] rounded-xl btn-brand text-sm font-semibold ${FOCUS_RING}`}
                                >
                                  {t('files.version.saveNew')}
                                </button>
                              </div>
                            ) : (
                              <p className="text-sm text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed break-words">
                                {previewFile.extractedText || t('files.preview.noText')}
                              </p>
                            )}
                          </div>
                        )}

                        {/* AI Teaching Suggestions (Lecturer only) */}
                        {isLecturer && (previewFile.aiSuggestions || !previewFile.trashed) && (
                          <div className="bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25 rounded-2xl p-4 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-[var(--text-ink)]">
                                {t('files.ai.activitySuggestions')}
                              </p>
                              {!previewFile.trashed && (
                                <button
                                  type="button"
                                  disabled={aiBusyId === previewFile.id}
                                  onClick={() => void onGetAiSuggestions(previewFile)}
                                  className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface)]/70 disabled:opacity-50 ${FOCUS_RING}`}
                                >
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{aiBusyId === previewFile.id ? t('files.ai.drafting') : t('files.ai.generate')}</span>
                                </button>
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                              {previewFile.aiSuggestions || t('files.ai.hint')}
                            </p>
                          </div>
                        )}
                      </>
                    )}

                    {isLecturer && effectivePreviewTab === 'versi' && (
                      previewVersions.length === 0 ? (
                        <EmptyState
                          compact
                          icon={History}
                          title={t('files.version.emptyTitle')}
                          description={t('files.version.emptyDescription')}
                        />
                      ) : (
                        <div className="space-y-2.5">
                          {previewVersions.map((ver) => (
                            <div
                              key={ver.id}
                              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-3.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                                  {ver.label}
                                </p>
                                <p className="text-xs font-mono-tabular text-[var(--text-ink-3)] mt-0.5">
                                  {ver.savedAt} · {ver.size}
                                </p>
                              </div>
                              {!previewFile.trashed && (
                                <button
                                  type="button"
                                  onClick={() => void restoreFileVersion(previewFile.id, ver.id)}
                                  className={`min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)] inline-flex items-center gap-1.5 shrink-0 ${FOCUS_RING}`}
                                >
                                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('files.action.restore')}</span>
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )
                    )}

                    {effectivePreviewTab === 'info' && (
                      <div className="space-y-4">
                        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl divide-y divide-[var(--border-subtle)] text-sm">
                          <InfoRow
                            label={t('files.info.course')}
                            value={
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: course?.accentColor ?? 'var(--brand-action)' }}
                                  aria-hidden="true"
                                />
                                <span className="font-mono-tabular">{course?.code ?? '—'}</span>
                              </span>
                            }
                          />
                          <InfoRow label={t('files.kind.folder')} value={folderName} />
                          <InfoRow label={t('files.col.kind')} value={t(FILE_KIND_DETAIL_LABEL_KEYS[previewFile.kind])} />
                          <InfoRow
                            label={t('files.col.size')}
                            value={<span className="font-mono-tabular">{previewFile.size}</span>}
                          />
                          <InfoRow label={t('files.info.uploaded')} value={previewFile.uploadedAt} />
                          {isLecturer && previewFile.uploadedByName && (
                            <InfoRow
                              label={t('files.uploader.label')}
                              value={previewFile.uploadedByName}
                            />
                          )}
                          {isLecturer && !previewFile.trashed && (
                            <div className="px-4 py-3 flex items-center justify-between gap-3">
                              <span className="text-xs text-[var(--text-ink-3)]">
                                {t('files.visibility.label')}
                              </span>
                              <FileVisibilityBadge
                                visibility={previewFile.visibility}
                                visibleSectionIds={previewFile.visibleSectionIds}
                                sections={courseSections[previewFile.courseId]}
                                onClick={() =>
                                  setVisibilityTarget({ mode: 'single', file: previewFile })
                                }
                              />
                            </div>
                          )}
                          <InfoRow
                            label={t('files.version.versions')}
                            value={
                              <span className="font-mono-tabular">
                                {previewFile.versionCount ?? previewVersions.length}
                              </span>
                            }
                          />
                          {!isLecturer && previewFile.latestVersionLabel && (
                            <InfoRow
                              label={t('files.version.latest')}
                              value={previewFile.latestVersionLabel}
                            />
                          )}
                          {isLecturer && (
                            <div className="px-4 py-3 flex items-center justify-between gap-3">
                              <span className="text-xs text-[var(--text-ink-3)]">
                                {t('files.location.aiContext')}
                              </span>
                              {!previewFile.trashed ? (
                                <button
                                  type="button"
                                  onClick={() => void toggleFileAIContext(previewFile.id)}
                                  className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${FOCUS_RING} ${
                                    previewFile.attachedToAI
                                      ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                      : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                                  }`}
                                >
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{previewFile.attachedToAI ? t('files.ai.active') : t('files.ai.off')}</span>
                                </button>
                              ) : (
                                <span className="text-xs font-medium text-[var(--text-ink)]">
                                  {previewFile.attachedToAI ? t('files.ai.active') : t('files.ai.off')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Tags (Lecturer only) */}
                        {isLecturer && (
                          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 space-y-2.5">
                            <p className="text-xs font-semibold text-[var(--text-ink-3)]">
                              {t('files.tags.title')}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {FINDER_TAGS.map((tag) => {
                                const active = previewFile.tags?.includes(tag.color);
                                return (
                                  <button
                                    key={tag.color}
                                    type="button"
                                    disabled={previewFile.trashed}
                                    onClick={() => void toggleFileTag(previewFile.id, tag.color)}
                                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-75 ${FOCUS_RING} ${
                                      active
                                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--text-ink)] font-semibold'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                                    }`}
                                  >
                                    <span className={`w-2.5 h-2.5 rounded-full ${tag.dotClass}`} aria-hidden="true" />
                                    <span>{t(tag.labelKey)}</span>
                                    {active && <Check className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </motion.div>
        );
      })()}
      </AnimatePresence>

      {isLecturer && (
        <FileVisibilityModal
          target={visibilityTarget}
          onClose={() => setVisibilityTarget(null)}
          onApplied={() => setSelectedFileIds(new Set())}
        />
      )}
    </div>
  );
};

/* ======================================================
   LOCAL MOBILE UI SUB-COMPONENTS (Semantic Tokens Only)
   ====================================================== */

const LocationRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  count?: number;
  onClick: () => void;
}> = ({ icon, label, subtitle, count, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)] active:bg-[var(--bg-surface-3)] transition-colors ${FOCUS_RING}`}
  >
    <span className="flex items-center gap-3 min-w-0 flex-1">
      <span className="w-8 h-8 rounded-xl bg-[var(--bg-surface-2)] flex items-center justify-center shrink-0">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--text-ink)] truncate">{label}</span>
        {subtitle && (
          <span className="block text-xs text-[var(--text-ink-3)] truncate">{subtitle}</span>
        )}
      </span>
    </span>
    <span className="flex items-center gap-2 shrink-0">
      {count !== undefined && (
        <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">{count}</span>
      )}
      <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)]" aria-hidden="true" />
    </span>
  </button>
);

const BottomSheet: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, onClose, children }) => {
  const t = useT();
  const { reducedMotion } = useMotionPreference();
  return (
  <motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    transition={reducedMotion ? { duration: 0.01 } : FAST_TRANSITION}
    role="dialog"
    aria-modal="true"
    aria-label={title}
    className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-end justify-center"
    onClick={onClose}
  >
    <motion.div
      initial={reducedMotion ? { opacity: 0 } : { y: '100%' }}
      animate={reducedMotion ? { opacity: 1 } : { y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { y: '100%' }}
      transition={reducedMotion ? { duration: 0.01 } : DRAWER_SPRING}
      className="w-full max-w-lg bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] rounded-t-3xl shadow-2xl overflow-hidden pb-6"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="pt-3 pb-1 flex justify-center" aria-hidden="true">
        <div className="w-10 h-1.5 rounded-full bg-[var(--border-strong)]" />
      </div>
      <div className="px-4 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className={`min-w-[44px] min-h-[44px] -mr-2 rounded-xl inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] ${FOCUS_RING}`}
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
      {children}
    </motion.div>
  </motion.div>
  );
};

const SheetActionRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}> = ({ icon, label, danger, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full min-h-[50px] px-4 py-2.5 flex items-center gap-3 text-left text-sm font-medium transition-colors ${FOCUS_RING} ${
      danger
        ? 'text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]'
        : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
    }`}
  >
    <span className="shrink-0" aria-hidden="true">
      {icon}
    </span>
    <span className="truncate">{label}</span>
  </button>
);

const InfoRow: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="px-4 py-3 flex items-center justify-between gap-3">
    <span className="text-xs text-[var(--text-ink-3)] shrink-0">{label}</span>
    <span className="text-xs font-medium text-[var(--text-ink)] text-right truncate">{value}</span>
  </div>
);
