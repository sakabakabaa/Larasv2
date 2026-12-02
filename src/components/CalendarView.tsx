import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Plus,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { useI18n } from '../i18n';
import { CalendarPageSkeleton } from './states';
import { api } from '../data/api';
import {
  addDaysIso,
  addMonthsIso,
  buildCalendarEvents,
  type CalendarDisplayEvent,
  type CalendarEventKind,
  getMonthGridIso,
  getWeekDatesIso,
  isValidIsoDate,
  parseIsoDate,
} from '../shared/calendarLayout';
import {
  filterEventsForTerm,
  findActiveTermForDate,
  getTeachingWeekForDate,
} from '../shared/academicSchedule';
import {
  type CalendarNavDirection,
  type CalendarViewMode,
  computeCalendarNavDirection,
  getCalendarPeriodKey,
} from '../shared/calendarMotionHelpers';
import {
  CALENDAR_CHECK_SPRING,
  CalendarHeadingFlip,
  CalendarViewStage,
} from './motion';
import {
  PanelToggle,
  SegmentedControl,
  ToolbarPrimaryButton,
  ToolbarSearchInput,
  ToolbarSecondaryButton,
  ToolbarTitle,
  useWorkspacePanelState,
  WorkspacePanel,
  WorkspaceShell,
  WorkspaceToolbar,
  WS_CONTROL_H,
  WS_CONTROL_RADIUS,
} from './workspace';
import {
  ALL_EVENT_KINDS,
  EVENT_KIND_META,
  formatFullDateLabel,
  formatMonthYear,
  formatWeekRangeTitle,
} from './calendar/calendarFormatting';
import { CalendarMiniMonth } from './calendar/CalendarMiniMonth';
import { CalendarTimeGrid } from './calendar/CalendarTimeGrid';
import { CalendarMonthView } from './calendar/CalendarMonthView';
import { CalendarAgendaView } from './calendar/CalendarAgendaView';
import { CalendarInspector } from './calendar/CalendarInspector';
import { CalendarEventModal } from './calendar/CalendarEventModal';

