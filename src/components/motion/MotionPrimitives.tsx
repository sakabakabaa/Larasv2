import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, type Transition } from 'motion/react';
import { useMotionPreference } from '../../context/MotionContext';
import {
  clampProgressPercent,
  getPaneSlideOffset,
  getPopoverOrigin,
  getStaggerDelay,
  resolvePanelDurationMs,
  type PaneSide,
  type PopoverPlacement,
} from '../../shared/motionHelpers';

export { getStaggerDelay, type PaneSide, type PopoverPlacement };

/**
 * Calm & crisp motion grammar for LARAS.
 * All routine animations stay <= 220ms and animate compositor-only properties (transform, opacity).
 */
export const CALM_EASE: readonly [number, number, number, number] = [0.16, 1, 0.3, 1];

export const CRISP_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

export const SOFT_SPRING: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 30,
  mass: 0.85,
};

export const DRAWER_SPRING: Transition = {
  type: 'spring',
  stiffness: 390,
  damping: 36,
  mass: 0.85,
};

export const PANE_SPRING: Transition = {
  type: 'spring',
  stiffness: 440,
  damping: 38,
  mass: 0.85,
};

export const FAST_TRANSITION: Transition = {
  duration: 0.16,
  ease: CALM_EASE,
};

export const MODAL_TRANSITION: Transition = {
  duration: 0.19,
  ease: CALM_EASE,
};

/**
 * Non-blocking route entry glide.
 * Uses a subtle 6px upward reveal so content feels alive with zero navigation latency.
 */
