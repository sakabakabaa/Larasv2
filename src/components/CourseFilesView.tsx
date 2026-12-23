import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Download,
  Eye,
  FileText,
  FolderInput,
  FolderPlus,
  Globe,
  HardDrive,
  History,
  LayoutGrid,
  List,
  Lock,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Plus,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Users,
  X,
  WandSparkles,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import {
  CourseFile,
  CourseFileKind,
  CourseFileVisibility,
  CourseFolder,
  FileTagColor,
} from '../types/lms';
import type { FileUsageReference } from '../shared/fileVisibility';
import { api, generateRequestId, unwrapResult } from '../data/api';
import { FILE_KIND_LABEL_KEYS, FINDER_TAGS, getTagMeta, MacFileIcon, MacFolderIcon } from './FinderIcons';
import { useT } from '../i18n';
import { CourseFilesMobile, useIsDesktopLg } from './CourseFilesMobile';
import { FolderSnapshotsModal } from './files/FolderSnapshotsModal';
import { TidyFilesModal } from './files/TidyFilesModal';
import { AutoFolderCheckbox } from './files/AutoFolderCheckbox';
import { FileVisibilityBadge } from './files/FileVisibilityBadge';
import { FileVisibilityModal, type FileVisibilityTarget } from './files/FileVisibilityModal';
import { FilePreviewBody } from './preview/FilePreviewBody';
import { ForbiddenState, LogoLoader } from './states';
import {
  AnimatedAccordion,
  AnimatedModal,
  FAST_TRANSITION,
} from './motion';
import {
  PanelHeader,
  PanelToggle,
  SegmentedControl,
  ToolbarPrimaryButton,
  ToolbarSearchInput,
  ToolbarTitle,
  useWorkspacePanelState,
  WorkspacePanel,
  WorkspaceShell,
  WorkspaceToolbar,
  WS_CONTROL_H,
  WS_CONTROL_RADIUS,
} from './workspace';
import { FilterButton, FilterOptionList, FilterSection, Select } from './ui/controls';

interface CourseFilesViewProps {
  filterCourseId?: string;
  embedded?: boolean;
}

type ViewMode = 'icons' | 'list' | 'columns';
type SortKey = 'name' | 'date' | 'size' | 'kind';
type SidebarLocation =
  | { kind: 'all' }
  | { kind: 'recents' }
  | { kind: 'starred' }
  | { kind: 'ai_context' }
  | { kind: 'trash' }
  | { kind: 'course'; courseId: string }
  | { kind: 'tag'; tag: FileTagColor };

interface FinderSelection {
  type: 'file' | 'folder';
  id: string;
}

interface ContextMenuState {
  x: number;
  y: number;
  target: FinderSelection;
}

