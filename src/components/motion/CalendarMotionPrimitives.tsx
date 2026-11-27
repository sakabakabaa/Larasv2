import React from 'react';
import { AnimatePresence, motion, type Transition } from 'motion/react';
import { useMotionPreference } from '../../context/MotionContext';
import {
  type CalendarNavDirection,
  type CalendarViewMode,
  getCalendarSlideOffsets,
  getCalendarViewZoom,
} from '../../shared/calendarMotionHelpers';
import { CALM_EASE } from './MotionPrimitives';

/**
 * Apple Calendar crisp spring tokens.
 * Tuned for responsive, snappy scheduling feedback (<= 210ms perceived settle)
 * with compositor-only transform + opacity animations.
 */
export const CALENDAR_SPRING: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 34,
  mass: 0.78,
};

export const CALENDAR_CHECK_SPRING: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 26,
  mass: 0.7,
};

export const CALENDAR_SLIDE_TRANSITION: Transition = {
  duration: 0.2,
  ease: CALM_EASE,
};

/**
 * Directional horizontal slide transition for navigating between calendar periods
 * (Prev/Next Day, Week, Month, Mini-Month, or Agenda window).
 * Uses `initial={false}` so initial mount renders immediately with zero latency.
 */
export const CalendarPeriodSlide: React.FC<{
  periodKey: string;
  direction: CalendarNavDirection;
  distance?: number;
  className?: string;
  mode?: 'popLayout' | 'wait';
  children: React.ReactNode;
}> = ({
  periodKey,
  direction,
  distance = 22,
  className = 'flex-1 flex flex-col min-h-0 min-w-0',
  mode = 'popLayout',
  children,
}) => {
  const { reducedMotion } = useMotionPreference();
  const { enterX, exitX } = getCalendarSlideOffsets(direction, reducedMotion, distance);

  return (
    <AnimatePresence mode={mode} initial={false} custom={direction}>
      <motion.div
        key={periodKey}
        custom={direction}
        initial={{ opacity: 0, x: enterX }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: exitX }}
        transition={reducedMotion ? { duration: 0.08, ease: 'linear' } : CALENDAR_SLIDE_TRANSITION}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

/**
 * Hierarchical zoom & glide stage for switching between Day, Week, Month, and Agenda.
 * Drilling in (Month -> Week -> Day) subtly zooms in; zooming out reverses direction.
 */
export const CalendarViewStage: React.FC<{
  viewMode: CalendarViewMode;
  prevViewMode: CalendarViewMode;
  className?: string;
  children: React.ReactNode;
}> = ({
  viewMode,
  prevViewMode,
  className = 'flex-1 flex flex-col min-h-0 min-w-0',
  children,
}) => {
  const { reducedMotion } = useMotionPreference();
  const zoom = getCalendarViewZoom(prevViewMode, viewMode, reducedMotion);

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={viewMode}
        initial={{
          opacity: 0,
          scale: zoom.enterScale,
          y: zoom.enterY,
        }}
        animate={{
          opacity: 1,
          scale: 1,
          y: 0,
        }}
        exit={{
          opacity: 0,
          scale: zoom.exitScale,
          y: zoom.exitY,
        }}
        transition={
          reducedMotion
            ? { duration: 0.08, ease: 'linear' }
            : { duration: 0.18, ease: CALM_EASE }
        }
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

/**
 * Smooth directional date heading transition for toolbar & mini-month headers.
 */
export const CalendarHeadingFlip: React.FC<{
  headingKey: string;
  direction: CalendarNavDirection;
  className?: string;
  children: React.ReactNode;
}> = ({ headingKey, direction, className = 'inline-block', children }) => {
  const { reducedMotion } = useMotionPreference();
  const { enterX, exitX } = getCalendarSlideOffsets(direction, reducedMotion, 10);

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={headingKey}
        initial={{ opacity: 0, x: enterX }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: exitX }}
        transition={
          reducedMotion
            ? { duration: 0.08, ease: 'linear' }
            : { duration: 0.15, ease: CALM_EASE }
        }
        className={className}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
};
