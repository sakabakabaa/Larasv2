import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { useI18n } from '../i18n';
import { api } from '../data/api';
import {
  addDaysIso,
  addMonthsIso,
  buildCalendarEvents,
  type CalendarDisplayEvent,
  type CalendarEventKind,
  getMonthGridIso,
  getWeekDatesIso,
} from '../shared/calendarLayout';
import {
  type CalendarNavDirection,
  type CalendarViewMode,
  computeCalendarNavDirection,
  getCalendarPeriodKey,
} from '../shared/calendarMotionHelpers';
import {
  AnimatedDrawer,
  AnimatedSheet,
  CALENDAR_CHECK_SPRING,
  CalendarHeadingFlip,
  CalendarViewStage,
  CollapsiblePane,
  SlidingTabIndicator,
} from './motion';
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
    navigate,
    updatePersonalEvent,
    deletePersonalEvent,
    deleteCourseExam,
    deleteLiveSession,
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

  // Desktop collapsible panes
  const [leftPaneOpen, setLeftPaneOpen] = useState<boolean>(() => !embedded);
  const [rightPaneOpen, setRightPaneOpen] = useState<boolean>(false);

  // Mobile filter drawer & mobile event detail sheet
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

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

  const rawEvents = useMemo(
    () =>
      buildCalendarEvents({
        courses,
        liveSessions,
        assignments,
        exams,
        personalEvents,
        rangeStartIso,
        rangeEndIso,
        filterCourseId: embedded ? filterCourseId : undefined,
      }),
    [
      courses,
      liveSessions,
      assignments,
      exams,
      personalEvents,
      rangeStartIso,
      rangeEndIso,
      embedded,
      filterCourseId,
    ]
  );

  // Filtered events by kind, course checklist, and live search
  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawEvents.filter((ev) => {
      if (!enabledKinds.has(ev.kind)) return false;
      if (selectedCourseIds.size > 0) {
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

  const handleSelectEvent = useCallback((ev: CalendarDisplayEvent) => {
    setSelectedEventId(ev.id);
    setSelectedDateIso(ev.date);
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setMobileSheetOpen(true);
    } else {
      setRightPaneOpen(true);
    }
  }, []);

  const handleOpenCreateModal = useCallback(
    (dateIso?: string, startTimeHHMM?: string) => {
      setEditingEvent(null);
      setModalDateIso(dateIso || selectedDateIso);
      setModalStartTime(startTimeHHMM);
      setModalOpen(true);
    },
    [selectedDateIso]
  );

  const handleEditEvent = useCallback((ev: CalendarDisplayEvent) => {
    setEditingEvent(ev);
    setModalDateIso(ev.date);
    setModalStartTime(ev.startTimeLabel);
    setMobileSheetOpen(false);
    setModalOpen(true);
  }, []);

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
        setMobileSheetOpen(false);
      }
    },
    [deletePersonalEvent, deleteCourseExam, deleteLiveSession]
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
        setMobileSheetOpen(false);
        setMobileFilterOpen(false);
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
  ]);

  const rangeHeading = useMemo(() => {
    if (viewMode === 'day') return formatFullDateLabel(anchorIso, lang);
    if (viewMode === 'week') return formatWeekRangeTitle(visibleWeekDates, lang);
    return formatMonthYear(anchorIso, lang);
  }, [viewMode, anchorIso, visibleWeekDates, lang]);

  // Reusable sidebar filter content (shared by desktop CollapsiblePane & mobile AnimatedDrawer)
  const renderSidebarContent = (surfaceTag: 'desktop' | 'mobile') => (
    <div className="flex flex-col h-full bg-[var(--bg-surface)] overflow-y-auto p-4 space-y-5">
      <CalendarMiniMonth
        monthAnchorIso={miniMonthAnchorIso}
        selectedDateIso={selectedDateIso}
        todayIso={todayIso}
        eventDotsByDate={eventDotsByDate}
        lang={lang}
        layoutPrefix={`${layoutScope}-${surfaceTag}-mini`}
        onSelectDate={(iso) => {
          handleSelectDate(iso);
          setMobileFilterOpen(false);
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
  );

  const shellHeightClass = embedded
    ? 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex flex-col min-h-[580px] lg:h-[680px]'
    : 'flex flex-col bg-[var(--bg-surface)] min-h-[calc(100vh-4rem-var(--impersonation-bar-h))] lg:h-[calc(100vh-4rem-var(--impersonation-bar-h))] lg:overflow-hidden';

  return (
    <div className={shellHeightClass}>
      {/* Unified Apple Calendar Top Toolbar */}
      <header className="px-3 sm:px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 shrink-0">
        {/* Left Cluster: Sidebar toggle, Today, Prev/Next, Animated Range Heading */}
        <div className="order-1 flex items-center gap-1.5 sm:gap-2 min-w-0">
          {/* Desktop Sidebar Toggle */}
          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            onClick={() => setLeftPaneOpen((v) => !v)}
            aria-label={t('calendar.toggleSidebar')}
            aria-pressed={leftPaneOpen}
            className={`hidden lg:inline-flex w-8 h-8 rounded-lg items-center justify-center border transition-colors shrink-0 ${
              leftPaneOpen
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </motion.button>

          {/* Mobile Filter Drawer Toggle */}
          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            onClick={() => setMobileFilterOpen(true)}
            aria-label={t('calendar.filters')}
            className="lg:hidden w-8 h-8 rounded-lg inline-flex items-center justify-center border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.95 }}
            onClick={handleJumpToday}
            className="px-2.5 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap shrink-0"
          >
            {t('calendar.today')}
          </motion.button>

          <div className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] overflow-hidden shrink-0">
            <motion.button
              type="button"
              whileTap={reducedMotion ? undefined : { scale: 0.9 }}
              onClick={() => handleShiftRange(-1)}
              aria-label={t('calendar.prev')}
              className="w-7 h-8 inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </motion.button>
            <motion.button
              type="button"
              whileTap={reducedMotion ? undefined : { scale: 0.9 }}
              onClick={() => handleShiftRange(1)}
              aria-label={t('calendar.next')}
              className="w-7 h-8 inline-flex items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </motion.button>
          </div>

          <h1 className="text-[14px] sm:text-[15.5px] font-bold tracking-tight text-[var(--text-ink)] ml-1 min-w-0 flex-1 overflow-hidden">
            <CalendarHeadingFlip
              headingKey={`${activePeriodKey}-${rangeHeading}`}
              direction={navDirection}
              className="block max-w-full truncate"
            >
              {rangeHeading}
            </CalendarHeadingFlip>
          </h1>
        </div>

        {/* Center Cluster: Segmented View Switcher (locked in center track) */}
        <div
          role="tablist"
          aria-label={t('calendar.eyebrow')}
          className="order-3 col-span-2 lg:order-2 lg:col-span-1 justify-self-center p-0.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] inline-flex items-center shrink-0"
        >
          {(
            [
              { id: 'day', label: t('calendar.view.day') },
              { id: 'week', label: t('calendar.view.week') },
              { id: 'month', label: t('calendar.view.month') },
              { id: 'agenda', label: t('calendar.view.agenda') },
            ] as const
          ).map((mode) => {
            const active = viewMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleChangeViewMode(mode.id)}
                className={`relative px-2.5 sm:px-3 py-1 rounded-[9px] text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-[var(--text-ink)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink-2)]'
                }`}
              >
                {active && (
                  <SlidingTabIndicator
                    layoutId={`${layoutScope}-view-tab`}
                    className="rounded-[9px] bg-[var(--bg-surface)] shadow-xs border border-[var(--border-subtle)]"
                  />
                )}
                <span className="relative z-10">{mode.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right Cluster: Search, Open Full Page (embedded), + New Event, Inspector Toggle */}
        <div className="order-2 lg:order-3 justify-self-end flex items-center justify-end gap-2 min-w-0 w-full">
          {!embedded && (
            <div className="relative hidden md:block flex-1 min-w-[112px] max-w-[168px] xl:max-w-[216px]">
              <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('calendar.searchPlaceholder')}
                className="w-full h-8 pl-8 pr-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-[12px] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
              <AnimatePresence>
                {searchQuery && (
                  <motion.button
                    type="button"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.12 }}
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          )}

          {embedded && (
            <motion.button
              type="button"
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              onClick={() =>
                navigate({
                  view: 'jadwal',
                  courseId: filterCourseId,
                })
              }
              className="hidden sm:inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap shrink-0"
            >
              {t('calendar.openFullPage')}
              <ArrowUpRight className="w-3.5 h-3.5" />
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.95 }}
            onClick={() => handleOpenCreateModal(selectedDateIso)}
            className="px-3 h-8 rounded-lg bg-[var(--brand-action)] text-[var(--on-brand)] text-[12px] font-semibold inline-flex items-center gap-1.5 hover:brightness-105 transition-all whitespace-nowrap shrink-0 shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('calendar.newEvent')}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            onClick={() => setRightPaneOpen((v) => !v)}
            aria-label={t('calendar.toggleInspector')}
            aria-pressed={rightPaneOpen}
            className={`hidden xl:inline-flex w-8 h-8 rounded-lg items-center justify-center border transition-colors shrink-0 ${
              rightPaneOpen
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            <PanelRight className="w-4 h-4" />
          </motion.button>
        </div>
      </header>

      {/* Main 3-Pane Studio Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Collapsible Mini-Month & Calendars Pane (Desktop lg+) */}
        <CollapsiblePane
          open={leftPaneOpen}
          side="left"
          ariaLabel={t('calendar.filters')}
          className="hidden lg:block border-r border-[var(--border-subtle)]"
          innerClassName="w-[256px] h-full"
        >
          {renderSidebarContent('desktop')}
        </CollapsiblePane>

        {/* Center Calendar Canvas with Hierarchical Apple Calendar View Transitions */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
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
        </div>

        {/* Right Collapsible Inspector Pane (Desktop xl+) */}
        <CollapsiblePane
          open={rightPaneOpen}
          side="right"
          ariaLabel={t('calendar.toggleInspector')}
          className="hidden xl:block border-l border-[var(--border-subtle)]"
          innerClassName="w-[328px] h-full"
        >
          <CalendarInspector
            event={selectedEvent}
            selectedDateIso={selectedDateIso}
            dayEvents={selectedDayEvents}
            role={role}
            lang={lang}
            onClose={() => setRightPaneOpen(false)}
            onSelectEvent={(ev) => setSelectedEventId(ev.id)}
            onNavigate={navigate}
            onCreateOnDate={(iso) => handleOpenCreateModal(iso)}
            onEditEvent={handleEditEvent}
            onTogglePersonalComplete={handleTogglePersonalComplete}
            onDeleteEvent={handleDeleteEvent}
          />
        </CollapsiblePane>
      </div>

      {/* Mobile / Tablet Left Filter Drawer (< lg) */}
      <AnimatedDrawer
        open={mobileFilterOpen}
        side="left"
        onClose={() => setMobileFilterOpen(false)}
        ariaLabel={t('calendar.filters')}
        panelClassName="w-[280px] max-w-[85vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] shadow-2xl flex flex-col"
      >
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <span className="text-sm font-bold text-[var(--text-ink)]">
            {t('calendar.filters')}
          </span>
          <button
            type="button"
            onClick={() => setMobileFilterOpen(false)}
            aria-label={t('calendar.modal.cancel')}
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">{renderSidebarContent('mobile')}</div>
      </AnimatedDrawer>

      {/* Mobile / Tablet Event Details Bottom Sheet (< xl) */}
      <AnimatedSheet
        open={mobileSheetOpen}
        onClose={() => setMobileSheetOpen(false)}
        ariaLabel={t('calendar.toggleInspector')}
        panelClassName="max-w-lg mx-auto rounded-t-2xl bg-[var(--bg-surface)] border-t border-x border-[var(--border-subtle)] shadow-2xl max-h-[82vh] overflow-hidden flex flex-col"
      >
        <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto my-2 shrink-0" />
        <div className="flex-1 min-h-0 overflow-y-auto">
          <CalendarInspector
            event={selectedEvent}
            selectedDateIso={selectedDateIso}
            dayEvents={selectedDayEvents}
            role={role}
            lang={lang}
            onClose={() => setMobileSheetOpen(false)}
            onSelectEvent={(ev) => setSelectedEventId(ev.id)}
            onNavigate={(route) => {
              setMobileSheetOpen(false);
              navigate(route);
            }}
            onCreateOnDate={(iso) => {
              setMobileSheetOpen(false);
              handleOpenCreateModal(iso);
            }}
            onEditEvent={handleEditEvent}
            onTogglePersonalComplete={handleTogglePersonalComplete}
            onDeleteEvent={handleDeleteEvent}
          />
        </div>
      </AnimatedSheet>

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
    </div>
  );
};
