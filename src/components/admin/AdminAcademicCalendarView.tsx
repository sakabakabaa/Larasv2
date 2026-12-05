import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TranslationKey } from '../../i18n';
import type {
  AcademicCalendarEvent,
  AcademicCalendarEventCategory,
  AcademicExamKind,
  AcademicSemester,
  AcademicTerm,
} from '../../types/lms';
import { api, generateRequestId, type AcademicCalendarImportResult } from '../../data/api';
import {
  ACADEMIC_EVENT_CATEGORIES,
  ACADEMIC_EXAM_KINDS,
  ACADEMIC_SEMESTERS,
  defaultBlocksTeachingForCategory,
  findActiveTermForDate,
  getTeachingWeekForDate,
  validateAcademicYearFormat,
  type V1CalendarJsonPayload,
} from '../../shared/academicSchedule';
import {
  addDaysIso,
  addMonthsIso,
  buildCalendarEvents,
  getMonthGridIso,
  isValidIsoDate,
  parseIsoDate,
  type CalendarDisplayEvent,
} from '../../shared/calendarLayout';
import {
  computeCalendarNavDirection,
  type CalendarNavDirection,
} from '../../shared/calendarMotionHelpers';
import { EmptyState, ForbiddenState, LogoLoader } from '../states';
import { AnimatedModal, CalendarHeadingFlip, SlidingTabIndicator } from '../motion';
import { DateField, Select } from '../ui/controls';
import { CalendarMonthView } from '../calendar/CalendarMonthView';
import { CalendarAgendaView } from '../calendar/CalendarAgendaView';
import { formatFullDateLabel, formatMonthYear } from '../calendar/calendarFormatting';
import { AdminSegmentedBar } from './AdminCharts';

const CATEGORY_LABEL_KEYS: Record<AcademicCalendarEventCategory, TranslationKey> = {
  national_holiday: 'academicCalendar.category.national_holiday',
  collective_leave: 'academicCalendar.category.collective_leave',
  term_marker: 'academicCalendar.category.term_marker',
  exam_period: 'academicCalendar.category.exam_period',
  registration: 'academicCalendar.category.registration',
  graduation: 'academicCalendar.category.graduation',
  other: 'academicCalendar.category.other',
};

const SEMESTER_LABEL_KEYS: Record<AcademicSemester, TranslationKey> = {
  ganjil: 'academicCalendar.semester.ganjil',
  genap: 'academicCalendar.semester.genap',
};

function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface TermFormState {
  id: string | null;
  name: string;
  academicYear: string;
  semester: AcademicSemester;
  startDate: string;
  endDate: string;
  teachingWeeks: string;
  isCurrent: boolean;
}

interface EventFormState {
  id: string | null;
  termId: string;
  title: string;
  startDate: string;
  endDate: string;
  category: AcademicCalendarEventCategory;
  examKind: AcademicExamKind | '';
  blocksTeaching: boolean;
  sourceLabel: string;
  sourceUrl: string;
  note: string;
}

const EMPTY_TERM_FORM: TermFormState = {
  id: null,
  name: '',
  academicYear: '',
  semester: 'ganjil',
  startDate: '',
  endDate: '',
  teachingWeeks: '16',
  isCurrent: false,
};

const EMPTY_EVENT_FORM: EventFormState = {
  id: null,
  termId: '',
  title: '',
  startDate: '',
  endDate: '',
  category: 'national_holiday',
  examKind: '',
  blocksTeaching: true,
  sourceLabel: '',
  sourceUrl: '',
  note: '',
};

interface AdminAcademicCalendarViewProps {
  initialTab?: 'calendar' | 'terms' | 'events';
}