interface CalendarViewProps {
  embedded?: boolean;
  filterCourseId?: string;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  embedded = false,
  filterCourseId,
}) => {
  const {
    role,
    courses,
    liveSessions,
    assignments,
    exams,
    personalEvents,
    academicTerms,
    academicCalendarEvents,
    currentStudent,
    courseSectionsByCourse,
    studentSectionsByCourse,
    navigate,
    updatePersonalEvent,
    deletePersonalEvent,
    deleteCourseExam,
    deleteLiveSession,
    workspaceLoading,
  } = useLMS();
  const { reducedMotion } = useMotionPreference();
  const { t, locale: lang } = useI18n();

  const todayIso = useMemo(() => api.schedule.getTodayIso(), []);
  const layoutScope = embedded
    ? `cal-emb-${filterCourseId || 'all'}`
    : 'cal-full';

  // Responsive initial view: iOS split Month on narrow mobile, Week on desktop
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return 'month';
    }
    return 'week';
  });
  const [prevViewMode, setPrevViewMode] = useState<CalendarViewMode>(viewMode);
  const [navDirection, setNavDirection] = useState<CalendarNavDirection>(0);

  const [anchorIso, setAnchorIso] = useState<string>(todayIso);
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [miniMonthAnchorIso, setMiniMonthAnchorIso] = useState<string>(todayIso);
  const anchorRef = useRef<string>(todayIso);
  useEffect(() => {
    anchorRef.current = anchorIso;
  }, [anchorIso]);

  // Unified collapsible panels (desktop inline persisted + mobile drawer/sheet)
  const leftPanel = useWorkspacePanelState({
    storageKey: embedded ? undefined : 'larasv2:ws:calendar:left',
    defaultOpen: !embedded,
  });
  const rightPanel = useWorkspacePanelState({
    storageKey: embedded ? undefined : 'larasv2:ws:calendar:right',
    defaultOpen: false,
  });

  // Selection & Filters
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [enabledKinds, setEnabledKinds] = useState<Set<CalendarEventKind>>(
    () => new Set(ALL_EVENT_KINDS)
  );
  // Empty set = all courses enabled; non-empty set = explicit subset
  const [selectedCourseIds, setSelectedCourseIds] = useState<Set<string>>(() =>
    filterCourseId ? new Set([filterCourseId]) : new Set()
  );

  // Sync locked course filter when embedded prop changes
  useEffect(() => {
    if (filterCourseId) {
      setSelectedCourseIds(new Set([filterCourseId]));
    }
  }, [filterCourseId]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDateIso, setModalDateIso] = useState(todayIso);
  const [modalStartTime, setModalStartTime] = useState<string | undefined>(undefined);
  const [editingEvent, setEditingEvent] = useState<CalendarDisplayEvent | null>(null);

  const visibleWeekDates = useMemo(() => getWeekDatesIso(anchorIso), [anchorIso]);
  const visibleMonthGrid = useMemo(() => getMonthGridIso(anchorIso), [anchorIso]);

  const activePeriodKey = useMemo(
    () => getCalendarPeriodKey(viewMode, anchorIso, visibleWeekDates[0]),
    [viewMode, anchorIso, visibleWeekDates]
  );

  // Compute wide data window covering active view + mini-month so dots stay accurate
  const { rangeStartIso, rangeEndIso } = useMemo(() => {
    const miniGrid = getMonthGridIso(miniMonthAnchorIso);
    const candidatesStart = [miniGrid[0]];
    const candidatesEnd = [miniGrid[miniGrid.length - 1]];

    if (viewMode === 'day') {
      candidatesStart.push(anchorIso);
      candidatesEnd.push(anchorIso);
    } else if (viewMode === 'week') {
      candidatesStart.push(visibleWeekDates[0]);
      candidatesEnd.push(visibleWeekDates[6]);
    } else if (viewMode === 'month') {
      candidatesStart.push(visibleMonthGrid[0]);
      candidatesEnd.push(visibleMonthGrid[visibleMonthGrid.length - 1]);
    } else {
      // Agenda spans 45 days from anchor
      candidatesStart.push(anchorIso);
      candidatesEnd.push(addDaysIso(anchorIso, 45));
    }

    candidatesStart.sort();
    candidatesEnd.sort();
    return {
      rangeStartIso: candidatesStart[0],
      rangeEndIso: candidatesEnd[candidatesEnd.length - 1],
    };
  }, [anchorIso, miniMonthAnchorIso, viewMode, visibleMonthGrid, visibleWeekDates]);

  const scopedAcademicEvents = useMemo(() => {
    if (filterCourseId) {
      const course = courses.find((c) => c.id === filterCourseId);
      if (course?.termId) {
        return filterEventsForTerm(academicCalendarEvents, course.termId);
      }
    }
    return academicCalendarEvents;
  }, [academicCalendarEvents, courses, filterCourseId]);

  const ownSectionByCourse = useMemo(() => {
    if (role !== 'mahasiswa') return undefined;
    const out: Record<string, (typeof studentSectionsByCourse)[string][string]> = {};
    for (const [cid, byStudent] of Object.entries(studentSectionsByCourse)) {
      const own = byStudent?.[currentStudent.id];
      if (own) out[cid] = own;
    }
    return out;
  }, [role, studentSectionsByCourse, currentStudent.id]);

  const rawEvents = useMemo(
    () =>
      buildCalendarEvents({
        courses,
        liveSessions,
        assignments,
        exams,
        personalEvents,
        academicEvents: scopedAcademicEvents,
        rangeStartIso,
        rangeEndIso,
        filterCourseId: embedded ? filterCourseId : undefined,
        courseSectionsByCourse: role === 'dosen' ? courseSectionsByCourse : undefined,
        studentSectionByCourse: role === 'mahasiswa' ? ownSectionByCourse : undefined,
      }),
    [
      courses,
      liveSessions,
      assignments,
      exams,
      personalEvents,
      scopedAcademicEvents,
      rangeStartIso,
      rangeEndIso,
      embedded,
      filterCourseId,
      role,
      courseSectionsByCourse,
      ownSectionByCourse,
    ]
  );

  // Filtered events by kind, course checklist, and live search
  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawEvents.filter((ev) => {
      if (!enabledKinds.has(ev.kind)) return false;
      const isInstitutional = ev.kind === 'holiday' || ev.kind === 'academic';
      if (selectedCourseIds.size > 0 && !isInstitutional) {
        if (!ev.courseId || !selectedCourseIds.has(ev.courseId)) {
          if (!(ev.kind === 'personal' && !ev.courseId && !filterCourseId)) {
            return false;
          }
        }
      }
      if (q) {
        const haystack = [
          ev.title,
          ev.courseCode,
          ev.courseTitle,
          ev.location,
          ev.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [rawEvents, enabledKinds, selectedCourseIds, searchQuery, filterCourseId]);

  // Map of YYYY-MM-DD -> blocking holiday/event titles for shading & tooltips
  const blockedTitlesByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ev of scopedAcademicEvents) {
      if (!ev.blocksTeaching || ev.category === 'exam_period') continue;
      if (!isValidIsoDate(ev.startDate)) continue;
      const isHoliday =
        ev.category === 'national_holiday' || ev.category === 'collective_leave';
      const kind: CalendarEventKind = isHoliday ? 'holiday' : 'academic';
      if (!enabledKinds.has(kind)) continue;
      const effectiveEnd =
        ev.endDate && isValidIsoDate(ev.endDate) && ev.endDate >= ev.startDate
          ? ev.endDate
          : ev.startDate;
      if (effectiveEnd < rangeStartIso || ev.startDate > rangeEndIso) continue;
      const spanStart = ev.startDate < rangeStartIso ? rangeStartIso : ev.startDate;
      const spanEnd = effectiveEnd > rangeEndIso ? rangeEndIso : effectiveEnd;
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
  }, [scopedAcademicEvents, enabledKinds, rangeStartIso, rangeEndIso]);

  // Active academic term & teaching week for the currently viewed anchor date
  const activeTermInfo = useMemo(() => {
    if (academicTerms.length === 0) return null;
    let term = null;
    if (filterCourseId) {
      const course = courses.find((c) => c.id === filterCourseId);
      if (course?.termId) {
        const courseTerm = academicTerms.find((item) => item.id === course.termId) ?? null;
        if (
          courseTerm &&
          anchorIso >= courseTerm.startDate &&
          anchorIso <= courseTerm.endDate
        ) {
          term = courseTerm;
        }
      }
    }
    if (!term) {
      term = findActiveTermForDate(anchorIso, academicTerms);
    }
    if (!term) return null;
    const week = getTeachingWeekForDate(anchorIso, term);
    return { term, week };
  }, [academicTerms, courses, filterCourseId, anchorIso]);

  // Agenda view events scoped to [anchorIso, anchorIso + 45d]
  const agendaEvents = useMemo(() => {
    const end = addDaysIso(anchorIso, 45);
    return filteredEvents.filter((ev) => ev.date >= anchorIso && ev.date <= end);
  }, [filteredEvents, anchorIso]);

  // Dots for mini-month
  const eventDotsByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ev of filteredEvents) {
      const existing = map.get(ev.date);
      if (!existing) {
        map.set(ev.date, [ev.accentColor]);
      } else if (existing.length < 3 && !existing.includes(ev.accentColor)) {
        existing.push(ev.accentColor);
      }
    }
    return map;
  }, [filteredEvents]);

  // Currently selected event (auto-clears if deleted or filtered out)
  const selectedEvent = useMemo(
    () => filteredEvents.find((e) => e.id === selectedEventId) ?? null,
    [filteredEvents, selectedEventId]
  );

  const selectedDayEvents = useMemo(
    () => filteredEvents.filter((ev) => ev.date === selectedDateIso),
    [filteredEvents, selectedDateIso]
  );

  // View mode transition handler (preserves previous mode for hierarchical zoom)
  const handleChangeViewMode = useCallback((nextMode: CalendarViewMode) => {
    setViewMode((current) => {
      if (current === nextMode) return current;
      setPrevViewMode(current);
      setNavDirection(0);
      return nextMode;
    });
  }, []);

  // Navigation handlers with directional continuity
  const handleJumpToday = useCallback(() => {
    setNavDirection(computeCalendarNavDirection(anchorRef.current, todayIso));
    setAnchorIso(todayIso);
    setSelectedDateIso(todayIso);
    setMiniMonthAnchorIso(todayIso);
  }, [todayIso]);

  const handleShiftRange = useCallback(
    (direction: -1 | 1) => {
      setNavDirection(direction);
      setAnchorIso((prev) => {
        const next =
          viewMode === 'day'
            ? addDaysIso(prev, direction)
            : viewMode === 'week'
            ? addDaysIso(prev, direction * 7)
            : viewMode === 'month'
            ? addMonthsIso(prev, direction)
            : addDaysIso(prev, direction * 14);
        setSelectedDateIso(next);
        setMiniMonthAnchorIso(next);
        return next;
      });
    },
    [viewMode]
  );

  const handleSelectDate = useCallback((iso: string) => {
    setNavDirection(computeCalendarNavDirection(anchorRef.current, iso));
    setSelectedDateIso(iso);
    setAnchorIso(iso);
    setMiniMonthAnchorIso(iso);
    setSelectedEventId(null);
  }, []);

  const handleSelectEvent = useCallback(
    (ev: CalendarDisplayEvent) => {
      setSelectedEventId(ev.id);
      setSelectedDateIso(ev.date);
      rightPanel.open();
    },
    [rightPanel]
  );

  const handleOpenCreateModal = useCallback(
    (dateIso?: string, startTimeHHMM?: string) => {
      setEditingEvent(null);
      setModalDateIso(dateIso || selectedDateIso);
      setModalStartTime(startTimeHHMM);
      setModalOpen(true);
    },
    [selectedDateIso]
  );

  const handleEditEvent = useCallback(
    (ev: CalendarDisplayEvent) => {
      setEditingEvent(ev);
      setModalDateIso(ev.date);
      setModalStartTime(ev.startTimeLabel);
      if (!rightPanel.isDesktop) rightPanel.close();
      setModalOpen(true);
    },
    [rightPanel]
  );

  const handleTogglePersonalComplete = useCallback(
    async (ev: CalendarDisplayEvent) => {
      if (ev.kind !== 'personal') return;
      await updatePersonalEvent(ev.sourceId, { completed: !ev.completed });
    },
    [updatePersonalEvent]
  );

  const handleDeleteEvent = useCallback(
    async (ev: CalendarDisplayEvent) => {
      let ok = false;
      if (ev.kind === 'personal') {
        ok = await deletePersonalEvent(ev.sourceId);
      } else if (ev.kind === 'exam') {
        ok = await deleteCourseExam(ev.sourceId);
      } else if (ev.kind === 'live_class') {
        ok = await deleteLiveSession(ev.sourceId);
      }
      if (ok) {
        setSelectedEventId(null);
        if (!rightPanel.isDesktop) rightPanel.close();
      }
    },
    [deletePersonalEvent, deleteCourseExam, deleteLiveSession, rightPanel]
  );

  const toggleKind = (kind: CalendarEventKind) => {
    setEnabledKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        if (next.size > 1) next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
  };

  const toggleCourse = (id: string) => {
    setSelectedCourseIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Keyboard shortcuts (T, ArrowLeft, ArrowRight, N, Escape)
  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (modalOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        handleJumpToday();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleShiftRange(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleShiftRange(1);
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        handleOpenCreateModal(selectedDateIso);
      } else if (e.key === 'Escape') {
        setSelectedEventId(null);
        if (!rightPanel.isDesktop) rightPanel.close();
        if (!leftPanel.isDesktop) leftPanel.close();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    embedded,
    modalOpen,
    handleJumpToday,
    handleShiftRange,
    handleOpenCreateModal,
    selectedDateIso,
    leftPanel,
    rightPanel,
  ]);

  const rangeHeading = useMemo(() => {
    if (viewMode === 'day') return formatFullDateLabel(anchorIso, lang);
    if (viewMode === 'week') return formatWeekRangeTitle(visibleWeekDates, lang);
    return formatMonthYear(anchorIso, lang);
  }, [viewMode, anchorIso, visibleWeekDates, lang]);

  // Reusable sidebar filter content (shared by desktop CollapsiblePane & mobile AnimatedDrawer)
  const renderSidebarContent = (surfaceTag: 'desktop' | 'mobile', onPickedDate?: () => void) => (
    <WorkspacePanel>
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
      <CalendarMiniMonth
        monthAnchorIso={miniMonthAnchorIso}
        selectedDateIso={selectedDateIso}
        todayIso={todayIso}
        eventDotsByDate={eventDotsByDate}
        lang={lang}
        layoutPrefix={`${layoutScope}-${surfaceTag}-mini`}
        onSelectDate={(iso) => {
          handleSelectDate(iso);
          onPickedDate?.();
        }}
        onChangeMonth={setMiniMonthAnchorIso}
        prevLabel={t('calendar.prev')}
        nextLabel={t('calendar.next')}
      />

      {/* Event Types Checklist */}
      <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] px-1">
          {t('calendar.eventTypes')}
        </h3>
        <div className="space-y-0.5">
          {ALL_EVENT_KINDS.map((kind) => {
            const meta = EVENT_KIND_META[kind];
            const active = enabledKinds.has(kind);
            return (
              <motion.button
                key={kind}
                type="button"
                whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                onClick={() => toggleKind(kind)}
                aria-pressed={active}
                className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 text-left hover:bg-[var(--bg-surface-2)] transition-colors"
              >
                <span
                  className="w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors"
                  style={{
                    backgroundColor: active ? meta.color : 'transparent',
                    borderColor: active ? meta.color : 'var(--border-strong)',
                  }}
                >
                  <motion.span
                    initial={false}
                    animate={{ scale: active ? 1 : 0, opacity: active ? 1 : 0 }}
                    transition={reducedMotion ? { duration: 0.06 } : CALENDAR_CHECK_SPRING}
                    className="w-1.5 h-1.5 rounded-full bg-[var(--on-brand)]"
                  />
                </span>
                <span
                  className={`text-[12.5px] font-medium truncate transition-colors ${
                    active ? 'text-[var(--text-ink)]' : 'text-[var(--text-ink-3)]'
                  }`}
                >
                  {t(meta.labelKey)}
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Course Calendars Checklist */}
      {!filterCourseId && courses.length > 0 && (
        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('calendar.myCourses')}
            </h3>
            <AnimatePresence>
              {selectedCourseIds.size > 0 && (
                <motion.button
                  type="button"
                  initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  transition={{ duration: reducedMotion ? 0.08 : 0.14 }}
                  onClick={() => setSelectedCourseIds(new Set())}
                  className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                >
                  {t('calendar.showAll')}
                </motion.button>
              )}
            </AnimatePresence>
          </div>
          <div className="space-y-0.5">
            {courses.map((course) => {
              const active =
                selectedCourseIds.size === 0 || selectedCourseIds.has(course.id);
              const color = course.accentColor || '#3730A3';
              return (
                <motion.button
                  key={course.id}
                  type="button"
                  whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                  onClick={() => toggleCourse(course.id)}
                  aria-pressed={active}
                  className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 text-left hover:bg-[var(--bg-surface-2)] transition-colors"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors"
                    style={{
                      backgroundColor: active ? color : 'transparent',
                      borderColor: active ? color : 'var(--border-strong)',
                    }}
                  >
                    <motion.span
                      initial={false}
                      animate={{ scale: active ? 1 : 0, opacity: active ? 1 : 0 }}
                      transition={reducedMotion ? { duration: 0.06 } : CALENDAR_CHECK_SPRING}
                      className="w-1.5 h-1.5 rounded-full bg-[var(--on-brand)]"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[12.5px] font-medium truncate leading-tight transition-colors ${
                        active ? 'text-[var(--text-ink)]' : 'text-[var(--text-ink-3)]'
                      }`}
                    >
                      {course.code}
                    </p>
                    <p className="text-[11px] text-[var(--text-ink-3)] truncate leading-tight">
                      {course.title}
                    </p>
                  </div>
                </motion.button>
              );
            })}
          </div>
        </div>
      )}
      </div>
    </WorkspacePanel>
  );

  const shellHeightClass = embedded
    ? 'min-h-[580px] lg:h-[680px]'
    : 'min-h-[calc(100vh-4rem-var(--impersonation-bar-h))] lg:h-[calc(100vh-4rem-var(--impersonation-bar-h))]';

  if (workspaceLoading && courses.length === 0) {
    return <CalendarPageSkeleton label={t('states.loading.calendar')} />;
  }

  return (
    <>
      <WorkspaceShell
        workspaceId={embedded ? 'calendar-embedded' : 'calendar'}
        variant={embedded ? 'framed' : 'flush'}
        className={shellHeightClass}
        closePanelLabel={t('workspace.closePanel')}
        toolbar={
          <WorkspaceToolbar
            leading={
              <>
                <PanelToggle
                  side="left"
                  open={leftPanel.isOpen}
                  onToggle={leftPanel.toggle}
                  label={t('calendar.toggleSidebar')}
                />

                <ToolbarSecondaryButton onClick={handleJumpToday}>
                  {t('calendar.today')}
                </ToolbarSecondaryButton>

                <div
                  className={`inline-flex items-center ${WS_CONTROL_H} ${WS_CONTROL_RADIUS} border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shrink-0`}
                >
                  <button
                    type="button"
                    onClick={() => handleShiftRange(-1)}
                    aria-label={t('calendar.prev')}
                    title={t('calendar.prev')}
                    className="w-7 h-full inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShiftRange(1)}
                    aria-label={t('calendar.next')}
                    title={t('calendar.next')}
                    className="w-7 h-full inline-flex items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <ToolbarTitle as="h1" className="ml-0.5 max-w-[160px] sm:max-w-[240px] lg:max-w-[280px]">
                  <CalendarHeadingFlip
                    headingKey={`${activePeriodKey}-${rangeHeading}`}
                    direction={navDirection}
                    className="block max-w-full truncate"
                  >
                    {rangeHeading}
                  </CalendarHeadingFlip>
                </ToolbarTitle>

                {activeTermInfo && (
                  <span
                    className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border border-[var(--semantic-info)]/20 shrink-0 max-w-[260px] truncate"
                    title={
                      activeTermInfo.week !== null
                        ? `${activeTermInfo.term.name} · ${t('calendar.teachingWeek', {
                            week: activeTermInfo.week,
                            total: activeTermInfo.term.teachingWeeks,
                          })}`
                        : activeTermInfo.term.name
                    }
                  >
                    <span className="truncate">{activeTermInfo.term.name}</span>
                    {activeTermInfo.week !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular shrink-0">
                          {t('calendar.teachingWeek', {
                            week: activeTermInfo.week,
                            total: activeTermInfo.term.teachingWeeks,
                          })}
                        </span>
                      </>
                    )}
                  </span>
                )}
              </>
            }
            center={
              <SegmentedControl
                ariaLabel={t('calendar.eyebrow')}
                layoutId={`${layoutScope}-view-tab`}
                value={viewMode}
                onChange={handleChangeViewMode}
                options={[
                  { id: 'day', label: t('calendar.view.day') },
                  { id: 'week', label: t('calendar.view.week') },
                  { id: 'month', label: t('calendar.view.month') },
                  { id: 'agenda', label: t('calendar.view.agenda') },
                ]}
              />
            }
            trailing={
              <>
                {!embedded && (
                  <ToolbarSearchInput
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder={t('calendar.searchPlaceholder')}
                    clearLabel={t('calendar.clearSearch')}
                    className="hidden md:block w-[144px] xl:w-[196px]"
                  />
                )}

                {embedded && (
                  <ToolbarSecondaryButton
                    onClick={() =>
                      navigate({
                        view: 'jadwal',
                        courseId: filterCourseId,
                      })
                    }
                    className="hidden sm:inline-flex"
                  >
                    <span>{t('calendar.openFullPage')}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  </ToolbarSecondaryButton>
                )}

                <ToolbarPrimaryButton
                  onClick={() => handleOpenCreateModal(selectedDateIso)}
                  icon={<Plus className="w-3.5 h-3.5 shrink-0" />}
                  label={t('calendar.newEvent')}
                  collapseLabelBelow="sm"
                >
                  {t('calendar.newEvent')}
                </ToolbarPrimaryButton>

                <PanelToggle
                  side="right"
                  open={rightPanel.isOpen}
                  onToggle={rightPanel.toggle}
                  label={t('calendar.toggleInspector')}
                />
              </>
            }
          />
        }
        leftPanel={({ isDrawer, close }) =>
          renderSidebarContent(isDrawer ? 'mobile' : 'desktop', isDrawer ? close : undefined)
        }
        leftPanelOpen={leftPanel.isOpen}
        onLeftPanelClose={leftPanel.close}
        leftPanelTitle={t('calendar.filters')}
        leftPanelAriaLabel={t('calendar.filters')}
        rightPanel={({ isDrawer, close }) => (
          <CalendarInspector
            event={selectedEvent}
            selectedDateIso={selectedDateIso}
            dayEvents={selectedDayEvents}
            role={role}
            lang={lang}
            onClose={close}
            onSelectEvent={(ev) => setSelectedEventId(ev.id)}
            onNavigate={(route) => {
              if (isDrawer) close();
              navigate(route);
            }}
            onCreateOnDate={(iso) => {
              if (isDrawer) close();
              handleOpenCreateModal(iso);
            }}
            onEditEvent={handleEditEvent}
            onTogglePersonalComplete={handleTogglePersonalComplete}
            onDeleteEvent={handleDeleteEvent}
          />
        )}
        rightPanelOpen={rightPanel.isOpen}
        onRightPanelClose={rightPanel.close}
        rightPanelAriaLabel={t('calendar.toggleInspector')}
        rightPanelWidthClass="w-[328px]"
        rightMobilePresentation="sheet"
        hideRightDrawerHeader
      >
        <CalendarViewStage viewMode={viewMode} prevViewMode={prevViewMode}>
          {(viewMode === 'day' || viewMode === 'week') && (
            <CalendarTimeGrid
              dates={viewMode === 'day' ? [anchorIso] : visibleWeekDates}
              periodKey={activePeriodKey}
              navDirection={navDirection}
              layoutPrefix={`${layoutScope}-${viewMode}`}
              todayIso={todayIso}
              selectedDateIso={selectedDateIso}
              events={filteredEvents}
              blockedTitlesByDate={blockedTitlesByDate}
              selectedEventId={selectedEventId}
              lang={lang}
              allDayLabel={t('calendar.allDay')}
              onSelectEvent={handleSelectEvent}
              onSelectDate={(iso) => {
                setSelectedDateIso(iso);
                if (viewMode === 'week') {
                  setSelectedEventId(null);
                }
              }}
              onCreateAtSlot={(dateIso, startTimeHHMM) =>
                handleOpenCreateModal(dateIso, startTimeHHMM)
              }
            />
          )}

          {viewMode === 'month' && (
            <CalendarMonthView
              anchorIso={anchorIso}
              periodKey={activePeriodKey}
              navDirection={navDirection}
              layoutPrefix={`${layoutScope}-month`}
              selectedDateIso={selectedDateIso}
              todayIso={todayIso}
              events={filteredEvents}
              blockedTitlesByDate={blockedTitlesByDate}
              selectedEventId={selectedEventId}
              lang={lang}
              emptyDayLabel={t('calendar.emptyDay')}
              allDayLabel={t('calendar.allDay')}
              moreCountLabel={(count) => t('calendar.moreCount', { count })}
              onSelectDate={(iso) => {
                setSelectedDateIso(iso);
                setSelectedEventId(null);
              }}
              onSelectEvent={handleSelectEvent}
              onOpenDayView={(iso) => {
                setNavDirection(computeCalendarNavDirection(anchorRef.current, iso));
                setAnchorIso(iso);
                setSelectedDateIso(iso);
                handleChangeViewMode('day');
              }}
              onCreateOnDate={(iso) => handleOpenCreateModal(iso)}
            />
          )}

          {viewMode === 'agenda' && (
            <CalendarAgendaView
              periodKey={activePeriodKey}
              navDirection={navDirection}
              events={agendaEvents}
              todayIso={todayIso}
              selectedEventId={selectedEventId}
              lang={lang}
              allDayLabel={t('calendar.allDay')}
              emptyLabel={t('calendar.emptyRange')}
              onSelectEvent={handleSelectEvent}
              onTogglePersonalComplete={handleTogglePersonalComplete}
            />
          )}
        </CalendarViewStage>
      </WorkspaceShell>

      {/* Create / Edit Event Modal */}
      <CalendarEventModal
        open={modalOpen}
        role={role}
        courses={courses}
        defaultCourseId={filterCourseId}
        initialDateIso={modalDateIso}
        initialStartTime={modalStartTime}
        editingEvent={editingEvent}
        onClose={() => setModalOpen(false)}
        onSaved={(savedIso) => {
          setNavDirection(computeCalendarNavDirection(anchorRef.current, savedIso));
          setSelectedDateIso(savedIso);
          setAnchorIso(savedIso);
          setMiniMonthAnchorIso(savedIso);
        }}
      />
    </>
  );
};