export const PageTransition: React.FC<{
  routeKey: string;
  children: React.ReactNode;
  className?: string;
}> = ({ routeKey, children, className }) => {
  const { reducedMotion } = useMotionPreference();
  return (
    <motion.div
      key={routeKey}
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.08 } : { duration: 0.18, ease: CALM_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

/**
 * Shared-layout sliding pill/background indicator for tabs & nav items.
 */
export const SlidingTabIndicator: React.FC<{
  layoutId: string;
  className?: string;
  /** Override the default spring (ignored under reduced motion). */
  transition?: Transition;
}> = ({ layoutId, className = '', transition }) => {
  const { reducedMotion } = useMotionPreference();
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={reducedMotion ? { duration: 0.01 } : (transition ?? CRISP_SPRING)}
      className={`pointer-events-none absolute inset-0 ${className}`}
    />
  );
};

/**
 * Calm modal wrapper with frosted scrim fade and scale-fade surface exit.
 */
export const AnimatedModal: React.FC<{
  open: boolean;
  onBackdropClick?: () => void;
  role?: 'dialog' | 'alertdialog';
  ariaLabelledBy?: string;
  ariaLabel?: string;
  scrimClassName?: string;
  containerClassName?: string;
  panelClassName?: string;
  children: React.ReactNode;
}> = ({
  open,
  onBackdropClick,
  role = 'dialog',
  ariaLabelledBy,
  ariaLabel,
  scrimClassName = 'bg-[var(--scrim-strong)] backdrop-blur-[2px]',
  containerClassName = 'fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-center justify-center p-4',
  panelClassName = '',
  children,
}) => {
  const { reducedMotion } = useMotionPreference();

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          role={role}
          aria-modal="true"
          aria-labelledby={ariaLabelledBy}
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.08 : 0.16, ease: CALM_EASE }}
          className={containerClassName}
        >
          <div
            className={`fixed inset-0 top-[var(--impersonation-bar-h)] ${scrimClassName}`}
            onClick={onBackdropClick}
            aria-hidden="true"
          />
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 4 }}
            transition={reducedMotion ? { duration: 0.08 } : MODAL_TRANSITION}
            className={`relative z-10 ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

/**
 * Slide-over drawer for left mobile navigation or right assistant panel.
 */
export const AnimatedDrawer: React.FC<{
  open: boolean;
  side?: 'left' | 'right';
  onClose: () => void;
  containerClassName?: string;
  scrimClassName?: string;
  panelClassName?: string;
  role?: 'dialog';
  ariaLabel?: string;
  children: React.ReactNode;
}> = ({
  open,
  side = 'right',
  onClose,
  containerClassName = 'fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex',
  scrimClassName = 'bg-[var(--scrim)] backdrop-blur-[2px]',
  panelClassName = '',
  role = 'dialog',
  ariaLabel,
  children,
}) => {
  const { reducedMotion } = useMotionPreference();
  const offset = side === 'left' ? '-100%' : '100%';

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.08 : 0.16, ease: CALM_EASE }}
          className={`${containerClassName} ${side === 'right' ? 'justify-end' : 'justify-start'}`}
        >
          <div
            className={`fixed inset-0 top-[var(--impersonation-bar-h)] ${scrimClassName}`}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            role={role}
            aria-modal="true"
            aria-label={ariaLabel}
            initial={reducedMotion ? { opacity: 0 } : { x: offset }}
            animate={reducedMotion ? { opacity: 1 } : { x: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { x: offset }}
            transition={reducedMotion ? { duration: 0.08 } : DRAWER_SPRING}
            className={`relative z-10 ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

/**
 * Calm horizontal micro-shake for validation errors & failed form submits.
 */
export const ErrorShake: React.FC<{
  triggerKey: string | number | null | undefined;
  children: React.ReactNode;
  className?: string;
}> = ({ triggerKey, children, className }) => {
  const { reducedMotion } = useMotionPreference();

  return (
    <motion.div
      key={triggerKey ?? 'static'}
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 0 }}
      animate={
        reducedMotion
          ? { opacity: 1 }
          : {
              opacity: 1,
              x: [0, -5, 5, -3, 3, 0],
            }
      }
      transition={
        reducedMotion
          ? { duration: 0.08 }
          : {
              opacity: { duration: 0.14 },
              x: { duration: 0.28, ease: 'easeInOut' },
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
};

/**
 * Subtle SVG stroke-drawn checkmark with a single expanding emerald radial ring.
 * Reserved for meaningful academic milestones (submissions, completions, grade releases).
 */
export const MilestoneCheckBurst: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 20, className = '' }) => {
  const { reducedMotion } = useMotionPreference();

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {!reducedMotion && (
        <motion.span
          initial={{ scale: 0.55, opacity: 0.7 }}
          animate={{ scale: 1.85, opacity: 0 }}
          transition={{ duration: 0.6, ease: CALM_EASE }}
          className="absolute inset-0 rounded-full border-2 border-[var(--semantic-success)]"
        />
      )}
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        initial={reducedMotion ? { scale: 1 } : { scale: 0.78 }}
        animate={{ scale: 1 }}
        transition={reducedMotion ? { duration: 0.01 } : CRISP_SPRING}
        className="text-[var(--semantic-success)]"
      >
        <circle
          cx="12"
          cy="12"
          r="10"
          fill="var(--semantic-success-tint)"
          stroke="currentColor"
          strokeWidth="2"
        />
        <motion.path
          d="M8 12.4l2.7 2.7 5.4-5.7"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={
            reducedMotion
              ? { duration: 0.01 }
              : { duration: 0.34, delay: 0.06, ease: CALM_EASE }
          }
        />
      </motion.svg>
    </span>
  );
};

/**
 * Compositor-friendly progress bar using scaleX + optional subtle completion glow.
 */
export const AnimatedProgressBar: React.FC<{
  percent: number;
  className?: string;
  barClassName?: string;
  barStyle?: React.CSSProperties;
  glow?: boolean;
}> = ({
  percent,
  className = 'h-2 rounded-full bg-[var(--bg-surface-3)] overflow-hidden',
  barClassName = 'bg-[var(--brand-action)]',
  barStyle,
  glow = false,
}) => {
  const { reducedMotion } = useMotionPreference();
  const clamped = clampProgressPercent(percent);

  return (
    <div className={`relative ${className}`}>
      <motion.div
        initial={false}
        animate={{ scaleX: clamped / 100 }}
        transition={
          reducedMotion
            ? { duration: 0.01 }
            : { duration: 0.38, ease: CALM_EASE }
        }
        style={{ transformOrigin: '0% 50%', ...barStyle }}
        className={`h-full w-full rounded-full ${barClassName} ${
          glow && clamped > 0 ? 'progress-glow-sheen' : ''
        }`}
      />
    </div>
  );
};