export const AdminAcademicCalendarView: React.FC<AdminAcademicCalendarViewProps> = ({
  initialTab = 'calendar',
}) => {
  const {
    role,
    navigate,
    academicTerms,
    academicCalendarEvents,
    createAcademicTerm,
    updateAcademicTerm,
    setCurrentAcademicTerm,
    closeAcademicTerm,
    deleteAcademicTerm,
    createAcademicCalendarEvent,
    updateAcademicCalendarEvent,
    deleteAcademicCalendarEvent,
    importAcademicCalendarEvents,
    exportAcademicCalendarEvents,
    pushToast,
    workspaceLoading,
  } = useLMS();
  const { t, locale } = useI18n();

  const [tab, setTab] = useState<'calendar' | 'terms' | 'events'>(initialTab);
  const todayIso = useMemo(() => api.schedule.getTodayIso(), []);
  const [calendarSubView, setCalendarSubView] = useState<'month' | 'agenda'>('month');
  const [calendarAnchorIso, setCalendarAnchorIso] = useState<string>(todayIso);
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [calendarNavDir, setCalendarNavDir] = useState<CalendarNavDirection>(0);
  const selectedDayPanelRef = useRef<HTMLDivElement | null>(null);
  const [settingCurrentId, setSettingCurrentId] = useState<string | null>(null);
  const [closeTermTarget, setCloseTermTarget] = useState<AcademicTerm | null>(null);
  const [closeSelfEnrollOpt, setCloseSelfEnrollOpt] = useState(true);
  const [archiveCoursesOpt, setArchiveCoursesOpt] = useState(false);
  const [closeTermBusy, setCloseTermBusy] = useState(false);
  const [closeTermError, setCloseTermError] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleTabChange = (next: 'calendar' | 'terms' | 'events') => {
    setTab(next);
    navigate({ view: 'academic_calendar', tab: next }, { replace: true });
  };

  // Event filters
  const [filterTermId, setFilterTermId] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Term modal state
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [termForm, setTermForm] = useState<TermFormState>(EMPTY_TERM_FORM);
  const [termSaving, setTermSaving] = useState(false);
  const [termError, setTermError] = useState<string | null>(null);

  // Term delete modal
  const [deleteTermTarget, setDeleteTermTarget] = useState<AcademicTerm | null>(null);
  const [deleteTermBusy, setDeleteTermBusy] = useState(false);
  const [deleteTermError, setDeleteTermError] = useState<string | null>(null);

  // Event modal state
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [eventForm, setEventForm] = useState<EventFormState>(EMPTY_EVENT_FORM);
  const [eventSaving, setEventSaving] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);

  // Event delete modal
  const [deleteEventTarget, setDeleteEventTarget] = useState<AcademicCalendarEvent | null>(null);
  const [deleteEventBusy, setDeleteEventBusy] = useState(false);

  // Import modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importRawText, setImportRawText] = useState('');
  const [importTermId, setImportTermId] = useState<string>('');
  const [importPreview, setImportPreview] = useState<AcademicCalendarImportResult | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importExtracting, setImportExtracting] = useState(false);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [exporting, setExporting] = useState(false);

  const termsById = useMemo(
    () => new Map(academicTerms.map((term) => [term.id, term])),
    [academicTerms]
  );

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return academicCalendarEvents.filter((ev) => {
      if (filterTermId === 'global' && ev.termId !== null) return false;
      if (filterTermId !== 'all' && filterTermId !== 'global' && ev.termId !== filterTermId) {
        return false;
      }
      if (filterCategory !== 'all' && ev.category !== filterCategory) return false;
      if (q) {
        const hay = `${ev.title} ${ev.note ?? ''} ${ev.sourceLabel ?? ''} ${ev.startDate} ${ev.endDate ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [academicCalendarEvents, filterTermId, filterCategory, searchQuery]);

  const eventsById = useMemo(
    () => new Map(academicCalendarEvents.map((ev) => [ev.id, ev])),
    [academicCalendarEvents]
  );

  const calendarMonthGrid = useMemo(
    () => getMonthGridIso(calendarAnchorIso),
    [calendarAnchorIso]
  );

  const { calendarRangeStart, calendarRangeEnd } = useMemo(() => {
    if (calendarSubView === 'agenda') {
      return {
        calendarRangeStart: calendarAnchorIso,
        calendarRangeEnd: addDaysIso(calendarAnchorIso, 60),
      };
    }
    return {
      calendarRangeStart: calendarMonthGrid[0],
      calendarRangeEnd: calendarMonthGrid[calendarMonthGrid.length - 1],
    };
  }, [calendarAnchorIso, calendarMonthGrid, calendarSubView]);

  const calendarDisplayEvents = useMemo(
    () =>
      buildCalendarEvents({
        courses: [],
        liveSessions: [],
        assignments: [],
        exams: [],
        personalEvents: [],
        academicEvents: filteredEvents,
        rangeStartIso: calendarRangeStart,
        rangeEndIso: calendarRangeEnd,
      }),
    [filteredEvents, calendarRangeStart, calendarRangeEnd]
  );

  const blockedTitlesByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ev of filteredEvents) {
      if (!ev.blocksTeaching || ev.category === 'exam_period') continue;
      if (!isValidIsoDate(ev.startDate)) continue;
      const effectiveEnd =
        ev.endDate && isValidIsoDate(ev.endDate) && ev.endDate >= ev.startDate
          ? ev.endDate
          : ev.startDate;
      if (effectiveEnd < calendarRangeStart || ev.startDate > calendarRangeEnd) continue;
      const spanStart = ev.startDate < calendarRangeStart ? calendarRangeStart : ev.startDate;
      const spanEnd = effectiveEnd > calendarRangeEnd ? calendarRangeEnd : effectiveEnd;
      const spanDays = Math.min(
        180,
        Math.max(
          0,
          Math.round(
            (parseIsoDate(spanEnd).getTime() - parseIsoDate(spanStart).getTime()) / 86_400_000
          )
        )
      );
      for (let offset = 0; offset <= spanDays; offset++) {
        const iso = addDaysIso(spanStart, offset);
        const existing = map.get(iso);
        if (existing) {
          if (!existing.includes(ev.title)) existing.push(ev.title);
        } else {
          map.set(iso, [ev.title]);
        }
      }
    }
    return map;
  }, [filteredEvents, calendarRangeStart, calendarRangeEnd]);

  const activeCalendarTermInfo = useMemo(() => {
    if (academicTerms.length === 0) return null;
    const activeTerm = findActiveTermForDate(calendarAnchorIso, academicTerms);
    if (!activeTerm) return null;
    const week = getTeachingWeekForDate(calendarAnchorIso, activeTerm);
    return { term: activeTerm, week };
  }, [academicTerms, calendarAnchorIso]);

  const selectedDayRawEvents = useMemo(() => {
    return filteredEvents.filter((ev) => {
      const effectiveEnd = ev.endDate && ev.endDate >= ev.startDate ? ev.endDate : ev.startDate;
      return selectedDateIso >= ev.startDate && selectedDateIso <= effectiveEnd;
    });
  }, [filteredEvents, selectedDateIso]);

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (
    workspaceLoading &&
    academicTerms.length === 0 &&
    academicCalendarEvents.length === 0
  ) {
    return <LogoLoader label={t('states.loading.adminCalendar')} />;
  }

  const openCreateTerm = () => {
    setTermForm(EMPTY_TERM_FORM);
    setTermError(null);
    setTermModalOpen(true);
  };

  const openEditTerm = (term: AcademicTerm) => {
    setTermForm({
      id: term.id,
      name: term.name,
      academicYear: term.academicYear,
      semester: term.semester,
      startDate: term.startDate,
      endDate: term.endDate,
      teachingWeeks: String(term.teachingWeeks),
      isCurrent: Boolean(term.isCurrent),
    });
    setTermError(null);
    setTermModalOpen(true);
  };

  const handleSetCurrentTerm = async (term: AcademicTerm) => {
    setSettingCurrentId(term.id);
    try {
      const res = await setCurrentAcademicTerm(term.id);
      if (!res.ok) {
        pushToast(res.error.message, 'error');
      }
    } finally {
      setSettingCurrentId(null);
    }
  };

  const openCloseTerm = (term: AcademicTerm) => {
    setCloseTermTarget(term);
    setCloseSelfEnrollOpt(true);
    setArchiveCoursesOpt(false);
    setCloseTermError(null);
  };

  const handleConfirmCloseTerm = async () => {
    if (!closeTermTarget) return;
    setCloseTermBusy(true);
    setCloseTermError(null);
    try {
      const res = await closeAcademicTerm(closeTermTarget.id, {
        closeSelfEnrollment: closeSelfEnrollOpt,
        archiveCourses: archiveCoursesOpt,
      });
      if (!res.ok) {
        setCloseTermError(res.error.message);
        return;
      }
      setCloseTermTarget(null);
    } finally {
      setCloseTermBusy(false);
    }
  };

  const handleSaveTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    setTermError(null);
    const weeks = Number.parseInt(termForm.teachingWeeks, 10);
    if (!termForm.name.trim() || !termForm.academicYear.trim() || !termForm.startDate || !termForm.endDate) {
      setTermError(t('academicCalendar.validation.requiredFields'));
      return;
    }
    const yearCheck = validateAcademicYearFormat(termForm.academicYear);
    if (!yearCheck.ok) {
      setTermError(yearCheck.error);
      return;
    }
    if (termForm.endDate < termForm.startDate) {
      setTermError(t('academicCalendar.validation.endBeforeStart'));
      return;
    }
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 24) {
      setTermError(t('academicCalendar.validation.weeksRange'));
      return;
    }

    setTermSaving(true);
    try {
      const payload = {
        name: termForm.name.trim(),
        academicYear: yearCheck.value,
        semester: termForm.semester,
        startDate: termForm.startDate,
        endDate: termForm.endDate,
        teachingWeeks: weeks,
        isCurrent: termForm.isCurrent,
      };
      const res = termForm.id
        ? await updateAcademicTerm(termForm.id, payload)
        : await createAcademicTerm(payload);
      if (!res.ok) {
        setTermError(res.error.message);
        return;
      }
      setTermModalOpen(false);
    } finally {
      setTermSaving(false);
    }
  };

  const handleConfirmDeleteTerm = async () => {
    if (!deleteTermTarget) return;
    setDeleteTermBusy(true);
    setDeleteTermError(null);
    try {
      const res = await deleteAcademicTerm(deleteTermTarget.id);
      if (!res.ok) {
        setDeleteTermError(res.error.message);
        return;
      }
      setDeleteTermTarget(null);
    } finally {
      setDeleteTermBusy(false);
    }
  };

  const openCreateEvent = (prefillStartDate?: string) => {
    setEventForm({
      ...EMPTY_EVENT_FORM,
      startDate: typeof prefillStartDate === 'string' ? prefillStartDate : '',
      termId: filterTermId !== 'all' && filterTermId !== 'global' ? filterTermId : '',
    });
    setEventError(null);
    setEventModalOpen(true);
  };

  const handleShiftCalendar = (dir: -1 | 1) => {
    setCalendarNavDir(dir);
    setCalendarAnchorIso((prev) => {
      const next = calendarSubView === 'month' ? addMonthsIso(prev, dir) : addDaysIso(prev, dir * 14);
      setSelectedDateIso(next);
      return next;
    });
  };

  const handleJumpCalendarToday = () => {
    setCalendarNavDir(computeCalendarNavDirection(calendarAnchorIso, todayIso));
    setCalendarAnchorIso(todayIso);
    setSelectedDateIso(todayIso);
  };

  const handleSelectCalendarEvent = (displayEv: CalendarDisplayEvent) => {
    const raw = eventsById.get(displayEv.sourceId);
    if (raw) {
      openEditEvent(raw);
    }
  };

  const openEditEvent = (ev: AcademicCalendarEvent) => {
    setEventForm({
      id: ev.id,
      termId: ev.termId ?? '',
      title: ev.title,
      startDate: ev.startDate,
      endDate: ev.endDate ?? '',
      category: ev.category,
      examKind: ev.examKind ?? '',
      blocksTeaching: ev.blocksTeaching,
      sourceLabel: ev.sourceLabel ?? '',
      sourceUrl: ev.sourceUrl ?? '',
      note: ev.note ?? '',
    });
    setEventError(null);
    setEventModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setEventError(null);
    if (!eventForm.title.trim() || !eventForm.startDate) {
      setEventError(t('academicCalendar.validation.requiredFields'));
      return;
    }
    if (eventForm.endDate && eventForm.endDate < eventForm.startDate) {
      setEventError(t('academicCalendar.validation.endBeforeStart'));
      return;
    }
    setEventSaving(true);
    try {
      const payload = {
        termId: eventForm.termId || null,
        title: eventForm.title.trim(),
        startDate: eventForm.startDate,
        endDate: eventForm.endDate || null,
        category: eventForm.category,
        examKind:
          eventForm.category === 'exam_period' && eventForm.examKind
            ? (eventForm.examKind as AcademicExamKind)
            : null,
        blocksTeaching: eventForm.blocksTeaching,
        sourceLabel: eventForm.sourceLabel.trim() || null,
        sourceUrl: eventForm.sourceUrl.trim() || null,
        note: eventForm.note.trim() || null,
      };
      const res = eventForm.id
        ? await updateAcademicCalendarEvent(eventForm.id, payload)
        : await createAcademicCalendarEvent(payload);
      if (!res.ok) {
        setEventError(res.error.message);
        return;
      }
      setEventModalOpen(false);
    } finally {
      setEventSaving(false);
    }
  };

  const handleConfirmDeleteEvent = async () => {
    if (!deleteEventTarget) return;
    setDeleteEventBusy(true);
    try {
      const res = await deleteAcademicCalendarEvent(deleteEventTarget.id);
      if (res.ok) {
        setDeleteEventTarget(null);
      } else {
        pushToast(res.error.message, 'error');
      }
    } finally {
      setDeleteEventBusy(false);
    }
  };

  const openImportModal = () => {
    setImportRawText('');
    setImportTermId('');
    setImportPreview(null);
    setImportWarnings([]);
    setImportExtracting(false);
    setImportError(null);
    setImportModalOpen(true);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isPdfOrImage =
      file.type === 'application/pdf' ||
      file.type.startsWith('image/') ||
      /\.(pdf|png|jpe?g|webp)$/i.test(file.name);

    if (isPdfOrImage) {
      if (file.size > 12 * 1024 * 1024) {
        setImportError('PDF/image file exceeds the 12 MB limit.');
        return;
      }
      setImportError(null);
      setImportWarnings([]);
      setImportPreview(null);
      setImportExtracting(true);
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const res = await api.academicCalendar.extractFromPdf(
            {
              fileName: file.name,
              mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png'),
              contentBase64: dataUrl,
              termId: importTermId || null,
            },
            generateRequestId()
          );
          if (!res.ok) {
            setImportError(res.error.message);
            return;
          }
          setImportRawText(JSON.stringify(res.data.payload, null, 2));
          setImportPreview(res.data.preview);
          setImportWarnings(res.data.warnings ?? []);
        } catch (err) {
          setImportError(err instanceof Error ? err.message : 'Failed to extract calendar from PDF.');
        } finally {
          setImportExtracting(false);
        }
      };
      reader.onerror = () => {
        setImportExtracting(false);
        setImportError('Could not read the selected file.');
      };
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setImportRawText(typeof reader.result === 'string' ? reader.result : '');
      setImportPreview(null);
      setImportWarnings([]);
      setImportError(null);
    };
    reader.readAsText(file);
  };

  const parseImportPayload = (): (V1CalendarJsonPayload & { termId?: string | null }) | null => {
    if (!importRawText.trim()) {
      setImportError(t('academicCalendar.import.emptyJson'));
      return null;
    }
    try {
      const parsed = JSON.parse(importRawText) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setImportError(t('academicCalendar.import.invalidJson'));
        return null;
      }
      const obj = parsed as V1CalendarJsonPayload;
      if (!Array.isArray(obj.events)) {
        setImportError(t('academicCalendar.import.missingEvents'));
        return null;
      }
      return {
        ...obj,
        termId: importTermId || null,
      };
    } catch {
      setImportError(t('academicCalendar.import.invalidJson'));
      return null;
    }
  };

  const handleRunImport = async (dryRun: boolean) => {
    setImportError(null);
    const payload = parseImportPayload();
    if (!payload) return;
    setImportBusy(true);
    try {
      const res = await importAcademicCalendarEvents(payload, { dryRun });
      if (!res.ok) {
        setImportError(res.error.message);
        return;
      }
      if (dryRun) {
        setImportPreview(res.data);
      } else {
        setImportModalOpen(false);
        handleTabChange('events');
      }
    } finally {
      setImportBusy(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await exportAcademicCalendarEvents();
      if (!res.ok) {
        pushToast(res.error.message, 'error');
        return;
      }
      const blob = new Blob([JSON.stringify(res.data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'academic-calendar.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      pushToast(t('academicCalendar.toast.exported'), 'success');
    } finally {
      setExporting(false);
    }
  };

  const renderCategoryBadge = (category: AcademicCalendarEventCategory, examKind: AcademicExamKind | null) => {
    const isHoliday = category === 'national_holiday' || category === 'collective_leave';
    const isExam = category === 'exam_period';
    const tone = isHoliday
      ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
      : isExam
      ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
      : 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]';
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${tone}`}>
        {t(CATEGORY_LABEL_KEYS[category])}
        {isExam && examKind ? ` · ${examKind.toUpperCase()}` : ''}
      </span>
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 sm:pt-6 pb-10 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-ink)]">
            {t('academicCalendar.title')}
          </h1>
          <p className="text-sm text-[var(--text-ink-2)] mt-1">
            {t('academicCalendar.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openImportModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {t('academicCalendar.actions.importJson')}
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || academicCalendarEvents.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {t('academicCalendar.actions.exportJson')}
          </button>
          <button
            type="button"
            onClick={() => (tab === 'terms' ? openCreateTerm() : openCreateEvent(tab === 'calendar' ? selectedDateIso : undefined))}
            className="btn-brand inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {tab === 'terms'
              ? t('academicCalendar.actions.newTerm')
              : t('academicCalendar.actions.newEvent')}
          </button>
        </div>
      </div>

      {/* Active Term Progress & Event Composition Strip */}
      {(academicTerms.length > 0 || academicCalendarEvents.length > 0) && (() => {
        const currentTerm = academicTerms.find((tm) => tm.isCurrent) ?? findActiveTermForDate(todayIso, academicTerms);
        const currentWeek = currentTerm ? getTeachingWeekForDate(todayIso, currentTerm) : null;
        const progressPct = currentTerm && currentWeek !== null
          ? Math.min(100, Math.max(0, Math.round((currentWeek / Math.max(1, currentTerm.teachingWeeks)) * 100)))
          : 0;
        const holidayCount = academicCalendarEvents.filter((e) => e.category === 'national_holiday' || e.category === 'collective_leave').length;
        const examCount = academicCalendarEvents.filter((e) => e.category === 'exam_period').length;
        const otherCount = Math.max(0, academicCalendarEvents.length - holidayCount - examCount);
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {currentTerm && (
              <section className="lg:col-span-5 bento-card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-ink)] truncate">{currentTerm.name}</span>
                  <span className="font-mono text-[11px] font-semibold text-[var(--brand-text)] shrink-0">
                    {currentWeek !== null
                      ? t('calendar.teachingWeek', { week: currentWeek, total: currentTerm.teachingWeeks })
                      : `${currentTerm.startDate} — ${currentTerm.endDate}`}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--brand-action)] transition-all duration-300"
                    style={{ width: `${Math.max(progressPct, currentWeek ? 4 : 0)}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {currentTerm.startDate} — {currentTerm.endDate} · {progressPct}%
                </p>
              </section>
            )}
            <section className={`${currentTerm ? 'lg:col-span-7' : 'lg:col-span-12'} bento-card p-4 space-y-2.5`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t('academicCalendar.tabs.events')}
                </span>
                <span className="font-mono text-[11px] font-semibold text-[var(--text-ink-2)]">
                  {academicCalendarEvents.length}
                </span>
              </div>
              <AdminSegmentedBar
                height={8}
                onSelect={(id) => {
                  if (id === 'holidays') setFilterCategory(filterCategory === 'national_holiday' ? 'all' : 'national_holiday');
                  else if (id === 'exams') setFilterCategory(filterCategory === 'exam_period' ? 'all' : 'exam_period');
                  else setFilterCategory('all');
                }}
                segments={[
                  { id: 'holidays', label: t('academicCalendar.category.national_holiday'), value: holidayCount, color: 'var(--semantic-danger)' },
                  { id: 'exams', label: t('academicCalendar.category.exam_period'), value: examCount, color: 'var(--semantic-warning)' },
                  { id: 'other', label: t('academicCalendar.category.term_marker'), value: otherCount, color: 'var(--semantic-info)' },
                ]}
              />
            </section>
          </div>
        );
      })()}

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] w-fit">
        {(
          [
            { id: 'calendar', label: locale === 'en' ? 'Calendar' : 'Kalender', count: null as number | null },
            { id: 'terms', label: t('academicCalendar.tabs.terms'), count: academicTerms.length },
            { id: 'events', label: t('academicCalendar.tabs.events'), count: academicCalendarEvents.length },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTabChange(item.id)}
              className={`relative px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-2 ${
                active ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              {active && (
                <SlidingTabIndicator
                  layoutId="admin-academic-calendar-tab"
                  className="bg-[var(--brand-tint)] rounded-xl"
                />
              )}
              <span className="relative z-10">{item.label}</span>
              {item.count !== null && (
                <span className="relative z-10 px-1.5 py-0.5 rounded-md text-[10px] font-mono-tabular bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* CALENDAR TAB */}
      {tab === 'calendar' && (
        <section className="space-y-4">
          {/* Filters + Month Toolbar */}
          <div className="bento-card bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleJumpCalendarToday}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                >
                  {t('calendar.today')}
                </button>
                <div className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => handleShiftCalendar(-1)}
                    aria-label={t('calendar.prev')}
                    className="w-8 h-8 inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShiftCalendar(1)}
                    aria-label={t('calendar.next')}
                    className="w-8 h-8 inline-flex items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
                <h2 className="text-sm sm:text-base font-bold text-[var(--text-ink)] ml-1">
                  <CalendarHeadingFlip
                    headingKey={`${calendarSubView}-${calendarAnchorIso.slice(0, 7)}`}
                    direction={calendarNavDir}
                  >
                    {formatMonthYear(calendarAnchorIso, locale)}
                  </CalendarHeadingFlip>
                </h2>
                {activeCalendarTermInfo && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]">
                    <span>{activeCalendarTermInfo.term.name}</span>
                    {activeCalendarTermInfo.week !== null && (
                      <span className="font-mono-tabular">
                        · {t('calendar.teachingWeek', { week: activeCalendarTermInfo.week, total: activeCalendarTermInfo.term.teachingWeeks })}
                      </span>
                    )}
                  </span>
                )}
              </div>

              <div className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                {(['month', 'agenda'] as const).map((modeOpt) => {
                  const active = calendarSubView === modeOpt;
                  return (
                    <button
                      key={modeOpt}
                      type="button"
                      onClick={() => setCalendarSubView(modeOpt)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                      }`}
                    >
                      {modeOpt === 'month' ? t('calendar.view.month') : t('calendar.view.agenda')}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('academicCalendar.events.searchPlaceholder')}
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
                />
              </div>
              <Select
                value={filterTermId}
                onChange={(e) => setFilterTermId(e.target.value)}
                aria-label={t('academicCalendar.event.termScope')}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
              >
                <option value="all">{t('academicCalendar.filters.allTerms')}</option>
                <option value="global">{t('academicCalendar.event.globalScope')}</option>
                {academicTerms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                  </option>
                ))}
              </Select>
              <Select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                aria-label={t('academicCalendar.event.category')}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
              >
                <option value="all">{t('academicCalendar.filters.allCategories')}</option>
                {ACADEMIC_EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t(CATEGORY_LABEL_KEYS[cat])}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Calendar Surface */}
          <div className="bento-card bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
            {calendarSubView === 'month' ? (
              <CalendarMonthView
                anchorIso={calendarAnchorIso}
                periodKey={`admin-m-${calendarAnchorIso.slice(0, 7)}`}
                navDirection={calendarNavDir}
                layoutPrefix="admin-cal-month"
                selectedDateIso={selectedDateIso}
                todayIso={todayIso}
                events={calendarDisplayEvents}
                blockedTitlesByDate={blockedTitlesByDate}
                selectedEventId={null}
                lang={locale}
                emptyDayLabel={t('calendar.emptyDay')}
                allDayLabel={t('calendar.allDay')}
                moreCountLabel={(count) => t('calendar.moreCount', { count })}
                onSelectDate={(iso) => setSelectedDateIso(iso)}
                onSelectEvent={handleSelectCalendarEvent}
                onOpenDayView={(iso) => {
                  setSelectedDateIso(iso);
                  selectedDayPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
                onCreateOnDate={(iso) => openCreateEvent(iso)}
              />
            ) : (
              <div className="min-h-[420px] max-h-[640px] flex flex-col">
                <CalendarAgendaView
                  periodKey={`admin-ag-${calendarAnchorIso}`}
                  navDirection={calendarNavDir}
                  events={calendarDisplayEvents}
                  todayIso={todayIso}
                  selectedEventId={null}
                  lang={locale}
                  allDayLabel={t('calendar.allDay')}
                  emptyLabel={t('calendar.emptyRange')}
                  onSelectEvent={handleSelectCalendarEvent}
                  onTogglePersonalComplete={() => {}}
                />
              </div>
            )}
          </div>

          {/* Selected Day Details Panel (Desktop Month companion) */}
          {calendarSubView === 'month' && (
            <div
              ref={selectedDayPanelRef}
              className="hidden md:block bento-card bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                    {formatFullDateLabel(selectedDateIso, locale)}
                  </h3>
                  <p className="text-xs text-[var(--text-ink-2)] mt-0.5">
                    {selectedDayRawEvents.length}{' '}
                    {locale === 'en' ? 'scheduled academic event(s)' : 'agenda akademik'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openCreateEvent(selectedDateIso)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('academicCalendar.actions.newEvent')}
                </button>
              </div>

              {selectedDayRawEvents.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)] py-2">{t('calendar.emptyDay')}</p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {selectedDayRawEvents.map((ev) => {
                    const scopeTerm = ev.termId ? termsById.get(ev.termId) : null;
                    return (
                      <div
                        key={ev.id}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--text-ink)]">
                              {ev.title}
                            </span>
                            {renderCategoryBadge(ev.category, ev.examKind)}
                            {scopeTerm && (
                              <span className="text-[10.5px] font-medium text-[var(--text-ink-3)]">
                                {scopeTerm.name}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] mt-0.5">
                            {ev.endDate ? `${ev.startDate} — ${ev.endDate}` : ev.startDate}
                            {ev.note ? ` · ${ev.note}` : ''}
                          </p>
                        </div>
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditEvent(ev)}
                            aria-label={t('common.edit')}
                            className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteEventTarget(ev)}
                            aria-label={t('common.delete')}
                            className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TERMS TAB */}
      {tab === 'terms' && (
        <section className="bento-card bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          {academicTerms.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={Calendar}
                title={t('academicCalendar.empty.termsTitle')}
                description={t('academicCalendar.empty.termsDescription')}
                action={{
                  label: t('academicCalendar.actions.newTerm'),
                  onClick: openCreateTerm,
                }}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                    <th className="py-3 px-4">{t('academicCalendar.term.name')}</th>
                    <th className="py-3 px-4">{t('academicCalendar.term.academicYear')}</th>
                    <th className="py-3 px-4">{t('academicCalendar.term.semester')}</th>
                    <th className="py-3 px-4">{t('academicCalendar.term.dateRange')}</th>
                    <th className="py-3 px-4">{t('academicCalendar.term.teachingWeeks')}</th>
                    <th className="py-3 px-4 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
                  {academicTerms.map((term) => (
                    <tr key={term.id} className="hover:bg-[var(--bg-surface-2)]/40 transition-colors">
                      <td className="py-3 px-4 font-semibold text-[var(--text-ink)]">
                        <div className="flex items-center gap-2">
                          <span>{term.name}</span>
                          {term.isCurrent && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              {t('academicCalendar.term.currentBadge')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-[var(--text-ink-2)]">
                        {term.academicYear}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                          {t(SEMESTER_LABEL_KEYS[term.semester])}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-[var(--text-ink-2)]">
                        {term.startDate} — {term.endDate}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-[var(--text-ink-2)]">
                        {t('academicCalendar.term.weeksCount', { count: term.teachingWeeks })}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {!term.isCurrent && (
                            <button
                              type="button"
                              disabled={settingCurrentId === term.id}
                              onClick={() => void handleSetCurrentTerm(term)}
                              title={t('academicCalendar.term.setCurrent')}
                              aria-label={t('academicCalendar.term.setCurrent')}
                              className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)] transition-colors disabled:opacity-50"
                            >
                              <Star className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openCloseTerm(term)}
                            title={t('academicCalendar.term.closeAction')}
                            aria-label={t('academicCalendar.term.closeAction')}
                            className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning-tint)] transition-colors"
                          >
                            <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditTerm(term)}
                            aria-label={t('common.edit')}
                            className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTermTarget(term);
                              setDeleteTermError(null);
                            }}
                            aria-label={t('common.delete')}
                            className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* EVENTS TAB */}
      {tab === 'events' && (
        <section className="space-y-4">
          {/* Filters bar */}
          <div className="bento-card bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('academicCalendar.events.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
              />
            </div>

            <Select
              value={filterTermId}
              onChange={(e) => setFilterTermId(e.target.value)}
              aria-label={t('academicCalendar.event.termScope')}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            >
              <option value="all">{t('academicCalendar.filters.allTerms')}</option>
              <option value="global">{t('academicCalendar.event.globalScope')}</option>
              {academicTerms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
            </Select>

            <Select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              aria-label={t('academicCalendar.event.category')}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            >
              <option value="all">{t('academicCalendar.filters.allCategories')}</option>
              {ACADEMIC_EVENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t(CATEGORY_LABEL_KEYS[cat])}
                </option>
              ))}
            </Select>
          </div>

          <div className="bento-card bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
            {filteredEvents.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={CalendarDays}
                  title={
                    academicCalendarEvents.length === 0
                      ? t('academicCalendar.empty.eventsTitle')
                      : t('academicCalendar.empty.filteredEventsTitle')
                  }
                  description={
                    academicCalendarEvents.length === 0
                      ? t('academicCalendar.empty.eventsDescription')
                      : t('academicCalendar.empty.filteredEventsDescription')
                  }
                  action={
                    academicCalendarEvents.length === 0
                      ? {
                          label: t('academicCalendar.actions.importJson'),
                          onClick: openImportModal,
                        }
                      : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[720px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                      <th className="py-3 px-4">{t('academicCalendar.event.title')}</th>
                      <th className="py-3 px-4">{t('academicCalendar.event.dates')}</th>
                      <th className="py-3 px-4">{t('academicCalendar.event.category')}</th>
                      <th className="py-3 px-4">{t('academicCalendar.event.termScope')}</th>
                      <th className="py-3 px-4">{t('academicCalendar.event.blocksTeaching')}</th>
                      <th className="py-3 px-4 text-right">{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
                    {filteredEvents.map((ev) => {
                      const scopeTerm = ev.termId ? termsById.get(ev.termId) : null;
                      return (
                        <tr key={ev.id} className="hover:bg-[var(--bg-surface-2)]/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[var(--text-ink)]">{ev.title}</div>
                            {(ev.note || ev.sourceLabel || ev.sourceUrl) && (
                              <div className="text-[11px] text-[var(--text-ink-3)] mt-0.5 flex flex-wrap items-center gap-2">
                                {ev.note && <span className="truncate max-w-xs">{ev.note}</span>}
                                {ev.sourceLabel && <span>{ev.sourceLabel}</span>}
                                {isSafeHttpUrl(ev.sourceUrl) && (
                                  <a
                                    href={ev.sourceUrl!}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 text-[var(--brand-text)] hover:underline"
                                  >
                                    {t('academicCalendar.event.sourceLink')}
                                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  </a>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-xs text-[var(--text-ink-2)] whitespace-nowrap">
                            {ev.endDate ? `${ev.startDate} — ${ev.endDate}` : ev.startDate}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {renderCategoryBadge(ev.category, ev.examKind)}
                          </td>
                          <td className="py-3 px-4 text-xs text-[var(--text-ink-2)]">
                            {scopeTerm ? scopeTerm.name : t('academicCalendar.event.globalScope')}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {ev.blocksTeaching ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[var(--semantic-danger)]">
                                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                                {t('academicCalendar.event.blocksYes')}
                              </span>
                            ) : (
                              <span className="text-[var(--text-ink-3)]">
                                {t('academicCalendar.event.blocksNo')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditEvent(ev)}
                                aria-label={t('common.edit')}
                                className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteEventTarget(ev)}
                                aria-label={t('common.delete')}
                                className="p-1.5 rounded-lg text-[var(--text-ink-2)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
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
        </section>
      )}

      {/* CREATE / EDIT TERM MODAL */}
      <AnimatedModal
        open={termModalOpen}
        onBackdropClick={() => !termSaving && setTermModalOpen(false)}
        ariaLabelledBy="term-modal-title"
        panelClassName="bento-card w-full max-w-lg p-5 bg-[var(--bg-surface)]"
      >
        <form onSubmit={handleSaveTerm} className="space-y-4">
          <h2 id="term-modal-title" className="text-base font-bold text-[var(--text-ink)]">
            {termForm.id
              ? t('academicCalendar.modal.editTermTitle')
              : t('academicCalendar.modal.newTermTitle')}
          </h2>

          {termError && (
            <p
              role="alert"
              className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-3 py-2 rounded-xl flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              {termError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.term.name')}
              </label>
              <input
                type="text"
                required
                value={termForm.name}
                onChange={(e) => setTermForm((p) => ({ ...p, name: e.target.value }))}
                placeholder={t('academicCalendar.term.namePlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.term.academicYear')}
              </label>
              <input
                type="text"
                required
                value={termForm.academicYear}
                onChange={(e) => setTermForm((p) => ({ ...p, academicYear: e.target.value }))}
                placeholder="2026/2027"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)]">
                {t('academicCalendar.term.academicYearHint')}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.term.semester')}
              </label>
              <Select
                value={termForm.semester}
                onChange={(e) =>
                  setTermForm((p) => ({ ...p, semester: e.target.value as AcademicSemester }))
                }
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              >
                {ACADEMIC_SEMESTERS.map((sem) => (
                  <option key={sem} value={sem}>
                    {t(SEMESTER_LABEL_KEYS[sem])}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.term.startDate')}
              </label>
              <DateField
                required
                value={termForm.startDate}
                onChange={(e) => setTermForm((p) => ({ ...p, startDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.term.endDate')}
              </label>
              <DateField
                required
                value={termForm.endDate}
                onChange={(e) => setTermForm((p) => ({ ...p, endDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.term.teachingWeeks')}
              </label>
              <input
                type="number"
                min={1}
                max={24}
                required
                value={termForm.teachingWeeks}
                onChange={(e) => setTermForm((p) => ({ ...p, teachingWeeks: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-ink-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={termForm.isCurrent}
                  onChange={(e) => setTermForm((p) => ({ ...p, isCurrent: e.target.checked }))}
                  className="rounded border-[var(--border-subtle)]"
                />
                <span>{t('academicCalendar.term.isCurrentCheckbox')}</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTermModalOpen(false)}
              disabled={termSaving}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={termSaving}
              className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-60"
            >
              {termSaving ? t('common.saving') : t('common.save')}
            </button>
          </div>
        </form>
      </AnimatedModal>

      {/* CLOSE TERM MODAL */}
      <AnimatedModal
        open={Boolean(closeTermTarget)}
        onBackdropClick={() => !closeTermBusy && setCloseTermTarget(null)}
        ariaLabelledBy="close-term-title"
        panelClassName="bento-card w-full max-w-md p-5 bg-[var(--bg-surface)] space-y-4"
      >
        <h2 id="close-term-title" className="text-base font-bold text-[var(--text-ink)]">
          {t('academicCalendar.modal.closeTermTitle')}
        </h2>
        <p className="text-xs text-[var(--text-ink-2)]">
          {t('academicCalendar.modal.closeTermDesc', { name: closeTermTarget?.name ?? '' })}
        </p>
        {closeTermError && (
          <p
            role="alert"
            className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-3 py-2 rounded-xl"
          >
            {closeTermError}
          </p>
        )}
        <div className="space-y-2.5">
          <label className="flex items-start gap-2.5 text-xs text-[var(--text-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={closeSelfEnrollOpt}
              onChange={(e) => setCloseSelfEnrollOpt(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-subtle)]"
            />
            <span>{t('academicCalendar.modal.closeSelfEnroll')}</span>
          </label>
          <label className="flex items-start gap-2.5 text-xs text-[var(--text-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={archiveCoursesOpt}
              onChange={(e) => setArchiveCoursesOpt(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-subtle)]"
            />
            <span>{t('academicCalendar.modal.archiveCourses')}</span>
          </label>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={closeTermBusy}
            onClick={() => setCloseTermTarget(null)}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={closeTermBusy || (!closeSelfEnrollOpt && !archiveCoursesOpt)}
            onClick={() => void handleConfirmCloseTerm()}
            className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
          >
            {closeTermBusy ? t('common.saving') : t('academicCalendar.modal.closeConfirm')}
          </button>
        </div>
      </AnimatedModal>

      {/* DELETE TERM CONFIRM */}
      <AnimatedModal
        open={Boolean(deleteTermTarget)}
        onBackdropClick={() => !deleteTermBusy && setDeleteTermTarget(null)}
        ariaLabelledBy="delete-term-title"
        panelClassName="bento-card w-full max-w-md p-5 bg-[var(--bg-surface)] space-y-4"
      >
        <h2 id="delete-term-title" className="text-base font-bold text-[var(--text-ink)]">
          {t('academicCalendar.modal.deleteTermTitle')}
        </h2>
        <p className="text-xs text-[var(--text-ink-2)]">
          {t('academicCalendar.modal.deleteTermBody', { name: deleteTermTarget?.name ?? '' })}
        </p>
        {deleteTermError && (
          <p
            role="alert"
            className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-3 py-2 rounded-xl"
          >
            {deleteTermError}
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setDeleteTermTarget(null)}
            disabled={deleteTermBusy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={handleConfirmDeleteTerm}
            disabled={deleteTermBusy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--semantic-danger)] text-white disabled:opacity-60"
          >
            {t('common.delete')}
          </button>
        </div>
      </AnimatedModal>

      {/* CREATE / EDIT EVENT MODAL */}
      <AnimatedModal
        open={eventModalOpen}
        onBackdropClick={() => !eventSaving && setEventModalOpen(false)}
        ariaLabelledBy="event-modal-title"
        panelClassName="bento-card w-full max-w-lg p-5 bg-[var(--bg-surface)] max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSaveEvent} className="space-y-4">
          <h2 id="event-modal-title" className="text-base font-bold text-[var(--text-ink)]">
            {eventForm.id
              ? t('academicCalendar.modal.editEventTitle')
              : t('academicCalendar.modal.newEventTitle')}
          </h2>

          {eventError && (
            <p
              role="alert"
              className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-3 py-2 rounded-xl flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              {eventError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.title')}
              </label>
              <input
                type="text"
                required
                value={eventForm.title}
                onChange={(e) => setEventForm((p) => ({ ...p, title: e.target.value }))}
                placeholder={t('academicCalendar.event.titlePlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.category')}
              </label>
              <Select
                value={eventForm.category}
                onChange={(e) => {
                  const nextCat = e.target.value as AcademicCalendarEventCategory;
                  setEventForm((p) => ({
                    ...p,
                    category: nextCat,
                    examKind: nextCat === 'exam_period' ? p.examKind : '',
                    blocksTeaching: defaultBlocksTeachingForCategory(nextCat),
                  }));
                }}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              >
                {ACADEMIC_EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t(CATEGORY_LABEL_KEYS[cat])}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.termScope')}
              </label>
              <Select
                value={eventForm.termId}
                onChange={(e) => setEventForm((p) => ({ ...p, termId: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              >
                <option value="">{t('academicCalendar.event.globalScope')}</option>
                {academicTerms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                  </option>
                ))}
              </Select>
            </div>

            {eventForm.category === 'exam_period' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('academicCalendar.event.examKind')}
                </label>
                <Select
                  value={eventForm.examKind}
                  onChange={(e) =>
                    setEventForm((p) => ({
                      ...p,
                      examKind: e.target.value as AcademicExamKind | '',
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
                >
                  <option value="">{t('academicCalendar.event.examKindNone')}</option>
                  {ACADEMIC_EXAM_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind.toUpperCase()}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.startDate')}
              </label>
              <DateField
                required
                value={eventForm.startDate}
                onChange={(e) => setEventForm((p) => ({ ...p, startDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.endDateOptional')}
              </label>
              <DateField
                value={eventForm.endDate}
                onChange={(e) => setEventForm((p) => ({ ...p, endDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={eventForm.blocksTeaching}
                  onChange={(e) =>
                    setEventForm((p) => ({ ...p, blocksTeaching: e.target.checked }))
                  }
                  className="rounded border-[var(--border-strong)]"
                />
                {t('academicCalendar.event.blocksTeachingHint')}
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.sourceLabel')}
              </label>
              <input
                type="text"
                value={eventForm.sourceLabel}
                onChange={(e) => setEventForm((p) => ({ ...p, sourceLabel: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.sourceUrl')}
              </label>
              <input
                type="url"
                value={eventForm.sourceUrl}
                onChange={(e) => setEventForm((p) => ({ ...p, sourceUrl: e.target.value }))}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('academicCalendar.event.note')}
              </label>
              <textarea
                rows={2}
                value={eventForm.note}
                onChange={(e) => setEventForm((p) => ({ ...p, note: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEventModalOpen(false)}
              disabled={eventSaving}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={eventSaving}
              className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-60"
            >
              {eventSaving ? t('common.saving') : t('common.save')}
            </button>
          </div>
        </form>
      </AnimatedModal>

      {/* DELETE EVENT CONFIRM */}
      <AnimatedModal
        open={Boolean(deleteEventTarget)}
        onBackdropClick={() => !deleteEventBusy && setDeleteEventTarget(null)}
        ariaLabelledBy="delete-event-title"
        panelClassName="bento-card w-full max-w-md p-5 bg-[var(--bg-surface)] space-y-4"
      >
        <h2 id="delete-event-title" className="text-base font-bold text-[var(--text-ink)]">
          {t('academicCalendar.modal.deleteEventTitle')}
        </h2>
        <p className="text-xs text-[var(--text-ink-2)]">
          {t('academicCalendar.modal.deleteEventBody', { title: deleteEventTarget?.title ?? '' })}
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setDeleteEventTarget(null)}
            disabled={deleteEventBusy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={handleConfirmDeleteEvent}
            disabled={deleteEventBusy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--semantic-danger)] text-white disabled:opacity-60"
          >
            {t('common.delete')}
          </button>
        </div>
      </AnimatedModal>

      {/* JSON IMPORT MODAL WITH DRY-RUN PREVIEW */}
      <AnimatedModal
        open={importModalOpen}
        onBackdropClick={() => !importBusy && setImportModalOpen(false)}
        ariaLabelledBy="import-calendar-title"
        panelClassName="bento-card w-full max-w-2xl p-5 bg-[var(--bg-surface)] max-h-[90vh] overflow-y-auto space-y-4"
      >
        <div>
          <h2 id="import-calendar-title" className="text-base font-bold text-[var(--text-ink)]">
            {t('academicCalendar.import.title')}
          </h2>
          <p className="text-xs text-[var(--text-ink-2)] mt-1">
            {t('academicCalendar.import.description')}
          </p>
        </div>

        {importError && (
          <p
            role="alert"
            className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-3 py-2 rounded-xl flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {importError}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
              {t('academicCalendar.import.termPickerLabel')}
            </label>
            <Select
              value={importTermId}
              onChange={(e) => {
                setImportTermId(e.target.value);
                setImportPreview(null);
              }}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            >
              <option value="">{t('academicCalendar.event.globalScope')}</option>
              {academicTerms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
            </Select>
            <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
              {t('academicCalendar.import.termPickerHint')}
            </p>
          </div>

          <div className="flex flex-col justify-start">
            <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
              {t('academicCalendar.import.uploadLabel')} (JSON / PDF)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.pdf,application/json,application/pdf,image/png,image/jpeg,image/webp"
              onChange={handleImportFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={importExtracting || importBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)] hover:border-[var(--brand-action)] disabled:opacity-60 transition-colors"
            >
              {importExtracting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {importExtracting
                ? 'Detecting semesters & dates from PDF…'
                : `${t('academicCalendar.import.chooseFile')} (JSON / PDF)`}
            </button>
            <p className="text-[11px] text-[var(--text-ink-3)] mt-1 inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
              <span>PDFs &amp; images are auto-parsed with AI into editable JSON + preview.</span>
            </p>
          </div>
        </div>

        {importWarnings.length > 0 && (
          <div className="rounded-xl border border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)] px-3 py-2 space-y-1">
            <p className="text-[11px] font-semibold text-[var(--semantic-warning)]">
              Notes from PDF extraction:
            </p>
            <ul className="list-disc list-inside text-[11px] text-[var(--text-ink-2)] space-y-0.5">
              {importWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
            {t('academicCalendar.import.pasteLabel')}
          </label>
          <textarea
            rows={5}
            value={importRawText}
            disabled={importExtracting}
            onChange={(e) => {
              setImportRawText(e.target.value);
              setImportPreview(null);
            }}
            placeholder='{"terms": [...], "events": [{"title": "Tahun Baru", "start": "2027-01-01", "category": "national"}]}'
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-mono text-[var(--text-ink)] disabled:opacity-60"
          />
        </div>

        {importPreview && (
          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
            {importPreview.termRows && importPreview.termRows.length > 0 && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-ink-2)]">
                  <span>{t('academicCalendar.tabs.terms')}</span>
                  <span className="font-mono-tabular text-[var(--text-ink-3)]">
                    +{importPreview.termSummary?.willCreate ?? 0} ·{' '}
                    {importPreview.termSummary?.willMatchExisting ?? 0} existing
                  </span>
                </div>
                <div className="space-y-1">
                  {importPreview.termRows.map((tr) => (
                    <div
                      key={tr.index}
                      className="flex items-center justify-between gap-2 text-xs bg-[var(--bg-surface)] rounded-lg px-2.5 py-1.5 border border-[var(--border-subtle)]"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[var(--text-ink)]">{tr.name}</span>
                        <span className="ml-2 font-mono-tabular text-[11px] text-[var(--text-ink-3)]">
                          {tr.startDate} — {tr.endDate}
                        </span>
                        {tr.reason && tr.status === 'invalid' && (
                          <div className="text-[10px] text-[var(--semantic-danger)]">{tr.reason}</div>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold">
                        {tr.status === 'create' && (
                          <span className="text-[var(--semantic-success)]">
                            {t('academicCalendar.import.rowCreate')}
                          </span>
                        )}
                        {tr.status === 'match_existing' && (
                          <span className="text-[var(--text-ink-3)]">Matched</span>
                        )}
                        {tr.status === 'invalid' && (
                          <span className="text-[var(--semantic-danger)]">
                            {t('academicCalendar.import.rowInvalid')}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-[var(--semantic-success-tint)]">
                <div className="text-base font-bold font-mono-tabular text-[var(--semantic-success)]">
                  {importPreview.summary.willCreate}
                </div>
                <div className="text-[11px] text-[var(--text-ink-2)]">
                  {t('academicCalendar.import.summaryCreate')}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface-2)]">
                <div className="text-base font-bold font-mono-tabular text-[var(--text-ink)]">
                  {importPreview.summary.willSkipDuplicates}
                </div>
                <div className="text-[11px] text-[var(--text-ink-2)]">
                  {t('academicCalendar.import.summaryDuplicate')}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface-2)]">
                <div className="text-base font-bold font-mono-tabular text-[var(--text-ink)]">
                  {importPreview.summary.willSkipCategories}
                </div>
                <div className="text-[11px] text-[var(--text-ink-2)]">
                  {t('academicCalendar.import.summarySkippedCategory')}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--semantic-danger-tint)]">
                <div className="text-base font-bold font-mono-tabular text-[var(--semantic-danger)]">
                  {importPreview.summary.invalid}
                </div>
                <div className="text-[11px] text-[var(--text-ink-2)]">
                  {t('academicCalendar.import.summaryInvalid')}
                </div>
              </div>
            </div>

            {importPreview.rows.length > 0 && (
              <div className="max-h-52 overflow-y-auto border border-[var(--border-subtle)] rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[var(--bg-surface-2)] text-[10px] uppercase tracking-wider text-[var(--text-ink-3)]">
                    <tr>
                      <th className="py-2 px-3">{t('academicCalendar.event.title')}</th>
                      <th className="py-2 px-3">{t('academicCalendar.event.dates')}</th>
                      <th className="py-2 px-3">{t('academicCalendar.import.statusColumn')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {importPreview.rows.map((row) => (
                      <tr key={row.index}>
                        <td className="py-2 px-3 font-medium text-[var(--text-ink)]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{row.title}</span>
                            {row.termLabel && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                                {row.termLabel}
                              </span>
                            )}
                          </div>
                          {row.reason && (
                            <div className="text-[10px] text-[var(--text-ink-3)]">{row.reason}</div>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono-tabular text-[var(--text-ink-2)] whitespace-nowrap">
                          {row.endDate ? `${row.startDate} — ${row.endDate}` : row.startDate}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {row.status === 'create' && (
                            <span className="inline-flex items-center gap-1 text-[var(--semantic-success)] font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              {t('academicCalendar.import.rowCreate')}
                            </span>
                          )}
                          {row.status === 'skip_duplicate' && (
                            <span className="text-[var(--text-ink-3)]">
                              {t('academicCalendar.import.rowDuplicate')}
                            </span>
                          )}
                          {row.status === 'skip_category' && (
                            <span className="text-[var(--text-ink-3)]">
                              {t('academicCalendar.import.rowSkipped')}
                            </span>
                          )}
                          {row.status === 'invalid' && (
                            <span className="text-[var(--semantic-danger)] font-semibold">
                              {t('academicCalendar.import.rowInvalid')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setImportModalOpen(false)}
            disabled={importBusy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={() => handleRunImport(true)}
            disabled={importBusy || !importRawText.trim()}
            className="px-4 py-2 rounded-xl text-xs font-semibold border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
          >
            {t('academicCalendar.import.previewButton')}
          </button>
          <button
            type="button"
            onClick={() => handleRunImport(false)}
            disabled={
              importBusy ||
              !importPreview ||
              (importPreview.summary.willCreate === 0 &&
                (importPreview.termSummary?.willCreate ?? 0) === 0)
            }
            className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
          >
            {t('academicCalendar.import.applyButton', {
              count: importPreview?.summary.willCreate ?? 0,
            })}
          </button>
        </div>
      </AnimatedModal>
    </div>
  );
};