function parseSizeBytes(sizeLabel: string): number {
  const m = sizeLabel.match(/([\d.]+)\s*(B|KB|MB|GB)/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  if (unit === 'GB') return val * 1e9;
  if (unit === 'MB') return val * 1e6;
  if (unit === 'KB') return val * 1e3;
  return val;
}

function parseUploadedDate(dateLabel: string): number {
  const parsed = Date.parse(dateLabel);
  return Number.isNaN(parsed) ? 0 : parsed;
}

const FILE_KIND_OPTIONS: CourseFileKind[] = ['pdf', 'doc', 'slides', 'dataset', 'image', 'audio'];

function detectFileKind(fileName: string): CourseFileKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.ppt') || lower.endsWith('.pptx') || lower.endsWith('.key')) return 'slides';
  if (lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.json')) return 'dataset';
  if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp'))
    return 'image';
  if (lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.m4a')) return 'audio';
  return 'doc';
}

export const CourseFilesView: React.FC<CourseFilesViewProps> = ({
  filterCourseId,
  embedded = false,
}) => {
  const {
    role,
    courses,
    courseSectionsByCourse: courseSections,
    files,
    folders,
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
    setFileAISuggestions,
    checkFilesUsage,
    navigate,
    pushToast,
    refreshWorkspace,
    workspaceLoading,
  } = useLMS();

  const isLecturer = role === 'dosen';
  const t = useT();
  const { reducedMotion } = useMotionPreference();

  const isDesktop = useIsDesktopLg();

  const initialLocation: SidebarLocation = filterCourseId
    ? { kind: 'course', courseId: filterCourseId }
    : { kind: 'all' };

  // Navigation history stack (Finder Back / Forward)
  const [navStack, setNavStack] = useState<{ loc: SidebarLocation; folderId: string | null }[]>([
    { loc: initialLocation, folderId: null },
  ]);
  const [navIdx, setNavIdx] = useState(0);

  const currentNav = navStack[navIdx];
  const location = currentNav.loc;
  const currentFolderId = currentNav.folderId;

  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'any' | CourseFileVisibility>('any');
  const [kindFilter, setKindFilter] = useState<'any' | CourseFileKind>('any');
  const [filterPopover, setFilterPopover] = useState<{ top: number; right: number } | null>(null);
  const [createMenu, setCreateMenu] = useState<{ top: number; right: number } | null>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const createBtnRef = useRef<HTMLButtonElement>(null);
  const [visibilityModalTarget, setVisibilityModalTarget] = useState<FileVisibilityTarget | null>(null);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const leftPanel = useWorkspacePanelState({
    storageKey: embedded ? undefined : 'larasv2:ws:files:left',
    defaultOpen: true,
  });
  const rightPanel = useWorkspacePanelState({
    storageKey: embedded ? undefined : 'larasv2:ws:files:right',
    defaultOpen: true,
  });
  const [selection, setSelection] = useState<FinderSelection | null>(null);
  const [quickLookFileId, setQuickLookFileId] = useState<string | null>(null);
  const [quickLookTab, setQuickLookTab] = useState<'document' | 'details'>('document');
  const [quickLookExpanded, setQuickLookExpanded] = useState(false);

  useEffect(() => {
    setQuickLookTab('document');
    if (!quickLookFileId) {
      setQuickLookExpanded(false);
    }
  }, [quickLookFileId]);

  // Inline rename state
  const [renaming, setRenaming] = useState<{ type: 'file' | 'folder'; id: string; value: string } | null>(null);

  // New folder modal / inline bar
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [tidyOpen, setTidyOpen] = useState(false);
  const [uploadAutoFolder, setUploadAutoFolder] = useState(true);

  // Upload drawer modal (defaults to Lecturer only / draft, supports multi-file)
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadCourseId, setUploadCourseId] = useState(filterCourseId ?? courses[0]?.id ?? '');
  const [uploadQueuedFiles, setUploadQueuedFiles] = useState<File[]>([]);
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [uploadName, setUploadName] = useState('');
  const [uploadKind, setUploadKind] = useState<CourseFileKind>('pdf');
  const [uploadSize, setUploadSize] = useState('340 KB');
  const [uploadText, setUploadText] = useState('');
  const [uploadMimeType, setUploadMimeType] = useState<string>('text/plain');
  const [uploadBase64, setUploadBase64] = useState<string | undefined>(undefined);
  const [uploadVisibility, setUploadVisibility] = useState<CourseFileVisibility>('lecturer_only');
  const [uploadSectionIds, setUploadSectionIds] = useState<string[]>([]);

  // Move-to modal (single file or bulk selection)
  const [moveTargetFile, setMoveTargetFile] = useState<CourseFile | null>(null);
  const [bulkMoveTarget, setBulkMoveTarget] = useState<{ courseId: string; fileIds: string[] } | null>(null);

  // Right-click context menu
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Drag & drop state
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [osDropActive, setOsDropActive] = useState(false);

  // Inspector editing, AI & usage references state
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [verLabel, setVerLabel] = useState('');
  const [fileUsageRefs, setFileUsageRefs] = useState<FileUsageReference[]>([]);
  const [fileUsageLoading, setFileUsageLoading] = useState(false);

  const finderRootRef = useRef<HTMLDivElement>(null);

  // Reset navigation when embedded courseId changes
  useEffect(() => {
    if (filterCourseId) {
      setNavStack([{ loc: { kind: 'course', courseId: filterCourseId }, folderId: null }]);
      setNavIdx(0);
      setSelection(null);
      setBulkSelectedIds([]);
      setUploadCourseId(filterCourseId);
    }
  }, [filterCourseId]);

  // Close context menu and toolbar popovers on outside click
  useEffect(() => {
    const close = () => {
      setContextMenu(null);
      setFilterPopover(null);
      setCreateMenu(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const pushNav = (loc: SidebarLocation, folderId: string | null) => {
    const nextStack = navStack.slice(0, navIdx + 1);
    nextStack.push({ loc, folderId });
    setNavStack(nextStack);
    setNavIdx(nextStack.length - 1);
    setSelection(null);
    setBulkSelectedIds([]);
    setRenaming(null);
  };

  const canGoBack = navIdx > 0;
  const canGoForward = navIdx < navStack.length - 1;

  const activeCourseScopeId =
    filterCourseId ??
    (location.kind === 'course'
      ? location.courseId
      : currentFolderId
      ? folders.find((f) => f.id === currentFolderId)?.courseId
      : undefined);

  // Build folder ancestry chain for Breadcrumb Path Bar & Miller Columns
  const folderAncestry = useMemo<CourseFolder[]>(() => {
    const chain: CourseFolder[] = [];
    let cursor = currentFolderId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const found = folders.find((f) => f.id === cursor);
      if (!found) break;
      chain.unshift(found);
      cursor = found.parentId;
    }
    return chain;
  }, [currentFolderId, folders]);

  // Scoped base datasets
  const scopedFiles = useMemo(
    () => files.filter((f) => !filterCourseId || f.courseId === filterCourseId),
    [files, filterCourseId]
  );

  const scopedFolders = useMemo(
    () => folders.filter((f) => !filterCourseId || f.courseId === filterCourseId),
    [folders, filterCourseId]
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    (isLecturer && visibilityFilter !== 'any') ||
    kindFilter !== 'any';

  const activeFilterCount =
    (isLecturer && location.kind !== 'trash' && visibilityFilter !== 'any' ? 1 : 0) +
    (kindFilter !== 'any' ? 1 : 0);

  const resetAllFilters = () => {
    setSearchQuery('');
    setVisibilityFilter('any');
    setKindFilter('any');
  };

  // Compute visible folders & files in current directory / smart view
  const { visibleFolders, visibleFiles } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const isSearching = q.length > 0;
    const matchesSearch = (f: CourseFile) =>
      !isSearching || `${f.name} ${f.extractedText ?? ''}`.toLowerCase().includes(q);
    const matchesVisibility = (f: CourseFile) =>
      !isLecturer || visibilityFilter === 'any' || (f.visibility ?? 'all') === visibilityFilter;
    const matchesKind = (f: CourseFile) =>
      kindFilter === 'any' || f.kind === kindFilter;

    // Smart views (Recents, Starred, AI Context, Tag, Trash) show flat matching files
    if (location.kind === 'trash') {
      const list = isLecturer
        ? scopedFiles.filter((f) => f.trashed && matchesSearch(f) && matchesKind(f))
        : [];
      return { visibleFolders: [] as CourseFolder[], visibleFiles: list };
    }

    const activeFiles = scopedFiles.filter(
      (f) => !f.trashed && matchesVisibility(f) && matchesKind(f)
    );

    if (location.kind === 'recents') {
      const list = activeFiles.filter(matchesSearch);
      return { visibleFolders: [] as CourseFolder[], visibleFiles: list };
    }

    if (location.kind === 'starred') {
      const flds =
        kindFilter === 'any'
          ? scopedFolders.filter(
              (fl) => fl.starred && (!isSearching || fl.name.toLowerCase().includes(q))
            )
          : [];
      const fls = activeFiles.filter((f) => f.starred && matchesSearch(f));
      return { visibleFolders: flds, visibleFiles: fls };
    }

    if (location.kind === 'ai_context') {
      const fls = isLecturer
        ? activeFiles.filter((f) => Boolean(f.attachedToAI) && matchesSearch(f))
        : [];
      return { visibleFolders: [] as CourseFolder[], visibleFiles: fls };
    }

    if (location.kind === 'tag') {
      const fls = isLecturer
        ? activeFiles.filter((f) => f.tags?.includes(location.tag) && matchesSearch(f))
        : [];
      return { visibleFolders: [] as CourseFolder[], visibleFiles: fls };
    }

    // Hierarchical Browse (All Courses or Specific Course + Folder)
    const courseFilterId = location.kind === 'course' ? location.courseId : filterCourseId;

    if (isSearching || (isLecturer && visibilityFilter !== 'any') || kindFilter !== 'any') {
      const flds =
        isSearching && kindFilter === 'any'
          ? scopedFolders.filter(
              (fl) => (!courseFilterId || fl.courseId === courseFilterId) && fl.name.toLowerCase().includes(q)
            )
          : [];
      const fls = activeFiles.filter(
        (f) =>
          (!courseFilterId || f.courseId === courseFilterId) &&
          (isSearching || currentFolderId === null || f.folderId === currentFolderId) &&
          matchesSearch(f)
      );
      return { visibleFolders: flds, visibleFiles: fls };
    }

    const flds = scopedFolders.filter(
      (fl) =>
        (!courseFilterId || fl.courseId === courseFilterId) && fl.parentId === currentFolderId
    );
    const fls = activeFiles.filter(
      (f) =>
        (!courseFilterId || f.courseId === courseFilterId) && f.folderId === currentFolderId
    );

    return { visibleFolders: flds, visibleFiles: fls };
  }, [scopedFiles, scopedFolders, location, currentFolderId, searchQuery, filterCourseId, isLecturer, visibilityFilter, kindFilter]);

  const compareFiles = useMemo(() => {
    return (a: CourseFile, b: CourseFile) => {
      let cmp = 0;
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      else if (sortKey === 'kind') cmp = a.kind.localeCompare(b.kind);
      else if (sortKey === 'size') cmp = parseSizeBytes(a.size) - parseSizeBytes(b.size);
      else cmp = parseUploadedDate(a.uploadedAt) - parseUploadedDate(b.uploadedAt);
      if (cmp === 0) cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      return sortAsc ? cmp : -cmp;
    };
  }, [sortKey, sortAsc]);

  // Sort items cleanly
  const sortedFolders = useMemo(() => {
    const copy = [...visibleFolders];
    copy.sort((a, b) => {
      const cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [visibleFolders, sortAsc]);

  const sortedFiles = useMemo(() => {
    const copy = [...visibleFiles];
    copy.sort(compareFiles);
    return copy;
  }, [visibleFiles, compareFiles]);

  const selectedFile =
    selection?.type === 'file' ? files.find((f) => f.id === selection.id) ?? null : null;
  const selectedFolder =
    selection?.type === 'folder' ? folders.find((f) => f.id === selection.id) ?? null : null;
  const quickLookFile = quickLookFileId ? files.find((f) => f.id === quickLookFileId) ?? null : null;

  // Sync inspector draft text and fetch usage references when selected file changes
  useEffect(() => {
    setEditingText(false);
    setDraftText(selectedFile?.extractedText ?? '');
    setVerLabel('');
    if (!selectedFile || !isLecturer || selectedFile.trashed) {
      setFileUsageRefs([]);
      setFileUsageLoading(false);
      return;
    }
    let cancelled = false;
    setFileUsageLoading(true);
    checkFilesUsage(selectedFile.courseId, { fileIds: [selectedFile.id] })
      .then((refs) => {
        if (!cancelled) setFileUsageRefs(refs);
      })
      .catch(() => {
        if (!cancelled) setFileUsageRefs([]);
      })
      .finally(() => {
        if (!cancelled) setFileUsageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFile?.id, selectedFile?.courseId, selectedFile?.trashed, isLecturer, checkFilesUsage]);

  // Keyboard shortcuts (ArrowUp/Down = Navigate, Space = Quick Look, Backspace = Go Up, Enter = Open)
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const ordered: FinderSelection[] = [
        ...sortedFolders.map((f) => ({ type: 'folder' as const, id: f.id })),
        ...sortedFiles.map((f) => ({ type: 'file' as const, id: f.id })),
      ];
      if (ordered.length === 0) return;
      e.preventDefault();
      const idx = selection
        ? ordered.findIndex((item) => item.type === selection.type && item.id === selection.id)
        : -1;
      const nextIdx =
        e.key === 'ArrowDown'
          ? idx < 0 || idx >= ordered.length - 1
            ? 0
            : idx + 1
          : idx <= 0
          ? ordered.length - 1
          : idx - 1;
      setSelection(ordered[nextIdx]);
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (quickLookFileId) {
        setQuickLookFileId(null);
      } else if (selectedFile) {
        setQuickLookFileId(selectedFile.id);
      }
    } else if (e.key === 'Escape') {
      setQuickLookFileId(null);
      setContextMenu(null);
      setFilterPopover(null);
      setCreateMenu(null);
      setRenaming(null);
    } else if (e.key === 'Enter' && selectedFolder) {
      e.preventDefault();
      openFolder(selectedFolder);
    } else if (e.key === 'Backspace' && currentFolderId) {
      e.preventDefault();
      const parent = folders.find((f) => f.id === currentFolderId)?.parentId ?? null;
      pushNav(location, parent);
    }
  };

  const openFolder = (folder: CourseFolder) => {
    pushNav(
      location.kind === 'course' || filterCourseId
        ? { kind: 'course', courseId: folder.courseId }
        : { kind: 'course', courseId: folder.courseId },
      folder.id
    );
  };

  const handleSortClick = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const targetCourseId = activeCourseScopeId ?? courses[0]?.id;
    if (!targetCourseId) {
      pushToast(t('files.needCourse'), 'info');
      return;
    }
    const created = await createFolder(targetCourseId, currentFolderId, newFolderName.trim());
    if (!created) return;
    setNewFolderName('');
    setNewFolderOpen(false);
    setSelection({ type: 'folder', id: created.id });
  };

  const readFileBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : '');
      };
      reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
      reader.readAsDataURL(file);
    });

  const handleFilePicker = (pickedList: FileList | null) => {
    const picked = Array.from(pickedList ?? []);
    if (picked.length === 0) return;
    setUploadQueuedFiles(picked);
    if (picked.length > 1) {
      setUploadName(picked[0].name);
      return;
    }
    const file = picked[0];
    setUploadName(file.name);
    const kb = Math.max(1, Math.round(file.size / 1024));
    setUploadSize(kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);
    setUploadKind(detectFileKind(file.name));
    setUploadMimeType(file.type || 'application/octet-stream');

    readFileBase64(file)
      .then((b64) => setUploadBase64(b64))
      .catch(() => setUploadBase64(undefined));

    if (file.type.startsWith('text/') || file.name.endsWith('.csv') || file.name.endsWith('.md')) {
      const reader = new FileReader();
      reader.onload = () => setUploadText(String(reader.result ?? '').slice(0, 4000));
      reader.readAsText(file);
    } else {
      setUploadText(
        `Extracted text from ${file.name}:\nStructured headings, key terminology, and reference passages indexed for Berkas search and AI course grounding.`
      );
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCourseId = activeCourseScopeId ?? (uploadCourseId || courses[0]?.id);
    if (!targetCourseId) {
      pushToast(t('files.needCourse'), 'info');
      return;
    }
    if (uploadVisibility === 'sections' && uploadSectionIds.length === 0) return;
    if (uploadQueuedFiles.length <= 1 && !uploadName.trim()) return;

    setUploadSubmitting(true);
    try {
      let lastCreated: CourseFile | null = null;
      if (uploadQueuedFiles.length > 1) {
        for (const f of uploadQueuedFiles) {
          const kb = Math.max(1, Math.round(f.size / 1024));
          const sizeStr = kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
          let contentBase64: string | undefined;
          try {
            contentBase64 = await readFileBase64(f);
          } catch {
            contentBase64 = undefined;
          }
          const created = await uploadCourseFile(
            targetCourseId,
            f.name,
            detectFileKind(f.name),
            sizeStr,
            `Extracted content from ${f.name}.`,
            currentFolderId,
            {
              mimeType: f.type || 'application/octet-stream',
              contentBase64,
              visibility: uploadVisibility,
              visibleSectionIds: uploadVisibility === 'sections' ? uploadSectionIds : [],
              autoFolder: uploadAutoFolder && currentFolderId === null,
            }
          );
          if (created) lastCreated = created;
        }
      } else {
        lastCreated = await uploadCourseFile(
          targetCourseId,
          uploadName.trim(),
          uploadKind,
          uploadSize,
          uploadText.trim() || `Extracted content from ${uploadName.trim()}.`,
          currentFolderId,
          {
            mimeType: uploadMimeType,
            contentBase64: uploadBase64,
            visibility: uploadVisibility,
            visibleSectionIds: uploadVisibility === 'sections' ? uploadSectionIds : [],
            autoFolder: uploadAutoFolder && currentFolderId === null,
          }
        );
      }
      if (!lastCreated) return;
      setUploadOpen(false);
      setUploadQueuedFiles([]);
      setUploadName('');
      setUploadText('');
      setUploadBase64(undefined);
      setUploadVisibility('lecturer_only');
      setUploadSectionIds([]);
      setSelection({ type: 'file', id: lastCreated.id });
    } finally {
      setUploadSubmitting(false);
    }
  };

  // Native OS file drop onto Finder canvas (defaults to lecturer_only draft, matching Upload modal)
  const handleOsDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setOsDropActive(false);
    if (draggingFileId) return; // Internal file move, not OS drop
    if (role !== 'dosen') return;
    const droppedFiles = Array.from(e.dataTransfer.files ?? []);
    if (droppedFiles.length === 0) return;
    const targetCourseId = activeCourseScopeId ?? courses[0]?.id;
    if (!targetCourseId) {
      pushToast(t('files.needCourse'), 'info');
      return;
    }
    for (const f of droppedFiles) {
      const kb = Math.max(1, Math.round(f.size / 1024));
      const sizeStr = kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
      let contentBase64: string | undefined;
      try {
        contentBase64 = await readFileBase64(f);
      } catch {
        contentBase64 = undefined;
      }
      await uploadCourseFile(
        targetCourseId,
        f.name,
        detectFileKind(f.name),
        sizeStr,
        `Extracted text from ${f.name}: Indexed automatically on upload for course search and AI context.`,
        currentFolderId,
        {
          mimeType: f.type || 'application/octet-stream',
          contentBase64,
          visibility: 'lecturer_only',
          visibleSectionIds: [],
          autoFolder: currentFolderId === null,
        }
      );
    }
  };

  const handleGetAiSuggestions = async (file: CourseFile) => {
    setAiBusyId(file.id);
    try {
      const data = unwrapResult(
        await api.ai.fileSuggestions(
          {
            courseId: file.courseId,
            fileId: file.id,
            mode: 'file',
          },
          generateRequestId()
        )
      );
      setFileAISuggestions(file.id, data.output);
      pushToast(t('files.ai.ready'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('files.ai.fetchError'), 'error');
    } finally {
      setAiBusyId(null);
    }
  };

  const openContextMenu = (e: React.MouseEvent, target: FinderSelection) => {
    e.preventDefault();
    e.stopPropagation();
    setSelection(target);
    const menuW = 220;
    const menuH = 310;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
    setContextMenu({ x: Math.max(12, x), y: Math.max(12, y), target });
  };

  const commitRename = () => {
    if (!renaming) return;
    if (renaming.type === 'folder') renameFolder(renaming.id, renaming.value);
    else renameFile(renaming.id, renaming.value);
    setRenaming(null);
  };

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
    return c ? `${c.code} · ${c.title}` : t('files.location.courseFiles');
  }, [currentFolderId, folders, location, courses, t]);

  const trashCount = scopedFiles.filter((f) => f.trashed).length;
  const aiActiveCount = scopedFiles.filter((f) => !f.trashed && f.attachedToAI).length;
  const totalVisibleItems = sortedFolders.length + sortedFiles.length;

  // Miller Columns calculation (respects smart views, search, visibility/kind filters, and active sort)
  const millerColumns = useMemo(() => {
    const isSmartView =
      location.kind === 'recents' ||
      location.kind === 'starred' ||
      location.kind === 'ai_context' ||
      location.kind === 'tag' ||
      location.kind === 'trash';

    if (isSmartView || hasActiveFilters) {
      return [
        {
          parentId: null,
          title: locationTitle,
          folders: sortedFolders,
          files: sortedFiles,
        },
      ];
    }

    const courseFilterId = location.kind === 'course' ? location.courseId : filterCourseId;
    const cols: { parentId: string | null; title: string; folders: CourseFolder[]; files: CourseFile[] }[] = [];
    const activeFiles = scopedFiles.filter((f) => !f.trashed);
    const sortFolderList = (list: CourseFolder[]) =>
      [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) * (sortAsc ? 1 : -1));

    // Column 0: Root
    cols.push({
      parentId: null,
      title: courseFilterId ? courses.find((c) => c.id === courseFilterId)?.code ?? t('files.location.root') : t('files.location.all'),
      folders: sortFolderList(
        scopedFolders.filter((fl) => (!courseFilterId || fl.courseId === courseFilterId) && fl.parentId === null)
      ),
      files: activeFiles
        .filter((f) => (!courseFilterId || f.courseId === courseFilterId) && f.folderId === null)
        .sort(compareFiles),
    });

    // Subsequent columns along folderAncestry
    for (const anc of folderAncestry) {
      cols.push({
        parentId: anc.id,
        title: anc.name,
        folders: sortFolderList(scopedFolders.filter((fl) => fl.parentId === anc.id)),
        files: activeFiles.filter((f) => f.folderId === anc.id).sort(compareFiles),
      });
    }
    return cols;
  }, [
    scopedFolders,
    scopedFiles,
    folderAncestry,
    location,
    locationTitle,
    hasActiveFilters,
    sortedFolders,
    sortedFiles,
    filterCourseId,
    courses,
    sortAsc,
    compareFiles,
    t,
  ]);

  const outerWrapperClass = embedded
    ? 'space-y-3'
    : 'max-w-[1380px] mx-auto px-4 sm:px-6 py-5 space-y-4';

  const windowHeightClass = embedded ? 'min-h-[580px] h-[660px]' : 'min-h-[600px] h-[calc(100vh-7rem)]';

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (!isDesktop) {
    return (
      <CourseFilesMobile
        filterCourseId={filterCourseId}
        embedded={embedded}
        location={location}
        currentFolderId={currentFolderId}
        folderAncestry={folderAncestry}
        scopedFiles={scopedFiles}
        scopedFolders={scopedFolders}
        sortedFolders={sortedFolders}
        sortedFiles={sortedFiles}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        visibilityFilter={visibilityFilter}
        setVisibilityFilter={setVisibilityFilter}
        sortKey={sortKey}
        sortAsc={sortAsc}
        onSortClick={handleSortClick}
        onSelectLocation={pushNav}
        onOpenFolder={openFolder}
        aiActiveCount={aiActiveCount}
        trashCount={trashCount}
        aiBusyId={aiBusyId}
        onGetAiSuggestions={handleGetAiSuggestions}
      />
    );
  }

  const finderSidebar = (
    <WorkspacePanel surface="muted">
      <div className="flex-1 overflow-y-auto flex flex-col p-2.5 gap-4 select-none">
        {/* Favorites */}
        <div className="space-y-0.5">
          <p className="px-2 pb-1 text-[11px] font-semibold text-[var(--text-ink-3)]">{t('files.sidebar.favorites')}</p>
          <SidebarItem
            active={location.kind === 'all' && !currentFolderId}
            icon={<HardDrive className="w-3.5 h-3.5 text-[var(--brand-text)]" />}
            label={filterCourseId ? t('files.location.courseRoot') : t('files.location.all')}
            onClick={() => pushNav(filterCourseId ? { kind: 'course', courseId: filterCourseId } : { kind: 'all' }, null)}
          />
          <SidebarItem
            active={location.kind === 'recents'}
            icon={<Clock className="w-3.5 h-3.5 text-[var(--semantic-info)]" />}
            label={t('files.location.recents')}
            onClick={() => pushNav({ kind: 'recents' }, null)}
          />
          <SidebarItem
            active={location.kind === 'starred'}
            icon={<Star className="w-3.5 h-3.5 text-[var(--semantic-warning)]" />}
            label={t('files.location.starred')}
            onClick={() => pushNav({ kind: 'starred' }, null)}
          />
          {isLecturer && (
            <SidebarItem
              active={location.kind === 'ai_context'}
              icon={<Sparkles className="w-3.5 h-3.5 text-[var(--semantic-success)]" />}
              label={t('files.location.aiContext')}
              count={aiActiveCount}
              onClick={() => pushNav({ kind: 'ai_context' }, null)}
            />
          )}
        </div>

        {/* Courses (Locations) */}
        {!filterCourseId && (
          <div className="space-y-0.5">
            <p className="px-2 pb-1 text-[11px] font-semibold text-[var(--text-ink-3)]">{t('files.location.courses')}</p>
            {courses.map((c) => {
              const active = location.kind === 'course' && location.courseId === c.id;
              const count = files.filter((f) => f.courseId === c.id && !f.trashed).length;
              const isDropTarget = dropTargetId === `course:${c.id}`;
              return (
                <div
                  key={c.id}
                  onDragOver={(e) => {
                    if (!draggingFileId) return;
                    e.preventDefault();
                    setDropTargetId(`course:${c.id}`);
                  }}
                  onDragLeave={() => setDropTargetId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropTargetId(null);
                    if (draggingFileId) {
                      moveFileToFolder(draggingFileId, null, c.id);
                      setDraggingFileId(null);
                    }
                  }}
                  className={`rounded-md ${isDropTarget ? 'ring-2 ring-[var(--brand-action)] bg-[var(--brand-tint)]' : ''}`}
                >
                  <SidebarItem
                    active={active}
                    icon={<MacFolderIcon size="sm" />}
                    label={c.code}
                    count={count}
                    onClick={() => pushNav({ kind: 'course', courseId: c.id }, null)}
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Finder Colored Tags (lecturer only) */}
        {isLecturer && (
          <div className="space-y-0.5">
            <p className="px-2 pb-1 text-[11px] font-semibold text-[var(--text-ink-3)]">{t('files.tags.title')}</p>
            {FINDER_TAGS.map((tg) => (
              <SidebarItem
                key={tg.color}
                active={location.kind === 'tag' && location.tag === tg.color}
                icon={<span className={`w-2.5 h-2.5 rounded-full ${tg.dotClass} shrink-0`} />}
                label={t(tg.labelKey)}
                onClick={() => pushNav({ kind: 'tag', tag: tg.color }, null)}
              />
            ))}
          </div>
        )}

        {/* Trash */}
        {isLecturer && (
          <div className="mt-auto pt-2 border-t border-[var(--border-subtle)]">
            <SidebarItem
              active={location.kind === 'trash'}
              icon={<Trash2 className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />}
              label={t('files.location.trash')}
              count={trashCount > 0 ? trashCount : undefined}
              onClick={() => pushNav({ kind: 'trash' }, null)}
            />
          </div>
        )}
      </div>
    </WorkspacePanel>
  );

  const finderInspector = (
    <WorkspacePanel>
      <PanelHeader
        title={t('files.inspector.title')}
        subtitle={
          selectedFile
            ? selectedFile.name
            : selectedFolder
            ? selectedFolder.name
            : locationTitle
        }
        onClose={rightPanel.close}
        closeLabel={t('files.inspector.hide')}
      />
      <div className="flex-1 overflow-y-auto flex flex-col bg-[var(--bg-surface-2)]/40">
        {selectedFile ? (
          <div className="p-4 space-y-4">
            {/* Top Preview Header */}
            <div className="flex flex-col items-center text-center pt-1 pb-3 border-b border-[var(--border-subtle)]">
              <MacFileIcon kind={selectedFile.kind} size="lg" />
              <h2 className="text-sm font-semibold text-[var(--text-ink)] mt-3 break-all leading-snug">
                {selectedFile.name}
              </h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5 font-mono tabular-nums">
                {t(FILE_KIND_LABEL_KEYS[selectedFile.kind]).toUpperCase()} · {selectedFile.size} · {selectedFile.uploadedAt}
              </p>

              {/* Quick Action Bar */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 mt-3">
                {isLecturer && selectedFile.trashed ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        restoreTrashedFile(selectedFile.id);
                        setSelection(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {t('files.action.putBack')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        permanentlyDeleteFile(selectedFile.id);
                        setSelection(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--semantic-danger)]/35 bg-[var(--bg-surface)] text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t('files.action.deletePermanent')}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setQuickLookFileId(selectedFile.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {t('files.action.quickLook')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void downloadCourseFile(selectedFile.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {t('files.action.download')}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFileStar(selectedFile.id)}
                      aria-label={t('files.action.toggleStar')}
                      className={`p-1.5 rounded-lg border bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] ${
                        selectedFile.starred ? 'border-[var(--semantic-warning)]/30 text-[var(--semantic-warning)]' : 'border-[var(--border-subtle)] text-[var(--text-ink-3)]'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${selectedFile.starred ? 'fill-[var(--semantic-warning)]' : ''}`} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Unboxed Information Grid */}
            <div className="space-y-1.5 text-xs border-b border-[var(--border-subtle)] pb-3.5">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-ink-3)]">{t('files.info.course')}</span>
                <span className="font-medium text-[var(--text-ink)] font-mono">
                  {courses.find((c) => c.id === selectedFile.courseId)?.code}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-ink-3)]">{t('files.kind.folder')}</span>
                <span className="font-medium text-[var(--text-ink)] truncate max-w-[160px]">
                  {selectedFile.folderId
                    ? folders.find((f) => f.id === selectedFile.folderId)?.name ?? t('files.location.root')
                    : t('files.location.courseRoot')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-ink-3)]">{t('files.version.versions')}</span>
                <span className="font-medium text-[var(--text-ink)] font-mono tabular-nums">
                  {selectedFile.versionCount ?? selectedFile.versions?.length ?? 0}
                </span>
              </div>
              {!isLecturer && selectedFile.latestVersionLabel && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-ink-3)]">{t('files.version.latest')}</span>
                  <span className="font-medium text-[var(--text-ink)] truncate max-w-[160px]">
                    {selectedFile.latestVersionLabel}
                  </span>
                </div>
              )}
              {isLecturer && selectedFile.uploadedByName && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-ink-3)]">{t('files.uploader.label')}</span>
                  <span className="font-medium text-[var(--text-ink)] truncate max-w-[165px]">
                    {selectedFile.uploadedByName}
                  </span>
                </div>
              )}
              {isLecturer && !selectedFile.trashed && (
                <div className="flex justify-between items-center gap-2 pt-1">
                  <span className="text-[var(--text-ink-3)]">{t('files.visibility.label')}</span>
                  <FileVisibilityBadge
                    visibility={selectedFile.visibility}
                    visibleSectionIds={selectedFile.visibleSectionIds}
                    sections={courseSections[selectedFile.courseId]}
                    onClick={() =>
                      setVisibilityModalTarget({ mode: 'single', file: selectedFile })
                    }
                  />
                </div>
              )}
              {isLecturer && (
                <div className="flex justify-between items-center gap-2 pt-1">
                  <span className="text-[var(--text-ink-3)]">{t('files.location.aiContext')}</span>
                  <button
                    type="button"
                    onClick={() => toggleFileAIContext(selectedFile.id)}
                    className={`text-xs font-medium transition-colors ${
                      selectedFile.attachedToAI
                        ? 'text-[var(--semantic-success)] hover:opacity-80'
                        : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {selectedFile.attachedToAI ? t('files.ai.activeDetach') : t('files.ai.offAttach')}
                  </button>
                </div>
              )}
            </div>

            {/* Finder Tags (lecturer only) */}
            {isLecturer && (
              <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3.5">
                <p className="text-[11px] font-semibold text-[var(--text-ink-3)]">{t('files.tags.title')}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {FINDER_TAGS.map((tg) => {
                    const active = selectedFile.tags?.includes(tg.color);
                    return (
                      <button
                        key={tg.color}
                        type="button"
                        onClick={() => toggleFileTag(selectedFile.id, tg.color)}
                        title={t(tg.labelKey)}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] transition-colors ${
                          active
                            ? 'bg-[var(--control-dark)] dark:bg-[var(--bg-surface-3)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] font-medium'
                            : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${tg.dotClass}`} />
                        {t(tg.labelKey)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Extracted Text + Version Snapshot (lecturer only) */}
            {isLecturer && (
              <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold text-[var(--text-ink-3)]">{t('files.preview.extractedText')}</p>
                  {!selectedFile.trashed && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingText((v) => !v);
                        setDraftText(selectedFile.extractedText ?? '');
                      }}
                      className="text-[11px] font-medium text-[var(--brand-text)] hover:underline"
                    >
                      {editingText ? t('common.cancel') : t('files.version.edit')}
                    </button>
                  )}
                </div>
                {editingText ? (
                  <div className="space-y-2">
                    <textarea
                      rows={5}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      className="w-full p-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-mono"
                    />
                    <input
                      value={verLabel}
                      onChange={(e) => setVerLabel(e.target.value)}
                      placeholder={t('files.version.labelPlaceholder')}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        snapshotFileVersion(selectedFile.id, verLabel || 'Updated notes', draftText);
                        setEditingText(false);
                      }}
                      className="w-full py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)]"
                    >
                      {t('files.version.saveNew')}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-ink-2)] leading-relaxed whitespace-pre-wrap max-h-36 overflow-y-auto">
                    {selectedFile.extractedText ?? ''}
                  </p>
                )}
              </div>
            )}

            {/* AI Teaching Suggestions (Dosen) */}
            {isLecturer && !selectedFile.trashed && (
              <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold text-[var(--text-ink-3)]">{t('files.ai.ideas')}</p>
                  <button
                    type="button"
                    disabled={aiBusyId === selectedFile.id}
                    onClick={() => handleGetAiSuggestions(selectedFile)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand-text)] hover:underline disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    {aiBusyId === selectedFile.id ? t('files.ai.drafting') : t('files.ai.generate')}
                  </button>
                </div>
                {selectedFile.aiSuggestions ? (
                  <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                    {selectedFile.aiSuggestions}
                  </p>
                ) : (
                  <p className="text-xs text-[var(--text-ink-3)]">
                    {t('files.ai.hint')}
                  </p>
                )}
              </div>
            )}

            {/* Used In References (lecturer only, non-trashed) */}
            {isLecturer && !selectedFile.trashed && (
              <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3.5">
                <p className="text-[11px] font-semibold text-[var(--text-ink-3)]">
                  {t('files.inspector.usedIn')}
                </p>
                {fileUsageLoading ? (
                  <p className="text-xs text-[var(--text-ink-3)]">{t('files.inspector.usedInLoading')}</p>
                ) : fileUsageRefs.length === 0 ? (
                  <p className="text-xs text-[var(--text-ink-3)]">{t('files.inspector.usedInNone')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {fileUsageRefs.map((ref) => {
                      const RefIcon =
                        ref.kind === 'lesson'
                          ? BookOpen
                          : ref.kind === 'assignment'
                          ? FileText
                          : Radio;
                      const kindLabel =
                        ref.kind === 'lesson'
                          ? t('files.usageWarning.kindLesson')
                          : ref.kind === 'assignment'
                          ? t('files.usageWarning.kindAssignment')
                          : t('files.usageWarning.kindLiveSession');
                      return (
                        <div
                          key={`${ref.kind}:${ref.id}`}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <RefIcon className="w-3 h-3 text-[var(--text-ink-3)] shrink-0" />
                            <span className="font-medium text-[var(--text-ink)] truncate" title={ref.title}>
                              {ref.title}
                            </span>
                          </span>
                          <span className="text-[10px] text-[var(--text-ink-3)] shrink-0">
                            {kindLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Version History (lecturer only) */}
            {isLecturer && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-[var(--text-ink-3)] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  {t('files.version.history')}
                </p>
                {(selectedFile.versions ?? []).length === 0 ? (
                  <p className="text-xs text-[var(--text-ink-3)]">{t('files.version.emptyTitle')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {(selectedFile.versions ?? []).map((v) => (
                      <div
                        key={v.id}
                        className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text-ink)] truncate">{v.label}</p>
                          <p className="text-[var(--text-ink-3)] font-mono">{v.savedAt}</p>
                        </div>
                        {!selectedFile.trashed && (
                          <button
                            type="button"
                            onClick={() => restoreFileVersion(selectedFile.id, v.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {t('files.action.restore')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : selectedFolder ? (
          <div className="p-5 flex flex-col items-center text-center space-y-3">
            <div className="pt-3">
              <MacFolderIcon size="lg" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">{selectedFolder.name}</h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('files.folder.created', { date: selectedFolder.createdAt })}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => openFolder(selectedFolder)}
                className="px-3 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)]"
              >
                {t('files.action.openFolder')}
              </button>
              {isLecturer && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setVisibilityModalTarget({
                        mode: 'folder',
                        courseId: selectedFolder.courseId,
                        folderId: selectedFolder.id,
                        folderName: selectedFolder.name,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                  >
                    {t('files.visibility.action')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRenaming({
                        type: 'folder',
                        id: selectedFolder.id,
                        value: selectedFolder.name,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                  >
                    {t('files.action.rename')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      deleteFolder(selectedFolder.id);
                      setSelection(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[var(--semantic-danger)]/30 bg-[var(--bg-surface)] text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
                  >
                    {t('files.action.delete')}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-[var(--text-ink-3)]">
            <MacFolderIcon size="lg" />
            <p className="text-sm font-medium text-[var(--text-ink-2)] mt-3">{locationTitle}</p>
            <p className="mt-1 tabular-nums">
              {t('files.itemCount', { count: totalVisibleItems })}
            </p>
            <p className="mt-3 text-[11px] text-[var(--text-ink-3)]">
              {t('files.inspector.hintBefore')}{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[var(--text-ink-2)]">
                {t('files.inspector.spaceKey')}
              </kbd>{' '}
              {t('files.inspector.hintAfter')}
            </p>
          </div>
        )}
      </div>
    </WorkspacePanel>
  );

  const finderFooter = (
    <div className="bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)] px-3.5 py-1.5 flex items-center justify-between gap-4 text-[11px] text-[var(--text-ink-2)] shrink-0 select-none">
      {/* Interactive Path Bar (drop files on parent segments to move up!) */}
      <nav className="flex items-center gap-1 overflow-x-auto min-w-0" aria-label={t('files.nav.path')}>
        <button
          type="button"
          onClick={() =>
            pushNav(
              filterCourseId ? { kind: 'course', courseId: filterCourseId } : { kind: 'all' },
              null
            )
          }
          onDragOver={(e) => {
            if (!draggingFileId) return;
            e.preventDefault();
            setDropTargetId('crumb:root');
          }}
          onDragLeave={() => setDropTargetId(null)}
          onDrop={(e) => {
            e.preventDefault();
            setDropTargetId(null);
            if (draggingFileId) {
              moveFileToFolder(draggingFileId, null);
              setDraggingFileId(null);
            }
          }}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--border-strong)]/70 whitespace-nowrap ${
            dropTargetId === 'crumb:root' ? 'ring-2 ring-[var(--brand-action)] bg-[var(--brand-tint)]' : ''
          }`}
        >
          <HardDrive className="w-3 h-3 text-[var(--text-ink-3)]" />
          {filterCourseId ? courses.find((c) => c.id === filterCourseId)?.code ?? t('files.location.course') : t('files.title')}
        </button>

        {!filterCourseId && location.kind === 'course' && (
          <>
            <ChevronRight className="w-3 h-3 text-[var(--text-ink-3)] shrink-0" />
            <button
              type="button"
              onClick={() => pushNav({ kind: 'course', courseId: location.courseId }, null)}
              onDragOver={(e) => {
                if (!draggingFileId) return;
                e.preventDefault();
                setDropTargetId(`crumb:${location.courseId}`);
              }}
              onDragLeave={() => setDropTargetId(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDropTargetId(null);
                if (draggingFileId) {
                  moveFileToFolder(draggingFileId, null, location.courseId);
                  setDraggingFileId(null);
                }
              }}
              className={`px-1.5 py-0.5 rounded hover:bg-[var(--border-strong)]/70 whitespace-nowrap ${
                dropTargetId === `crumb:${location.courseId}` ? 'ring-2 ring-[var(--brand-action)] bg-[var(--brand-tint)]' : ''
              }`}
            >
              {courses.find((c) => c.id === location.courseId)?.code}
            </button>
          </>
        )}

        {folderAncestry.map((anc) => (
          <React.Fragment key={anc.id}>
            <ChevronRight className="w-3 h-3 text-[var(--text-ink-3)] shrink-0" />
            <button
              type="button"
              onClick={() => openFolder(anc)}
              onDragOver={(e) => {
                if (!draggingFileId) return;
                e.preventDefault();
                setDropTargetId(`crumb:${anc.id}`);
              }}
              onDragLeave={() => setDropTargetId(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDropTargetId(null);
                if (draggingFileId) {
                  moveFileToFolder(draggingFileId, anc.id, anc.courseId);
                  setDraggingFileId(null);
                }
              }}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--border-strong)]/70 whitespace-nowrap ${
                dropTargetId === `crumb:${anc.id}` ? 'ring-2 ring-[var(--brand-action)] bg-[var(--brand-tint)]' : ''
              }`}
            >
              <MacFolderIcon size="sm" />
              <span>{anc.name}</span>
            </button>
          </React.Fragment>
        ))}
      </nav>

      {/* Quiet Status Count */}
      <div className="font-mono tabular-nums text-[var(--text-ink-3)] whitespace-nowrap shrink-0">
        {isLecturer
          ? t('files.mobile.summary', {
              files: t('files.itemCount', { count: totalVisibleItems }),
              ai: aiActiveCount,
            })
          : t('files.itemCount', { count: totalVisibleItems })}
      </div>
    </div>
  );

  if (workspaceLoading && files.length === 0 && folders.length === 0) {
    return <LogoLoader embedded={embedded} label={t('files.loading')} />;
  }

  return (
    <div className={outerWrapperClass} ref={finderRootRef} tabIndex={-1} onKeyDown={handleKeyDown}>
      {/* Main Unified Workspace Finder Window */}
      <WorkspaceShell
        workspaceId={embedded ? 'files-embedded' : 'files'}
        variant="framed"
        className={windowHeightClass}
        closePanelLabel={t('workspace.closePanel')}
        toolbar={
          <WorkspaceToolbar
            density="default"
            leading={
              <>
                <PanelToggle
                  side="left"
                  open={leftPanel.isOpen}
                  onToggle={leftPanel.toggle}
                  label={leftPanel.isOpen ? t('files.sidebar.hide') : t('files.sidebar.show')}
                />

                <div
                  className={`inline-flex items-center ${WS_CONTROL_H} ${WS_CONTROL_RADIUS} border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shrink-0`}
                >
                  <button
                    type="button"
                    disabled={!canGoBack}
                    onClick={() => canGoBack && setNavIdx((i) => i - 1)}
                    aria-label={t('files.nav.back')}
                    title={t('files.nav.back')}
                    className="w-7 h-full inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30 disabled:hover:bg-[var(--bg-surface)] transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!canGoForward}
                    onClick={() => canGoForward && setNavIdx((i) => i + 1)}
                    aria-label={t('files.nav.forward')}
                    title={t('files.nav.forward')}
                    className="w-7 h-full inline-flex items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30 disabled:hover:bg-[var(--bg-surface)] transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <ToolbarTitle as="h1" className="max-w-[180px] xl:max-w-[230px]">
                  {locationTitle}
                </ToolbarTitle>
              </>
            }
            center={
              <SegmentedControl
                ariaLabel={t('files.view.mode')}
                layoutId="files-view-mode"
                value={viewMode}
                onChange={setViewMode}
                options={[
                  {
                    id: 'icons',
                    label: t('files.view.icons'),
                    title: t('files.view.title', { label: t('files.view.icons') }),
                    icon: <LayoutGrid className="w-3.5 h-3.5" />,
                    iconOnlyBelow: 'always',
                  },
                  {
                    id: 'list',
                    label: t('files.view.list'),
                    title: t('files.view.title', { label: t('files.view.list') }),
                    icon: <List className="w-3.5 h-3.5" />,
                    iconOnlyBelow: 'always',
                  },
                  {
                    id: 'columns',
                    label: t('files.view.columns'),
                    title: t('files.view.title', { label: t('files.view.columns') }),
                    icon: <Columns3 className="w-3.5 h-3.5" />,
                    iconOnlyBelow: 'always',
                  },
                ]}
              />
            }
            trailing={
              <>
                <ToolbarSearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder={t('files.search.placeholder')}
                  clearLabel={t('files.search.clear')}
                  className="w-36 shrink-0 xl:w-44 2xl:w-48"
                />

                <FilterButton
                  size="sm"
                  compactLabelBelow="xl"
                  label={t('files.filter.button')}
                  headerTitle={t('files.sort.sheetTitle')}
                  ariaLabel={t('files.sort.openAria')}
                  title={t('files.sort.sheetTitle')}
                  activeCount={activeFilterCount}
                  hasCustomSort={sortKey !== 'name' || !sortAsc}
                  resetLabel={t('files.filter.reset')}
                  onReset={() => {
                    setVisibilityFilter('any');
                    setKindFilter('any');
                    setSortKey('name');
                    setSortAsc(true);
                  }}
                  onOpenChange={(nextOpen) => {
                    if (nextOpen) setCreateMenu(null);
                  }}
                  panelClassName="w-72 p-3.5"
                >
                  {isLecturer && location.kind !== 'trash' && (
                    <FilterSection label={t('files.visibility.label')}>
                      <FilterOptionList
                        value={visibilityFilter}
                        onChange={(val) => setVisibilityFilter(val as 'any' | CourseFileVisibility)}
                        options={[
                          { value: 'any', label: t('files.visibility.filterAll') },
                          { value: 'all', label: t('files.visibility.badgeAll') },
                          { value: 'sections', label: t('files.visibility.optionSections') },
                          { value: 'activities_only', label: t('files.visibility.badgeActivitiesOnly') },
                          { value: 'lecturer_only', label: t('files.visibility.badgeLecturerOnly') },
                        ]}
                      />
                    </FilterSection>
                  )}

                  <FilterSection label={t('files.filter.kind')}>
                    <FilterOptionList
                      value={kindFilter}
                      onChange={(val) => setKindFilter(val as 'any' | CourseFileKind)}
                      options={[
                        { value: 'any', label: t('files.filter.allKinds') },
                        ...FILE_KIND_OPTIONS.map((k) => ({
                          value: k,
                          label: t(FILE_KIND_LABEL_KEYS[k]),
                        })),
                      ]}
                    />
                  </FilterSection>

                  <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                        {t('files.sort.by')}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSortAsc((v) => !v)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
                      >
                        {sortAsc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                        <span>{sortAsc ? t('files.sort.asc') : t('files.sort.desc')}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'name', label: t('files.col.name') },
                          { id: 'date', label: t('files.col.modified') },
                          { id: 'size', label: t('files.col.size') },
                          { id: 'kind', label: t('files.col.kind') },
                        ] as const
                      ).map((opt) => {
                        const active = sortKey === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSortClick(opt.id)}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium text-left flex items-center justify-between transition-colors ${
                              active
                                ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)] text-[var(--brand-text)] font-semibold'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active && (sortAsc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </FilterButton>

                {isLecturer && location.kind !== 'trash' && (
                  <ToolbarPrimaryButton
                    ref={createBtnRef}
                    label={t('files.create.aria')}
                    aria-expanded={Boolean(createMenu)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterPopover(null);
                      if (createMenu) {
                        setCreateMenu(null);
                        return;
                      }
                      const rect = createBtnRef.current?.getBoundingClientRect();
                      if (!rect) return;
                      setCreateMenu({
                        top: rect.bottom + 6,
                        right: Math.max(12, window.innerWidth - rect.right),
                      });
                    }}
                    className="px-2.5 sm:px-2.5 gap-1"
                    icon={<Plus className="w-4 h-4 shrink-0" />}
                    badge={<ChevronDown className="w-3 h-3 opacity-80 shrink-0" />}
                  />
                )}

                <PanelToggle
                  side="right"
                  open={rightPanel.isOpen}
                  onToggle={rightPanel.toggle}
                  label={rightPanel.isOpen ? t('files.inspector.hide') : t('files.inspector.show')}
                />
              </>
            }
          />
        }
        leftPanel={finderSidebar}
        leftPanelOpen={leftPanel.isOpen}
        onLeftPanelClose={leftPanel.close}
        leftPanelTitle={t('files.sidebar.favorites')}
        leftPanelWidthClass="w-[216px]"
        leftPanelClassName="bg-[var(--bg-surface-2)]/70 border-r border-[var(--border-subtle)]"
        rightPanel={finderInspector}
        rightPanelOpen={rightPanel.isOpen}
        onRightPanelClose={rightPanel.close}
        rightPanelTitle={t('files.inspector.title')}
        rightPanelWidthClass="w-[304px]"
        hideRightDrawerHeader
        footer={finderFooter}
      >

          {/* CENTER FINDER CANVAS */}
          <div
            className={`flex-1 min-w-0 flex flex-col overflow-hidden relative transition-colors ${
              osDropActive ? 'bg-[var(--brand-tint-soft)]' : 'bg-[var(--bg-surface)]'
            }`}
            onDragOver={(e) => {
              if (!draggingFileId && role === 'dosen') {
                e.preventDefault();
                setOsDropActive(true);
              }
            }}
            onDragLeave={() => setOsDropActive(false)}
            onDrop={handleOsDrop}
            onClick={() => {
              setSelection(null);
              setContextMenu(null);
            }}
          >
            {/* Active Filter Chips Strip */}
            {hasActiveFilters && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="px-4 py-1.5 bg-[var(--bg-surface-2)]/70 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {isLecturer && location.kind !== 'trash' && visibilityFilter !== 'any' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
                      <span>
                        {visibilityFilter === 'all'
                          ? t('files.visibility.badgeAll')
                          : visibilityFilter === 'sections'
                          ? t('files.visibility.optionSections')
                          : visibilityFilter === 'activities_only'
                          ? t('files.visibility.badgeActivitiesOnly')
                          : t('files.visibility.badgeLecturerOnly')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setVisibilityFilter('any')}
                        aria-label={t('files.filter.reset')}
                        className="text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {kindFilter !== 'any' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
                      <span>{t(FILE_KIND_LABEL_KEYS[kindFilter])}</span>
                      <button
                        type="button"
                        onClick={() => setKindFilter('any')}
                        aria-label={t('files.filter.reset')}
                        className="text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {searchQuery.trim().length > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
                      <span className="max-w-[180px] truncate">“{searchQuery.trim()}”</span>
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label={t('files.search.clear')}
                        className="text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-[11px] font-medium text-[var(--brand-text)] hover:underline whitespace-nowrap"
                >
                  {t('files.filter.reset')}
                </button>
              </div>
            )}

            {/* Bulk Selection Bar (Lecturer) */}
            {isLecturer && location.kind !== 'trash' && bulkSelectedIds.length > 0 && (() => {
              const selectedObjs = files.filter((f) => bulkSelectedIds.includes(f.id) && !f.trashed);
              if (selectedObjs.length === 0) return null;
              const uniqueCourses = Array.from(new Set(selectedObjs.map((f) => f.courseId)));
              const singleCourseId = uniqueCourses.length === 1 ? uniqueCourses[0] : null;
              const allAttachedToAi = selectedObjs.every((f) => Boolean(f.attachedToAI));
              return (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="px-4 py-2 bg-[var(--brand-tint-soft)] border-b border-[var(--brand-action)]/25 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="font-medium text-[var(--text-ink)] tabular-nums">
                    {t('files.bulk.selectedCount', { count: selectedObjs.length })}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!singleCourseId}
                      title={!singleCourseId ? t('files.bulk.singleCourseOnly') : undefined}
                      onClick={() => {
                        if (!singleCourseId) return;
                        setVisibilityModalTarget({
                          mode: 'bulk',
                          courseId: singleCourseId,
                          fileIds: selectedObjs.map((f) => f.id),
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--brand-action)] text-white font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-40 whitespace-nowrap"
                    >
                      <Users className="w-3.5 h-3.5" />
                      {t('files.visibility.action')}
                    </button>
                    <button
                      type="button"
                      disabled={!singleCourseId}
                      title={!singleCourseId ? t('files.bulk.singleCourseOnly') : undefined}
                      onClick={() => {
                        if (!singleCourseId) return;
                        setBulkMoveTarget({
                          courseId: singleCourseId,
                          fileIds: selectedObjs.map((f) => f.id),
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] font-medium hover:bg-[var(--bg-surface-2)] disabled:opacity-40 whitespace-nowrap"
                    >
                      <FolderInput className="w-3.5 h-3.5" />
                      {t('files.action.move')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        for (const f of selectedObjs) {
                          if (allAttachedToAi ? f.attachedToAI : !f.attachedToAI) {
                            toggleFileAIContext(f.id);
                          }
                        }
                        setBulkSelectedIds([]);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] font-medium hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      {allAttachedToAi ? t('files.ai.detach') : t('files.ai.attach')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        for (const f of selectedObjs) {
                          trashFile(f.id);
                        }
                        setBulkSelectedIds([]);
                        setSelection(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--semantic-danger)]/30 bg-[var(--bg-surface)] text-[var(--semantic-danger)] font-medium hover:bg-[var(--semantic-danger-tint)] whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t('files.action.moveToTrash')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkSelectedIds([])}
                      className="px-2 py-1 rounded-md text-[var(--text-ink-2)] hover:bg-[var(--bg-surface)]/80"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Trash Banner */}
            {location.kind === 'trash' && trashCount > 0 && isLecturer && (
              <div className="px-4 py-2 bg-[var(--semantic-warning-tint)] border-b border-[var(--semantic-warning)]/30/70 flex items-center justify-between gap-3 text-xs">
                <span className="text-[var(--semantic-warning)]">
                  {t('files.trash.notice')}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    emptyTrash(filterCourseId);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/30 text-[var(--semantic-warning)] font-medium hover:bg-[var(--semantic-warning-tint)] whitespace-nowrap"
                >
                  {t('files.trash.empty')}
                </button>
              </div>
            )}

            {/* Inline New Folder Bar */}
            <AnimatedAccordion open={newFolderOpen}>
              <form
                onSubmit={handleCreateFolderSubmit}
                onClick={(e) => e.stopPropagation()}
                className="px-4 py-2.5 bg-[var(--brand-tint-soft)] border-b border-[var(--brand-action)]/25/80 flex items-center gap-2.5"
              >
                <MacFolderIcon size="sm" />
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder={t('files.folder.namePlaceholder')}
                  className="flex-1 px-2.5 py-1 rounded-md border border-[var(--brand-action)]/25 bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                />
                <button
                  type="submit"
                  className="px-3 py-1 rounded-md text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
                >
                  {t('files.action.create')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewFolderOpen(false);
                    setNewFolderName('');
                  }}
                  className="px-2 py-1 rounded-md text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface)]/80"
                >
                  {t('common.cancel')}
                </button>
              </form>
            </AnimatedAccordion>

            {/* OS Drop Overlay Hint */}
            {osDropActive && (
              <div className="absolute inset-3 z-20 rounded-xl border-2 border-dashed border-[var(--brand-action)] bg-[var(--brand-tint-soft)] flex flex-col items-center justify-center pointer-events-none">
                <Upload className="w-8 h-8 text-[var(--brand-text)]" />
                <p className="text-sm font-semibold text-[var(--text-ink)] mt-2">
                  {t('files.upload.dropHint', { location: locationTitle })}
                </p>
              </div>
            )}

            {/* ===================================================== */}
            {/* VIEW 1: MILLER COLUMNS VIEW (Signature macOS Finder)  */}
            {/* ===================================================== */}
            {viewMode === 'columns' ? (
              <div className="flex-1 min-h-0 flex overflow-x-auto divide-x divide-[var(--border-subtle)]">
                {millerColumns.map((col, colIdx) => (
                  <div
                    key={col.parentId ?? `root-${colIdx}`}
                    className="w-60 shrink-0 flex flex-col overflow-y-auto bg-[var(--bg-surface)]"
                  >
                    <div className="px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 text-[11px] font-medium text-[var(--text-ink-3)] truncate">
                      {col.title}
                    </div>
                    <div className="p-1.5 space-y-0.5 flex-1">
                      {col.folders.map((fld) => {
                        const isInPath = folderAncestry.some((a) => a.id === fld.id);
                        const isSelected = selection?.type === 'folder' && selection.id === fld.id;
                        const isDrop = dropTargetId === fld.id;
                        return (
                          <button
                            key={fld.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelection({ type: 'folder', id: fld.id });
                              openFolder(fld);
                            }}
                            onContextMenu={(e) => openContextMenu(e, { type: 'folder', id: fld.id })}
                            onDragOver={(e) => {
                              if (!draggingFileId) return;
                              e.preventDefault();
                              setDropTargetId(fld.id);
                            }}
                            onDragLeave={() => setDropTargetId(null)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDropTargetId(null);
                              if (draggingFileId) {
                                moveFileToFolder(draggingFileId, fld.id, fld.courseId);
                                setDraggingFileId(null);
                              }
                            }}
                            className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                              isDrop
                                ? 'ring-2 ring-[var(--brand-action)] bg-[var(--brand-tint)]'
                                : isSelected || isInPath
                                ? 'bg-[var(--brand-action)] text-white font-medium'
                                : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <MacFolderIcon size="sm" open={isInPath} />
                              <span className="truncate">{fld.name}</span>
                            </span>
                            <ChevronRight
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isSelected || isInPath ? 'text-white/80' : 'text-[var(--text-ink-3)]'
                              }`}
                            />
                          </button>
                        );
                      })}

                      {col.files.map((file) => {
                        const isSelected = selection?.type === 'file' && selection.id === file.id;
                        return (
                          <button
                            key={file.id}
                            type="button"
                            draggable={role === 'dosen'}
                            onDragStart={() => setDraggingFileId(file.id)}
                            onDragEnd={() => {
                              setDraggingFileId(null);
                              setDropTargetId(null);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelection({ type: 'file', id: file.id });
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setQuickLookFileId(file.id);
                            }}
                            onContextMenu={(e) => openContextMenu(e, { type: 'file', id: file.id })}
                            className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                              isSelected
                                ? 'bg-[var(--brand-action)] text-white font-medium'
                                : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <MacFileIcon kind={file.kind} size="sm" />
                              <span className="truncate" title={file.name}>{file.name}</span>
                            </span>
                            {isLecturer && file.tags && file.tags.length > 0 && (
                              <span className="flex items-center gap-0.5 shrink-0">
                                {file.tags.slice(0, 2).map((tc) => (
                                  <span
                                    key={tc}
                                    className={`w-2 h-2 rounded-full ${getTagMeta(tc).dotClass}`}
                                  />
                                ))}
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {col.folders.length === 0 && col.files.length === 0 && (
                        <p className="px-2 py-6 text-center text-xs text-[var(--text-ink-3)]">{t('files.empty.column')}</p>
                      )}
                    </div>
                  </div>
                ))}

                {/* Rightmost Miller Preview Column when a file is selected and preview is enabled */}
                {rightPanel.isOpen && selectedFile && (
                  <div className="w-72 shrink-0 p-5 bg-[var(--bg-surface-2)] flex flex-col items-center text-center overflow-y-auto">
                    <MacFileIcon kind={selectedFile.kind} size="lg" />
                    <p className="text-sm font-semibold text-[var(--text-ink)] mt-3 break-all">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-[var(--text-ink-3)] mt-0.5 font-mono tabular-nums">
                      {t(FILE_KIND_LABEL_KEYS[selectedFile.kind]).toUpperCase()} · {selectedFile.size}
                    </p>
                    {isLecturer && !selectedFile.trashed && (
                      <div className="mt-2">
                        <FileVisibilityBadge
                          visibility={selectedFile.visibility}
                          visibleSectionIds={selectedFile.visibleSectionIds}
                          sections={courseSections[selectedFile.courseId]}
                          onClick={() =>
                            setVisibilityModalTarget({ mode: 'single', file: selectedFile })
                          }
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setQuickLookFileId(selectedFile.id);
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {t('files.action.quickLook')}
                    </button>
                    {isLecturer && selectedFile.extractedText && (
                      <p className="mt-4 text-left text-xs text-[var(--text-ink-2)] leading-relaxed line-clamp-6 w-full">
                        {selectedFile.extractedText}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : totalVisibleItems === 0 ? (
              /* EMPTY FOLDER STATE */
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
                <MacFolderIcon size="lg" open />
                <p className="text-sm font-semibold text-[var(--text-ink)] mt-3">
                  {location.kind === 'trash'
                    ? t('files.trash.isEmpty')
                    : searchQuery
                    ? t('files.search.noMatches', { query: searchQuery })
                    : hasActiveFilters
                    ? t('files.empty.noMatch')
                    : t('files.empty.folder')}
                </p>
                <p className="text-xs text-[var(--text-ink-3)] mt-1 max-w-xs">
                  {location.kind === 'trash'
                    ? t('files.trash.description')
                    : hasActiveFilters
                    ? t('files.empty.noMatch')
                    : role === 'dosen'
                    ? t('files.empty.folderDosen')
                    : t('files.empty.folderStudent')}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      resetAllFilters();
                    }}
                    className="mt-4 px-3.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                  >
                    {t('files.filter.reset')}
                  </button>
                )}
                {role === 'dosen' && location.kind !== 'trash' && !hasActiveFilters && (
                  <div className="flex items-center gap-2 mt-4">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setNewFolderOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-[var(--semantic-info)]" />
                      {t('files.folder.new')}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setUploadOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)]"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {t('files.action.uploadFile')}
                    </button>
                  </div>
                )}
              </div>
            ) : viewMode === 'icons' ? (
              /* ===================================================== */
              /* VIEW 2: ICONS (GRID) VIEW                             */
              /* ===================================================== */
              <div className="flex-1 overflow-y-auto p-5">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {sortedFolders.map((fld) => {
                    const isSelected = selection?.type === 'folder' && selection.id === fld.id;
                    const isDrop = dropTargetId === fld.id;
                    const childCount =
                      folders.filter((f) => f.parentId === fld.id).length +
                      files.filter((f) => f.folderId === fld.id && !f.trashed).length;

                    return (
                      <div
                        key={fld.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelection({ type: 'folder', id: fld.id });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          openFolder(fld);
                        }}
                        onContextMenu={(e) => openContextMenu(e, { type: 'folder', id: fld.id })}
                        onDragOver={(e) => {
                          if (!draggingFileId) return;
                          e.preventDefault();
                          setDropTargetId(fld.id);
                        }}
                        onDragLeave={() => setDropTargetId(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDropTargetId(null);
                          if (draggingFileId) {
                            moveFileToFolder(draggingFileId, fld.id, fld.courseId);
                            setDraggingFileId(null);
                          }
                        }}
                        className={`group p-3 rounded-xl flex flex-col items-center text-center cursor-pointer select-none transition-colors ${
                          isDrop
                            ? 'bg-[var(--brand-tint)] ring-2 ring-[var(--brand-action)]'
                            : isSelected
                            ? 'bg-[var(--brand-tint-soft)] ring-1 ring-[var(--brand-action)]/40'
                            : 'hover:bg-[var(--bg-surface-3)]/80'
                        }`}
                      >
                        <MacFolderIcon size="md" open={isDrop} />
                        {renaming?.type === 'folder' && renaming.id === fld.id ? (
                          <input
                            autoFocus
                            value={renaming.value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename();
                              if (e.key === 'Escape') setRenaming(null);
                            }}
                            className="mt-2 w-full px-1.5 py-0.5 text-xs text-center rounded border border-[var(--brand-action)] bg-[var(--bg-surface)] focus:outline-none"
                          />
                        ) : (
                          <p
                            className={`mt-2 text-xs font-medium leading-snug line-clamp-2 px-1.5 py-0.5 rounded ${
                              isSelected ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink)]'
                            }`}
                          >
                            {fld.name}
                          </p>
                        )}
                        <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 tabular-nums">
                          {t('files.itemCount', { count: childCount })}
                        </p>
                      </div>
                    );
                  })}

                  {sortedFiles.map((file) => {
                    const isSelected = selection?.type === 'file' && selection.id === file.id;
                    const isChecked = bulkSelectedIds.includes(file.id);
                    return (
                      <div
                        key={file.id}
                        draggable={role === 'dosen' && !file.trashed}
                        onDragStart={() => setDraggingFileId(file.id)}
                        onDragEnd={() => {
                          setDraggingFileId(null);
                          setDropTargetId(null);
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelection({ type: 'file', id: file.id });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setQuickLookFileId(file.id);
                        }}
                        onContextMenu={(e) => openContextMenu(e, { type: 'file', id: file.id })}
                        className={`group relative p-3 rounded-xl flex flex-col items-center text-center cursor-pointer select-none transition-colors ${
                          isSelected || isChecked
                            ? 'bg-[var(--brand-tint-soft)] ring-1 ring-[var(--brand-action)]/40'
                            : 'hover:bg-[var(--bg-surface-3)]/80'
                        }`}
                      >
                        {isLecturer && location.kind !== 'trash' && (
                          <input
                            type="checkbox"
                            aria-label={file.name}
                            checked={isChecked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setBulkSelectedIds((prev) =>
                                  prev.includes(file.id) ? prev : [...prev, file.id]
                                );
                              } else {
                                setBulkSelectedIds((prev) =>
                                  prev.filter((id) => id !== file.id)
                                );
                              }
                            }}
                            className={`absolute top-2.5 left-2.5 rounded border-[var(--border-strong)] text-[var(--brand-action)] focus:ring-[var(--brand-action)] transition-opacity ${
                              isChecked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                            }`}
                          />
                        )}
                        <div className="relative">
                          <MacFileIcon kind={file.kind} size="md" />
                          {file.starred && (
                            <Star className="w-3.5 h-3.5 text-[var(--semantic-warning)] fill-[var(--semantic-warning)] absolute -top-1 -right-2" />
                          )}
                        </div>
                        {renaming?.type === 'file' && renaming.id === file.id ? (
                          <input
                            autoFocus
                            value={renaming.value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename();
                              if (e.key === 'Escape') setRenaming(null);
                            }}
                            className="mt-2 w-full px-1.5 py-0.5 text-xs text-center rounded border border-[var(--brand-action)] bg-[var(--bg-surface)] focus:outline-none"
                          />
                        ) : (
                          <p
                            className={`mt-2 text-xs font-medium leading-snug line-clamp-2 break-all px-1.5 py-0.5 rounded ${
                              isSelected ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink)]'
                            }`}
                          >
                            {file.name}
                          </p>
                        )}
                        <div className="flex items-center justify-center gap-1.5 mt-1 text-[11px] text-[var(--text-ink-3)] font-mono tabular-nums">
                          {isLecturer && file.tags && file.tags.length > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              {file.tags.map((tc) => (
                                <span
                                  key={tc}
                                  className={`w-2 h-2 rounded-full ${getTagMeta(tc).dotClass}`}
                                />
                              ))}
                            </span>
                          )}
                          <span>{file.size}</span>
                        </div>
                        {isLecturer && !file.trashed && (
                          <div className="mt-1.5">
                            <FileVisibilityBadge
                              compact
                              visibility={file.visibility}
                              visibleSectionIds={file.visibleSectionIds}
                              sections={courseSections[file.courseId]}
                              onClick={() =>
                                setVisibilityModalTarget({ mode: 'single', file })
                              }
                            />
                          </div>
                        )}
                        {isLecturer && file.uploadedByName && (
                          <p className="mt-1 text-[10px] text-[var(--text-ink-3)] truncate max-w-full">
                            {t('files.uploader.by', { name: file.uploadedByName })}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* ===================================================== */
              /* VIEW 3: LIST VIEW (High-Density Sortable Table)       */
              /* ===================================================== */
              <div className="flex-1 overflow-auto">
                <table className="w-full table-fixed text-left text-xs border-collapse [&_td:not(:first-child)]:whitespace-nowrap [&_th:not(:first-child)]:whitespace-nowrap">
                  <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink-3)] select-none">
                    <tr>
                      {isLecturer && location.kind !== 'trash' && (
                        <th className="py-2 pl-3 pr-1 w-8">
                          <input
                            type="checkbox"
                            aria-label={t('files.bulk.selectAll')}
                            checked={
                              sortedFiles.length > 0 &&
                              sortedFiles.every((f) => bulkSelectedIds.includes(f.id))
                            }
                            onChange={(e) => {
                              e.stopPropagation();
                              if (e.target.checked) {
                                setBulkSelectedIds(sortedFiles.map((f) => f.id));
                              } else {
                                setBulkSelectedIds([]);
                              }
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="rounded border-[var(--border-strong)] text-[var(--brand-action)] focus:ring-[var(--brand-action)]"
                          />
                        </th>
                      )}
                      <th className={`py-2 ${isLecturer && location.kind !== 'trash' ? 'pl-2' : 'pl-4'} pr-2 font-medium`}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSortClick('name');
                          }}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-ink)]"
                        >
                          {t('files.col.name')}
                          {sortKey === 'name' &&
                            (sortAsc ? (
                              <ArrowUp className="w-3 h-3 text-[var(--brand-text)]" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-[var(--brand-text)]" />
                            ))}
                        </button>
                      </th>
                      {!(leftPanel.isOpen && rightPanel.isOpen) && (
                        <th className="py-2 px-2 font-medium hidden 2xl:table-cell w-[84px]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSortClick('kind');
                            }}
                            className="inline-flex items-center gap-1 hover:text-[var(--text-ink)]"
                          >
                            {t('files.col.kind')}
                            {sortKey === 'kind' &&
                              (sortAsc ? (
                                <ArrowUp className="w-3 h-3 text-[var(--brand-text)]" />
                              ) : (
                                <ArrowDown className="w-3 h-3 text-[var(--brand-text)]" />
                              ))}
                          </button>
                        </th>
                      )}
                      <th className="py-2 px-2 font-medium text-right w-[76px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSortClick('size');
                          }}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-ink)]"
                        >
                          {t('files.col.size')}
                          {sortKey === 'size' &&
                            (sortAsc ? (
                              <ArrowUp className="w-3 h-3 text-[var(--brand-text)]" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-[var(--brand-text)]" />
                            ))}
                        </button>
                      </th>
                      <th className="py-2 px-2 font-medium hidden lg:table-cell w-[96px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSortClick('date');
                          }}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-ink)]"
                        >
                          {t('files.col.modified')}
                          {sortKey === 'date' &&
                            (sortAsc ? (
                              <ArrowUp className="w-3 h-3 text-[var(--brand-text)]" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-[var(--brand-text)]" />
                            ))}
                        </button>
                      </th>
                      {isLecturer && location.kind !== 'trash' && (
                        <th className="py-2 px-2 font-medium w-[152px]">{t('files.visibility.label')}</th>
                      )}
                      {isLecturer && !(leftPanel.isOpen && rightPanel.isOpen) && (
                        <th className="py-2 px-2 font-medium hidden xl:table-cell w-[88px]">{t('files.location.aiContext')}</th>
                      )}
                      <th className="py-2 pr-3 pl-1 w-9" />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedFolders.map((fld) => {
                      const isSelected = selection?.type === 'folder' && selection.id === fld.id;
                      const isDrop = dropTargetId === fld.id;
                      const childCount =
                        folders.filter((f) => f.parentId === fld.id).length +
                        files.filter((f) => f.folderId === fld.id && !f.trashed).length;
                      const courseCode = courses.find((c) => c.id === fld.courseId)?.code;

                      return (
                        <tr
                          key={fld.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelection({ type: 'folder', id: fld.id });
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            openFolder(fld);
                          }}
                          onContextMenu={(e) => openContextMenu(e, { type: 'folder', id: fld.id })}
                          onDragOver={(e) => {
                            if (!draggingFileId) return;
                            e.preventDefault();
                            setDropTargetId(fld.id);
                          }}
                          onDragLeave={() => setDropTargetId(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDropTargetId(null);
                            if (draggingFileId) {
                              moveFileToFolder(draggingFileId, fld.id, fld.courseId);
                              setDraggingFileId(null);
                            }
                          }}
                          className={`border-b border-[var(--border-subtle)] cursor-pointer select-none transition-colors ${
                            isDrop
                              ? 'bg-[var(--brand-tint)]/80 outline-2 -outline-offset-2 outline-[var(--brand-action)]'
                              : isSelected
                              ? 'bg-[var(--brand-action)] text-white'
                              : 'odd:bg-[var(--bg-surface)] even:bg-[var(--bg-surface-2)]/50 hover:bg-[var(--bg-surface-3)]/70 text-[var(--text-ink)]'
                          }`}
                        >
                          {isLecturer && location.kind !== 'trash' && <td className="py-2 pl-3 pr-1 w-7" />}
                          <td className={`py-2 ${isLecturer && location.kind !== 'trash' ? 'pl-2' : 'pl-4'} pr-2`}>
                            <div className="flex items-center gap-2.5 min-w-0">
                              <MacFolderIcon size="sm" open={isDrop} />
                              {renaming?.type === 'folder' && renaming.id === fld.id ? (
                                <input
                                  autoFocus
                                  value={renaming.value}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                                  onBlur={commitRename}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitRename();
                                    if (e.key === 'Escape') setRenaming(null);
                                  }}
                                  className="px-1.5 py-0.5 text-xs rounded border border-[var(--brand-action)]/50 bg-[var(--bg-surface)] text-[var(--text-ink)] focus:outline-none"
                                />
                              ) : (
                                <span className="font-medium truncate">{fld.name}</span>
                              )}
                              {!filterCourseId && location.kind === 'all' && courseCode && (
                                <span
                                  className={`text-[11px] font-mono shrink-0 ${
                                    isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                                  }`}
                                >
                                  · {courseCode}
                                </span>
                              )}
                            </div>
                          </td>
                          {!(leftPanel.isOpen && rightPanel.isOpen) && (
                            <td
                              className={`py-2 px-2 hidden 2xl:table-cell ${
                                isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                              }`}
                            >
                              {t('files.kind.folder')}
                            </td>
                          )}
                          <td
                            className={`py-2 px-2 text-right font-mono tabular-nums ${
                              isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                            }`}
                          >
                            {t('files.itemCount', { count: childCount })}
                          </td>
                          <td
                            className={`py-2 px-2 hidden lg:table-cell font-mono tabular-nums ${
                              isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                            }`}
                          >
                            {fld.createdAt}
                          </td>
                          {isLecturer && location.kind !== 'trash' && (
                            <td
                              className={`py-2 px-2 ${
                                isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                              }`}
                            >
                              -
                            </td>
                          )}
                          {isLecturer && !(leftPanel.isOpen && rightPanel.isOpen) && (
                            <td
                              className={`py-2 px-2 hidden xl:table-cell ${
                                isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                              }`}
                            >
                              -
                            </td>
                          )}
                          <td className="py-2 pr-3 pl-1 text-right">
                            <button
                              type="button"
                              aria-label={t('files.row.folderActions')}
                              onClick={(e) => openContextMenu(e, { type: 'folder', id: fld.id })}
                              className={`p-1 rounded ${
                                isSelected ? 'hover:bg-white/20 text-white' : 'hover:bg-[var(--border-strong)]/80 text-[var(--text-ink-3)]'
                              }`}
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}

                    {sortedFiles.map((file) => {
                      const isSelected = selection?.type === 'file' && selection.id === file.id;
                      const isChecked = bulkSelectedIds.includes(file.id);
                      const courseCode = courses.find((c) => c.id === file.courseId)?.code;
                      return (
                        <tr
                          key={file.id}
                          draggable={isLecturer && !file.trashed}
                          onDragStart={() => setDraggingFileId(file.id)}
                          onDragEnd={() => {
                            setDraggingFileId(null);
                            setDropTargetId(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelection({ type: 'file', id: file.id });
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setQuickLookFileId(file.id);
                          }}
                          onContextMenu={(e) => openContextMenu(e, { type: 'file', id: file.id })}
                          className={`border-b border-[var(--border-subtle)] cursor-pointer select-none transition-colors ${
                            isSelected
                              ? 'bg-[var(--brand-action)] text-white'
                              : 'odd:bg-[var(--bg-surface)] even:bg-[var(--bg-surface-2)]/50 hover:bg-[var(--bg-surface-3)]/70 text-[var(--text-ink)]'
                          }`}
                        >
                          {isLecturer && location.kind !== 'trash' && (
                            <td className="py-2 pl-3 pr-1 w-7" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                aria-label={file.name}
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setBulkSelectedIds((prev) =>
                                      prev.includes(file.id) ? prev : [...prev, file.id]
                                    );
                                  } else {
                                    setBulkSelectedIds((prev) =>
                                      prev.filter((id) => id !== file.id)
                                    );
                                  }
                                }}
                                className="rounded border-[var(--border-strong)] text-[var(--brand-action)] focus:ring-[var(--brand-action)]"
                              />
                            </td>
                          )}
                          <td className={`py-2 ${isLecturer && location.kind !== 'trash' ? 'pl-2' : 'pl-4'} pr-2`}>
                            <div className="flex items-center gap-2.5 min-w-0">
                              <MacFileIcon kind={file.kind} size="sm" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {renaming?.type === 'file' && renaming.id === file.id ? (
                                    <input
                                      autoFocus
                                      value={renaming.value}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                                      onBlur={commitRename}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') commitRename();
                                        if (e.key === 'Escape') setRenaming(null);
                                      }}
                                      className="px-1.5 py-0.5 text-xs rounded border border-[var(--brand-action)]/50 bg-[var(--bg-surface)] text-[var(--text-ink)] focus:outline-none"
                                    />
                                  ) : (
                                    <span className="font-medium truncate" title={file.name}>{file.name}</span>
                                  )}
                                  {file.starred && (
                                    <Star
                                      className={`w-3 h-3 shrink-0 ${
                                        isSelected
                                          ? 'text-[var(--on-brand)] fill-[var(--on-brand)]'
                                          : 'text-[var(--semantic-warning)] fill-[var(--semantic-warning)]'
                                      }`}
                                    />
                                  )}
                                  {isLecturer && file.tags && file.tags.length > 0 && (
                                    <span className="inline-flex items-center gap-1 shrink-0">
                                      {file.tags.map((tc) => (
                                        <span
                                          key={tc}
                                          title={t(getTagMeta(tc).labelKey)}
                                          className={`w-2 h-2 rounded-full ${getTagMeta(tc).dotClass}`}
                                        />
                                      ))}
                                    </span>
                                  )}
                                  {!filterCourseId && location.kind !== 'course' && courseCode && (
                                    <span
                                      className={`text-[11px] font-mono shrink-0 ${
                                        isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                                      }`}
                                    >
                                      · {courseCode}
                                    </span>
                                  )}
                                </div>
                                {isLecturer && file.uploadedByName && (
                                  <p
                                    className={`text-[10px] truncate ${
                                      isSelected ? 'text-white/80' : 'text-[var(--text-ink-3)]'
                                    }`}
                                  >
                                    {t('files.uploader.by', { name: file.uploadedByName })}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          {!(leftPanel.isOpen && rightPanel.isOpen) && (
                            <td
                              className={`py-2 px-2 hidden 2xl:table-cell uppercase font-mono text-[11px] ${
                                isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                              }`}
                            >
                              {t(FILE_KIND_LABEL_KEYS[file.kind])}
                            </td>
                          )}
                          <td
                            className={`py-2 px-2 text-right font-mono tabular-nums ${
                              isSelected ? 'text-white/85' : 'text-[var(--text-ink-2)]'
                            }`}
                          >
                            {file.size}
                          </td>
                          <td
                            className={`py-2 px-2 hidden lg:table-cell font-mono tabular-nums ${
                              isSelected ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                            }`}
                          >
                            {file.uploadedAt}
                          </td>
                          {isLecturer && location.kind !== 'trash' && (
                            <td className="py-2 px-2">
                              <FileVisibilityBadge
                                compact
                                selected={isSelected}
                                visibility={file.visibility}
                                visibleSectionIds={file.visibleSectionIds}
                                sections={courseSections[file.courseId]}
                                onClick={() =>
                                  setVisibilityModalTarget({ mode: 'single', file })
                                }
                              />
                            </td>
                          )}
                          {isLecturer && !(leftPanel.isOpen && rightPanel.isOpen) && (
                            <td className="py-2 px-2 hidden xl:table-cell">
                              <span
                                className={`text-xs font-medium ${
                                  isSelected
                                    ? 'text-white'
                                    : file.attachedToAI
                                    ? 'text-[var(--semantic-success)]'
                                    : 'text-[var(--text-ink-3)]'
                                }`}
                              >
                                {file.attachedToAI ? t('files.ai.attached') : t('files.ai.off')}
                              </span>
                            </td>
                          )}
                          <td className="py-2 pr-3 pl-1 text-right">
                            <div className="inline-flex items-center justify-end gap-0.5">
                              {isLecturer && file.trashed && (
                                <button
                                  type="button"
                                  title={t('files.action.putBack')}
                                  aria-label={t('files.action.putBack')}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    restoreTrashedFile(file.id);
                                  }}
                                  className={`p-1 rounded ${
                                    isSelected ? 'hover:bg-white/20 text-white' : 'hover:bg-[var(--border-strong)]/80 text-[var(--semantic-success)]'
                                  }`}
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={t('files.row.fileActions')}
                                onClick={(e) => openContextMenu(e, { type: 'file', id: file.id })}
                                className={`p-1 rounded ${
                                  isSelected ? 'hover:bg-white/20 text-white' : 'hover:bg-[var(--border-strong)]/80 text-[var(--text-ink-3)]'
                                }`}
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

      </WorkspaceShell>

      {/* FILTER & SORT TOOLBAR POPOVER */}
      <AnimatePresence>
        {filterPopover && (
          <motion.div
            key="files-filter-popover"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -5 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: reducedMotion ? { duration: 0.08 } : FAST_TRANSITION,
            }}
            exit={{
              opacity: 0,
              scale: reducedMotion ? 1 : 0.97,
              y: reducedMotion ? 0 : -3,
              transition: reducedMotion ? { duration: 0.08 } : { duration: 0.11, ease: [0.16, 1, 0.3, 1] },
            }}
            style={{ top: filterPopover.top, right: filterPopover.right }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-72 bg-[var(--bg-surface)]/98 backdrop-blur-md border border-[var(--border-subtle)] rounded-xl shadow-xl p-3.5 space-y-3.5 text-xs origin-top-right"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--text-ink)]">{t('files.sort.sheetTitle')}</p>
              {(activeFilterCount > 0 || sortKey !== 'name' || !sortAsc) && (
                <button
                  type="button"
                  onClick={() => {
                    setVisibilityFilter('any');
                    setKindFilter('any');
                    setSortKey('name');
                    setSortAsc(true);
                  }}
                  className="text-[11px] font-medium text-[var(--brand-text)] hover:underline"
                >
                  {t('files.filter.reset')}
                </button>
              )}
            </div>

            {isLecturer && location.kind !== 'trash' && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-[var(--text-ink-3)]">{t('files.visibility.label')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'any', label: t('files.visibility.filterAll') },
                      { id: 'all', label: t('files.visibility.badgeAll') },
                      { id: 'sections', label: t('files.visibility.optionSections') },
                      { id: 'activities_only', label: t('files.visibility.badgeActivitiesOnly') },
                      { id: 'lecturer_only', label: t('files.visibility.badgeLecturerOnly') },
                    ] as const
                  ).map((opt) => {
                    const active = visibilityFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setVisibilityFilter(opt.id)}
                        className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[var(--text-ink-3)]">{t('files.filter.kind')}</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setKindFilter('any')}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    kindFilter === 'any'
                      ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  {t('files.filter.allKinds')}
                </button>
                {FILE_KIND_OPTIONS.map((k) => {
                  const active = kindFilter === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKindFilter(k)}
                      className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      {t(FILE_KIND_LABEL_KEYS[k])}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-medium text-[var(--text-ink-3)]">{t('files.sort.by')}</p>
                <button
                  type="button"
                  onClick={() => setSortAsc((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
                >
                  {sortAsc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                  <span>{sortAsc ? t('files.sort.asc') : t('files.sort.desc')}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'name', label: t('files.col.name') },
                    { id: 'date', label: t('files.col.modified') },
                    { id: 'size', label: t('files.col.size') },
                    { id: 'kind', label: t('files.col.kind') },
                  ] as const
                ).map((opt) => {
                  const active = sortKey === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSortClick(opt.id)}
                      className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium text-left flex items-center justify-between transition-colors ${
                        active
                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && (sortAsc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* + CREATE / UPLOAD TOOLBAR MENU */}
      <AnimatePresence>
        {createMenu && isLecturer && location.kind !== 'trash' && (
          <motion.div
            key="files-create-menu"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -5 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: reducedMotion ? { duration: 0.08 } : FAST_TRANSITION,
            }}
            exit={{
              opacity: 0,
              scale: reducedMotion ? 1 : 0.97,
              y: reducedMotion ? 0 : -3,
              transition: reducedMotion ? { duration: 0.08 } : { duration: 0.11, ease: [0.16, 1, 0.3, 1] },
            }}
            style={{ top: createMenu.top, right: createMenu.right }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-48 bg-[var(--bg-surface)]/98 backdrop-blur-md border border-[var(--border-subtle)] rounded-xl shadow-xl py-1.5 text-xs text-[var(--text-ink-2)] origin-top-right"
          >
            <ContextMenuBtn
              icon={<Upload className="w-3.5 h-3.5 text-[var(--brand-text)]" />}
              label={t('files.action.uploadFile')}
              onClick={() => {
                setCreateMenu(null);
                setUploadCourseId(activeCourseScopeId ?? courses[0]?.id ?? '');
                setUploadQueuedFiles([]);
                setUploadName('');
                setUploadText('');
                setUploadVisibility('lecturer_only');
                setUploadSectionIds([]);
                setUploadOpen(true);
              }}
            />
            <ContextMenuBtn
              icon={<FolderPlus className="w-3.5 h-3.5 text-[var(--semantic-info)]" />}
              label={t('files.folder.new')}
              onClick={() => {
                setCreateMenu(null);
                setNewFolderOpen(true);
              }}
            />
            {activeCourseScopeId && (
              <>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <ContextMenuBtn
                  icon={<WandSparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" />}
                  label={t('files.tidy.button')}
                  onClick={() => {
                    setCreateMenu(null);
                    setTidyOpen(true);
                  }}
                />
                <ContextMenuBtn
                  icon={<History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />}
                  label={t('files.snapshots.toolbarBtn')}
                  onClick={() => {
                    setCreateMenu(null);
                    setSnapshotsOpen(true);
                  }}
                />
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* RIGHT-CLICK FINDER CONTEXT MENU */}
      <AnimatePresence>
      {contextMenu && (() => {
        const isFile = contextMenu.target.type === 'file';
        const targetFile = isFile ? files.find((f) => f.id === contextMenu.target.id) : undefined;
        const targetFolder = !isFile ? folders.find((f) => f.id === contextMenu.target.id) : undefined;
        if (!targetFile && !targetFolder) return null;

        return (
          <motion.div
            key={`${contextMenu.target.type}:${contextMenu.target.id}`}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -5 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: reducedMotion ? { duration: 0.08 } : FAST_TRANSITION,
            }}
            exit={{
              opacity: 0,
              scale: reducedMotion ? 1 : 0.97,
              y: reducedMotion ? 0 : -3,
              transition: reducedMotion ? { duration: 0.08 } : { duration: 0.11, ease: [0.16, 1, 0.3, 1] },
            }}
            style={{ top: contextMenu.y, left: contextMenu.x }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-52 bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-subtle)] rounded-xl shadow-xl py-1.5 text-xs text-[var(--text-ink-2)] origin-top-left"
          >
            {targetFolder && (
              <>
                <ContextMenuBtn
                  icon={<Eye className="w-3.5 h-3.5" />}
                  label={t('files.action.openFolder')}
                  onClick={() => {
                    openFolder(targetFolder);
                    setContextMenu(null);
                  }}
                />
                {isLecturer && (
                  <>
                    <ContextMenuBtn
                      icon={<Users className="w-3.5 h-3.5" />}
                      label={t('files.visibility.action')}
                      onClick={() => {
                        setVisibilityModalTarget({
                          mode: 'folder',
                          courseId: targetFolder.courseId,
                          folderId: targetFolder.id,
                          folderName: targetFolder.name,
                        });
                        setContextMenu(null);
                      }}
                    />
                    <ContextMenuBtn
                      icon={<Pencil className="w-3.5 h-3.5" />}
                      label={t('files.action.rename')}
                      onClick={() => {
                        setRenaming({ type: 'folder', id: targetFolder.id, value: targetFolder.name });
                        setContextMenu(null);
                      }}
                    />
                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                    <ContextMenuBtn
                      icon={<Trash2 className="w-3.5 h-3.5 text-[var(--semantic-danger)]" />}
                      label={t('files.action.deleteFolder')}
                      danger
                      onClick={() => {
                        deleteFolder(targetFolder.id);
                        setSelection(null);
                        setContextMenu(null);
                      }}
                    />
                  </>
                )}
              </>
            )}

            {targetFile && (
              <>
                <ContextMenuBtn
                  icon={<Eye className="w-3.5 h-3.5" />}
                  label={t('files.action.quickLook')}
                  onClick={() => {
                    setQuickLookFileId(targetFile.id);
                    setContextMenu(null);
                  }}
                />
                <ContextMenuBtn
                  icon={<Download className="w-3.5 h-3.5" />}
                  label={t('files.action.downloadFile')}
                  onClick={() => {
                    void downloadCourseFile(targetFile.id);
                    setContextMenu(null);
                  }}
                />
                <ContextMenuBtn
                  icon={<Star className="w-3.5 h-3.5" />}
                  label={targetFile.starred ? t('files.action.unstar') : t('files.action.addStar')}
                  onClick={() => {
                    toggleFileStar(targetFile.id);
                    setContextMenu(null);
                  }}
                />

                {isLecturer && !targetFile.trashed && (
                  <>
                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                    <ContextMenuBtn
                      icon={<Users className="w-3.5 h-3.5" />}
                      label={t('files.visibility.action')}
                      onClick={() => {
                        setVisibilityModalTarget({ mode: 'single', file: targetFile });
                        setContextMenu(null);
                      }}
                    />
                    <ContextMenuBtn
                      icon={<Pencil className="w-3.5 h-3.5" />}
                      label={t('files.action.rename')}
                      onClick={() => {
                        setRenaming({ type: 'file', id: targetFile.id, value: targetFile.name });
                        setContextMenu(null);
                      }}
                    />
                    <ContextMenuBtn
                      icon={<FolderInput className="w-3.5 h-3.5" />}
                      label={t('files.action.moveToFolder')}
                      onClick={() => {
                        setMoveTargetFile(targetFile);
                        setContextMenu(null);
                      }}
                    />
                    <ContextMenuBtn
                      icon={<Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" />}
                      label={targetFile.attachedToAI ? t('files.ai.detach') : t('files.ai.attach')}
                      onClick={() => {
                        toggleFileAIContext(targetFile.id);
                        setContextMenu(null);
                      }}
                    />
                  </>
                )}

                {/* Finder Tag Dots Strip (lecturer only) */}
                {isLecturer && !targetFile.trashed && (
                  <div className="px-3 py-2 border-t border-[var(--border-subtle)] mt-1">
                    <p className="text-[10px] font-medium text-[var(--text-ink-3)] mb-1.5">{t('files.tags.title')}</p>
                    <div className="flex items-center justify-between">
                      {FINDER_TAGS.map((tg) => {
                        const active = targetFile.tags?.includes(tg.color);
                        return (
                          <button
                            key={tg.color}
                            type="button"
                            title={t(tg.labelKey)}
                            onClick={() => toggleFileTag(targetFile.id, tg.color)}
                            className={`w-4 h-4 rounded-full ${tg.dotClass} transition-transform hover:scale-110 ${
                              active ? 'ring-2 ring-offset-1 ring-[var(--text-ink)]' : ''
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                {isLecturer && (
                  <>
                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                    {targetFile.trashed ? (
                      <>
                        <ContextMenuBtn
                          icon={<RotateCcw className="w-3.5 h-3.5 text-[var(--semantic-success)]" />}
                          label={t('files.action.putBack')}
                          onClick={() => {
                            restoreTrashedFile(targetFile.id);
                            setContextMenu(null);
                          }}
                        />
                        <ContextMenuBtn
                          icon={<Trash2 className="w-3.5 h-3.5 text-[var(--semantic-danger)]" />}
                          label={t('files.action.deletePermanent')}
                          danger
                          onClick={() => {
                            permanentlyDeleteFile(targetFile.id);
                            setSelection(null);
                            setContextMenu(null);
                          }}
                        />
                      </>
                    ) : (
                      <ContextMenuBtn
                        icon={<Trash2 className="w-3.5 h-3.5 text-[var(--semantic-danger)]" />}
                        label={t('files.action.moveToTrash')}
                        danger
                        onClick={() => {
                          trashFile(targetFile.id);
                          setSelection(null);
                          setContextMenu(null);
                        }}
                      />
                    )}
                  </>
                )}
              </>
            )}
          </motion.div>
        );
      })()}
      </AnimatePresence>

      {/* QUICK LOOK MODAL (Spacebar / Double-Click File) */}
      <AnimatedModal
        open={Boolean(quickLookFile)}
        onBackdropClick={() => setQuickLookFileId(null)}
        panelClassName={`bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl w-full flex flex-col overflow-hidden transition-[max-width,height] duration-200 ${
          quickLookExpanded ? 'max-w-[96vw] h-[94vh]' : 'max-w-4xl h-[86vh]'
        }`}
        ariaLabel={quickLookFile?.name ?? t('files.action.quickLook')}
      >
        {quickLookFile && (
          <>
            <div className="px-5 py-3 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <MacFileIcon kind={quickLookFile.kind} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-ink)] truncate">{quickLookFile.name}</p>
                  <p className="text-[11px] font-mono text-[var(--text-ink-3)] tabular-nums">
                    {courses.find((c) => c.id === quickLookFile.courseId)?.code} · {quickLookFile.size} ·{' '}
                    {quickLookFile.uploadedAt}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isLecturer && (
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] mr-1">
                    <button
                      type="button"
                      onClick={() => setQuickLookTab('document')}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        quickLookTab === 'document'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                      }`}
                    >
                      {t('preview.tab.document')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickLookTab('details')}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        quickLookTab === 'details'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                      }`}
                    >
                      {t('preview.tab.details')}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setQuickLookExpanded((v) => !v)}
                  aria-label={quickLookExpanded ? t('preview.action.collapse') : t('preview.action.expand')}
                  title={quickLookExpanded ? t('preview.action.collapse') : t('preview.action.expand')}
                  className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] flex items-center justify-center"
                >
                  {quickLookExpanded ? (
                    <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void downloadCourseFile(quickLookFile.id)}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t('files.action.download')}
                </button>
                <button
                  type="button"
                  onClick={() => setQuickLookFileId(null)}
                  className="w-8 h-8 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--border-strong)]/70 flex items-center justify-center"
                  aria-label={t('files.action.closeQuickLook')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {!isLecturer || quickLookTab === 'document' ? (
              <FilePreviewBody
                target={{
                  kind: 'courseFile',
                  fileId: quickLookFile.id,
                  fileName: quickLookFile.name,
                  subtitle: `${courses.find((c) => c.id === quickLookFile.courseId)?.code ?? ''} · ${quickLookFile.size}`,
                  extractedText: isLecturer ? quickLookFile.extractedText : undefined,
                }}
                keyboardEnabled
                onDownload={() => void downloadCourseFile(quickLookFile.id)}
              />
            ) : (
              <div className="p-6 overflow-y-auto space-y-5 flex-1">
                <div className="p-4 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                  {quickLookFile.extractedText ?? ''}
                </div>

                {quickLookFile.aiSuggestions && (
                  <div className="p-4 rounded-xl bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25/80 space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--text-ink)]">{t('files.ai.suggestions')}</p>
                    <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                      {quickLookFile.aiSuggestions}
                    </p>
                  </div>
                )}

                {(quickLookFile.versions ?? []).length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-ink-2)]">{t('files.version.saved')}</p>
                    {(quickLookFile.versions ?? []).map((ver) => (
                      <div
                        key={ver.id}
                        className="px-3.5 py-2.5 rounded-lg border border-[var(--border-subtle)] flex items-center justify-between text-xs"
                      >
                        <div>
                          <p className="font-medium text-[var(--text-ink)]">{ver.label}</p>
                          <p className="text-[var(--text-ink-3)] font-mono text-[11px]">
                            {ver.savedAt} · {ver.size}
                          </p>
                        </div>
                        {!quickLookFile.trashed && (
                          <button
                            type="button"
                            onClick={() => restoreFileVersion(quickLookFile.id, ver.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {t('files.action.restore')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </AnimatedModal>

      {/* MOVE TO FOLDER MODAL (Single or Bulk) */}
      <AnimatedModal
        open={Boolean(moveTargetFile || bulkMoveTarget)}
        onBackdropClick={() => {
          setMoveTargetFile(null);
          setBulkMoveTarget(null);
        }}
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full overflow-hidden"
        ariaLabel={t('files.move.title')}
      >
        {(moveTargetFile || bulkMoveTarget) && (() => {
          const targetCourseId = moveTargetFile ? moveTargetFile.courseId : bulkMoveTarget!.courseId;
          const modalTitle = moveTargetFile
            ? t('files.move.title')
            : t('files.move.titleMany', { count: bulkMoveTarget!.fileIds.length });
          const modalSubtitle = moveTargetFile
            ? moveTargetFile.name
            : courses.find((c) => c.id === targetCourseId)?.code ?? '';
          const applyMove = (destFolderId: string | null, destCourseId: string) => {
            if (moveTargetFile) {
              moveFileToFolder(moveTargetFile.id, destFolderId, destCourseId);
              setMoveTargetFile(null);
            } else if (bulkMoveTarget) {
              for (const id of bulkMoveTarget.fileIds) {
                moveFileToFolder(id, destFolderId, destCourseId);
              }
              setBulkMoveTarget(null);
              setBulkSelectedIds([]);
            }
          };
          return (
            <>
              <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[var(--text-ink)]">{modalTitle}</h3>
                  <p className="text-xs text-[var(--text-ink-3)] truncate">{modalSubtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMoveTargetFile(null);
                    setBulkMoveTarget(null);
                  }}
                  className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 max-h-72 overflow-y-auto space-y-1">
                <button
                  type="button"
                  onClick={() => applyMove(null, targetCourseId)}
                  className="w-full px-3 py-2 rounded-lg text-left text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--brand-tint)] flex items-center gap-2"
                >
                  <HardDrive className="w-4 h-4 text-[var(--text-ink-3)]" />
                  {t('files.location.courseRootOf', { code: courses.find((c) => c.id === targetCourseId)?.code ?? '' })}
                </button>
                {folders
                  .filter((fl) =>
                    bulkMoveTarget
                      ? fl.courseId === targetCourseId
                      : !filterCourseId || fl.courseId === filterCourseId
                  )
                  .map((fl) => (
                    <button
                      key={fl.id}
                      type="button"
                      onClick={() => applyMove(fl.id, fl.courseId)}
                      className="w-full px-3 py-2 rounded-lg text-left text-xs text-[var(--text-ink-2)] hover:bg-[var(--brand-tint)] flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <MacFolderIcon size="sm" />
                        <span className="truncate font-medium">{fl.name}</span>
                      </span>
                      <span className="text-[11px] font-mono text-[var(--text-ink-3)] shrink-0">
                        {courses.find((c) => c.id === fl.courseId)?.code}
                      </span>
                    </button>
                  ))}
              </div>
            </>
          );
        })()}
      </AnimatedModal>

      {/* UPLOAD MODAL */}
      <AnimatedModal
        open={uploadOpen && role === 'dosen'}
        onBackdropClick={() => setUploadOpen(false)}
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full overflow-hidden"
        ariaLabel={t('files.upload.titleTo', { location: locationTitle })}
      >
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">{t('files.upload.titleTo', { location: locationTitle })}</h3>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {t('files.upload.note')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-5 space-y-3.5">
              {!activeCourseScopeId && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('files.info.course')}</label>
                  <Select
                    value={uploadCourseId}
                    onChange={(e) => setUploadCourseId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs bg-[var(--bg-surface)]"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.title}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <label className="flex flex-col items-center justify-center gap-1.5 p-5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] cursor-pointer text-xs text-[var(--text-ink-2)] text-center">
                <Upload className="w-5 h-5 text-[var(--brand-text)]" />
                <span className="font-medium">
                  {uploadQueuedFiles.length > 1
                    ? t('files.upload.multiSelected', { count: uploadQueuedFiles.length })
                    : uploadName || t('files.upload.chooseFiles')}
                </span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFilePicker(e.target.files)}
                />
              </label>

              {uploadQueuedFiles.length > 1 ? (
                <div className="max-h-36 overflow-y-auto space-y-1 p-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  {uploadQueuedFiles.map((qf, idx) => (
                    <div
                      key={`${qf.name}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-md bg-[var(--bg-surface)]"
                    >
                      <span className="truncate font-medium text-[var(--text-ink)]" title={qf.name}>
                        {qf.name}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setUploadQueuedFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={t('common.delete')}
                        className="text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('files.upload.fileName')}</label>
                      <input
                        required
                        value={uploadName}
                        onChange={(e) => {
                          setUploadName(e.target.value);
                          setUploadKind(detectFileKind(e.target.value));
                        }}
                        placeholder="Woche5-Grammatik-Notizen.pdf"
                        className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('files.col.kind')}</label>
                      <Select
                        value={uploadKind}
                        onChange={(e) => setUploadKind(e.target.value as CourseFileKind)}
                        className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-xs bg-[var(--bg-surface)]"
                      >
                        <option value="pdf">{t('files.kind.pdf')}</option>
                        <option value="doc">{t('files.kind.doc')}</option>
                        <option value="slides">{t('files.kind.slides')}</option>
                        <option value="dataset">{t('files.kind.dataset')}</option>
                        <option value="image">{t('files.kind.image')}</option>
                        <option value="audio">{t('files.kind.audio')}</option>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                      {t('files.upload.textPreviewLabel')}
                    </label>
                    <textarea
                      rows={3}
                      value={uploadText}
                      onChange={(e) => setUploadText(e.target.value)}
                      placeholder={t('files.upload.textPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
                    />
                  </div>
                </>
              )}

              {currentFolderId === null && (
                <AutoFolderCheckbox checked={uploadAutoFolder} onChange={setUploadAutoFolder} fileName={uploadName} />
              )}

              {/* Upload Visibility Picker (defaults to Lecturer only / draft) */}
              {(() => {
                const targetCourse = activeCourseScopeId ?? uploadCourseId;
                const targetSections = courseSections[targetCourse] ?? [];
                return (
                  <div className="space-y-2 pt-1">
                    <label className="block text-xs font-medium text-[var(--text-ink-2)]">
                      {t('files.visibility.label')}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'lecturer_only', label: t('files.visibility.badgeLecturerOnly'), icon: Lock },
                          { id: 'activities_only', label: t('files.visibility.badgeActivitiesOnly'), icon: BookOpen },
                          { id: 'all', label: t('files.visibility.badgeAll'), icon: Globe },
                          { id: 'sections', label: t('files.visibility.optionSections'), icon: Users },
                        ] as const
                      ).map((opt) => {
                        const OptIcon = opt.icon;
                        const active = uploadVisibility === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setUploadVisibility(opt.id)}
                            className={`px-2.5 py-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                              active
                                ? 'bg-[var(--brand-tint-soft)] border-[var(--brand-action)] text-[var(--brand-text)]'
                                : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                            }`}
                          >
                            <OptIcon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    {uploadVisibility === 'sections' && (
                      <div className="p-2.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                        {targetSections.length === 0 ? (
                          <p className="text-[11px] text-[var(--semantic-warning)]">
                            {t('files.visibility.noSectionsInCourse')}
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {targetSections.map((sec) => {
                              const picked = uploadSectionIds.includes(sec.id);
                              return (
                                <button
                                  key={sec.id}
                                  type="button"
                                  onClick={() =>
                                    setUploadSectionIds((prev) =>
                                      prev.includes(sec.id)
                                        ? prev.filter((id) => id !== sec.id)
                                        : [...prev, sec.id]
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium ${
                                    picked
                                      ? 'bg-[var(--brand-action)] border-[var(--brand-action)] text-white'
                                      : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-ink-2)]'
                                  }`}
                                >
                                  {picked && <Check className="w-3 h-3" />}
                                  <span>{sec.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={
                    uploadSubmitting ||
                    (uploadVisibility === 'sections' && uploadSectionIds.length === 0)
                  }
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40"
                >
                  {uploadSubmitting ? t('files.upload.uploading') : t('files.action.uploadToFolder')}
                </button>
              </div>
            </form>
      </AnimatedModal>

      {isLecturer && (
        <FileVisibilityModal
          target={visibilityModalTarget}
          onClose={() => setVisibilityModalTarget(null)}
          onApplied={() => setBulkSelectedIds([])}
        />
      )}

      {isLecturer && activeCourseScopeId && (
        <TidyFilesModal open={tidyOpen} courseId={activeCourseScopeId} onClose={() => setTidyOpen(false)} />
      )}

      {isLecturer && activeCourseScopeId && (
        <FolderSnapshotsModal
          open={snapshotsOpen}
          courseId={activeCourseScopeId}
          folderId={currentFolderId}
          folderName={
            currentFolderId
              ? folders.find((f) => f.id === currentFolderId)?.name ?? t('files.snapshots.courseRoot')
              : t('files.snapshots.courseRoot')
          }
          activeFilesInFolder={files.filter(
            (f) =>
              f.courseId === activeCourseScopeId &&
              f.folderId === currentFolderId &&
              !f.trashed
          )}
          onClose={() => setSnapshotsOpen(false)}
          onRestored={refreshWorkspace}
        />
      )}
    </div>
  );
};

// Quiet macOS Sidebar Row Helper
const SidebarItem: React.FC<{
  active: boolean;
  icon: React.ReactNode;
  label: string;
  count?: number;
  onClick: () => void;
}> = ({ active, icon, label, count, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-xs transition-colors ${
      active
        ? 'bg-[var(--bg-surface-3)] text-[var(--text-ink)] font-semibold'
        : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]/60'
    }`}
  >
    <span className="flex items-center gap-2 min-w-0">
      {icon}
      <span className="truncate">{label}</span>
    </span>
    {count !== undefined && (
      <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)] shrink-0">{count}</span>
    )}
  </button>
);

const ContextMenuBtn: React.FC<{
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}> = ({ icon, label, danger, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full px-3 py-1.5 text-left flex items-center gap-2 transition-colors ${
      danger ? 'text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]' : 'text-[var(--text-ink-2)] hover:bg-[var(--brand-action-hover)] hover:text-white'
    }`}
  >
    {icon}
    <span className="truncate">{label}</span>
  </button>
);