/**
 * Crisp badge entrance/update micro-pop for unread and queue counters.
 */
export const CountBadgePop: React.FC<{
  count: number;
  children: React.ReactNode;
  className?: string;
}> = ({ count, children, className = '' }) => {
  const { reducedMotion } = useMotionPreference();
  return (
    <motion.span
      key={count}
      initial={reducedMotion ? { opacity: 1 } : { scale: 0.82, opacity: 0.8 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={reducedMotion ? { duration: 0.01 } : CRISP_SPRING}
      className={className}
    >
      {children}
    </motion.span>
  );
};

/**
 * Gently staggered card/row wrapper with optional position reflow for filter/sort.
 */
export const StaggerItem: React.FC<{
  index: number;
  layout?: boolean | 'position';
  className?: string;
  children: React.ReactNode;
}> = ({ index, layout = false, className, children }) => {
  const { reducedMotion } = useMotionPreference();
  return (
    <motion.div
      layout={reducedMotion ? false : layout}
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reducedMotion ? 0.08 : 0.2,
        delay: reducedMotion ? 0 : getStaggerDelay(index),
        ease: CALM_EASE,
        layout: CRISP_SPRING,
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

/**
 * Zero-reflow collapsible workspace sidebar / inspector pane.
 * Outer container smoothly animates width (0 <-> auto) with clipped overflow,
 * while the inner wrapper stays pinned to its natural width (`innerClassName`)
 * and glides horizontally by 12px so text never re-wraps mid-animation.
 */
export const CollapsiblePane: React.FC<{
  open: boolean;
  side?: PaneSide;
  as?: 'aside' | 'div';
  ariaLabel?: string;
  className?: string;
  innerClassName?: string;
  initialAnimate?: boolean;
  children: React.ReactNode;
}> = ({
  open,
  side = 'left',
  as = 'aside',
  ariaLabel,
  className = '',
  innerClassName = '',
  initialAnimate = false,
  children,
}) => {
  const { reducedMotion } = useMotionPreference();
  const slideX = getPaneSlideOffset(side, reducedMotion, 12);
  const paneTransition: Transition = reducedMotion
    ? { duration: resolvePanelDurationMs(true) / 1000, ease: 'linear' }
    : {
        width: { duration: 0.21, ease: CALM_EASE },
        opacity: { duration: 0.15, ease: CALM_EASE },
      };
  const innerTransition: Transition = reducedMotion
    ? { duration: resolvePanelDurationMs(true) / 1000, ease: 'linear' }
    : PANE_SPRING;

  const OuterTag = as === 'aside' ? motion.aside : motion.div;

  return (
    <AnimatePresence initial={initialAnimate}>
      {open && (
        <OuterTag
          aria-label={ariaLabel}
          initial={reducedMotion ? { opacity: 0 } : { width: 0, opacity: 0 }}
          animate={reducedMotion ? { opacity: 1 } : { width: 'auto', opacity: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { width: 0, opacity: 0 }}
          transition={paneTransition}
          className={`overflow-hidden shrink-0 ${className}`}
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { x: slideX, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { x: slideX, opacity: 0 }}
            transition={innerTransition}
            className={innerClassName}
          >
            {children}
          </motion.div>
        </OuterTag>
      )}
    </AnimatePresence>
  );
};

/**
 * Origin-aware floating popover / action menu with crisp scale-lift entrance & exit.
 */
export interface AnimatedPopoverProps {
  open: boolean;
  placement?: PopoverPlacement;
  role?: 'menu' | 'dialog' | 'listbox';
  id?: string;
  ariaLabel?: string;
  ariaMultiselectable?: boolean;
  className?: string;
  style?: React.CSSProperties;
  panelRef?: React.Ref<HTMLDivElement>;
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  onExitComplete?: () => void;
  dataPenilaianPopover?: boolean;
  dataCtlPopover?: boolean;
  children: React.ReactNode;
}

export const AnimatedPopover: React.FC<AnimatedPopoverProps> = ({
  open,
  placement = 'bottom-right',
  role,
  id,
  ariaLabel,
  ariaMultiselectable,
  className = '',
  style,
  panelRef,
  onMouseDown,
  onClick,
  onKeyDown,
  onExitComplete,
  dataPenilaianPopover,
  dataCtlPopover,
  children,
}) => {
  const { reducedMotion } = useMotionPreference();
  const origin = getPopoverOrigin(placement, reducedMotion);

  return (
    <AnimatePresence onExitComplete={onExitComplete}>
      {open && (
        <motion.div
          ref={panelRef}
          id={id}
          role={role}
          aria-label={ariaLabel}
          aria-multiselectable={ariaMultiselectable ? 'true' : undefined}
          data-penilaian-popover={dataPenilaianPopover ? '' : undefined}
          data-ctl-popover={dataCtlPopover ? 'true' : undefined}
          onMouseDown={onMouseDown}
          onClick={onClick}
          onKeyDown={onKeyDown}
          initial={{
            opacity: 0,
            scale: origin.initialScale,
            y: origin.initialY,
          }}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            transition: reducedMotion
              ? { duration: 0.08 }
              : { duration: 0.15, ease: CALM_EASE },
          }}
          exit={{
            opacity: 0,
            scale: reducedMotion ? 1 : 0.97,
            y: reducedMotion ? 0 : Math.round(origin.initialY * 0.6),
            transition: reducedMotion
              ? { duration: 0.08 }
              : { duration: 0.11, ease: CALM_EASE },
          }}
          style={{ transformOrigin: origin.transformOrigin, ...style }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/**
 * Portaled origin-aware floating popover for fixed-coordinate menus and context popups.
 * Keeps the portal mounted around AnimatePresence so exiting menus freeze their
 * measured coordinates and animate smoothly out before unmounting.
 */
export const AnimatedPortalPopover: React.FC<AnimatedPopoverProps> = (props) => {
  if (typeof document === 'undefined') return null;
  return createPortal(<AnimatedPopover {...props} />, document.body);
};

/**
 * Smooth inline vertical disclosure (0 <-> auto height + gentle fade).
 */
export const AnimatedAccordion: React.FC<{
  open: boolean;
  className?: string;
  innerClassName?: string;
  initialAnimate?: boolean;
  children: React.ReactNode;
}> = ({
  open,
  className = '',
  innerClassName = '',
  initialAnimate = false,
  children,
}) => {
  const { reducedMotion } = useMotionPreference();

  return (
    <AnimatePresence initial={initialAnimate}>
      {open && (
        <motion.div
          initial={reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={reducedMotion ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={
            reducedMotion
              ? { duration: 0.08 }
              : {
                  height: { duration: 0.2, ease: CALM_EASE },
                  opacity: { duration: 0.15, ease: CALM_EASE },
                }
          }
          className={`overflow-hidden ${className}`}
        >
          <div className={innerClassName}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/**
 * Mobile bottom sheet sliding upward from the bottom edge with a frosted scrim.
 */
export const AnimatedSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  ariaLabel?: string;
  containerClassName?: string;
  scrimClassName?: string;
  panelClassName?: string;
  children: React.ReactNode;
}> = ({
  open,
  onClose,
  ariaLabel,
  containerClassName = 'fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-end justify-center',
  scrimClassName = 'bg-[var(--scrim-strong)] backdrop-blur-[2px]',
  panelClassName = '',
  children,
}) => {
  const { reducedMotion } = useMotionPreference();

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.08 : 0.16, ease: CALM_EASE }}
          className={containerClassName}
        >
          <div
            className={`fixed inset-0 top-[var(--impersonation-bar-h)] ${scrimClassName}`}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { y: '100%' }}
            animate={reducedMotion ? { opacity: 1 } : { y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { y: '100%' }}
            transition={reducedMotion ? { duration: 0.08 } : DRAWER_SPRING}
            className={`relative z-10 w-full ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

