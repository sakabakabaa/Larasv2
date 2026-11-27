import React from 'react';
import { AnimatePresence, motion, type Transition } from 'motion/react';
import { ArrowDown } from 'lucide-react';
import { useMotionPreference } from '../../context/MotionContext';
import {
  getBubbleLaunchConfig,
  type ChatBubbleOrigin,
} from '../../shared/chatMotionHelpers';

/**
 * Authentic iMessage physics vocabulary.
 * Crisp, tactile springs with subtle organic bounce (~210-240ms perceptual settle).
 */
export const IMESSAGE_BUBBLE_SPRING: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 28,
  mass: 0.78,
};

export const IMESSAGE_WINDOW_SPRING: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 30,
  mass: 0.84,
};

export const IMESSAGE_PUSH_SPRING: Transition = {
  type: 'spring',
  stiffness: 400,
  damping: 34,
  mass: 0.82,
};

export const IMESSAGE_MICRO_SPRING: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 26,
  mass: 0.65,
};

/**
 * Directional iMessage bubble entrance wrapper.
 * Does NOT alter bubble styling—wraps existing bubble markup cleanly and
 * skips entrance springs for already-hydrated historical messages.
 */
export const ChatBubbleMotion: React.FC<{
  origin: ChatBubbleOrigin;
  animateOnMount: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ origin, animateOnMount, className, children }) => {
  const { reducedMotion } = useMotionPreference();
  const cfg = getBubbleLaunchConfig(origin, reducedMotion);

  if (!animateOnMount) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{
        opacity: 0,
        x: cfg.initialX,
        y: cfg.initialY,
        scale: cfg.initialScale,
      }}
      animate={{
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
      }}
      transition={
        reducedMotion
          ? { duration: 0.08, ease: 'linear' }
          : {
              ...IMESSAGE_BUBBLE_SPRING,
              opacity: { duration: 0.14 },
            }
      }
      style={{ transformOrigin: cfg.transformOrigin }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

/**
 * Organic iMessage 3-dot sinusoidal typing wave with spring pop-in/out.
 * Degrades cleanly to static dots when reduced motion is enabled.
 */
export const ChatTypingWave: React.FC<{
  open: boolean;
  label?: string;
  className?: string;
}> = ({ open, label, className = '' }) => {
  const { reducedMotion } = useMotionPreference();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={
            reducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: 8, scale: 0.88 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            reducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: 6, scale: 0.9 }
          }
          transition={
            reducedMotion
              ? { duration: 0.08, ease: 'linear' }
              : {
                  ...IMESSAGE_BUBBLE_SPRING,
                  opacity: { duration: 0.14 },
                }
          }
          style={{ transformOrigin: 'bottom left' }}
          className={`flex items-center gap-2 ${className}`}
        >
          <span
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-2xl rounded-bl-sm bg-[var(--bg-surface)] border border-[var(--border-subtle)] shrink-0"
            aria-hidden="true"
          >
            {[0, 1, 2].map((idx) =>
              reducedMotion ? (
                <span
                  key={idx}
                  className="w-1.5 h-1.5 rounded-full bg-[var(--text-ink-3)] opacity-70"
                />
              ) : (
                <motion.span
                  key={idx}
                  className="w-1.5 h-1.5 rounded-full bg-[var(--text-ink-3)]"
                  animate={{
                    y: [0, -3.5, 0],
                    opacity: [0.35, 1, 0.35],
                    scale: [0.9, 1.12, 0.9],
                  }}
                  transition={{
                    duration: 1.15,
                    repeat: Infinity,
                    ease: 'easeInOut',
                    delay: idx * 0.16,
                  }}
                />
              )
            )}
          </span>
          {label && (
            <span className="text-[11.5px] text-[var(--text-ink-3)] truncate">
              {label}
            </span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/**
 * Animated delivery/read receipt transition (Sent -> Read).
 */
export const ChatDeliveryStatus: React.FC<{
  statusKey: string;
  className?: string;
  children: React.ReactNode;
}> = ({ statusKey, className = '', children }) => {
  const { reducedMotion } = useMotionPreference();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={statusKey}
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.92 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -3, scale: 0.95 }}
        transition={
          reducedMotion
            ? { duration: 0.06, ease: 'linear' }
            : IMESSAGE_MICRO_SPRING
        }
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

/**
 * Floating iMessage-style Jump-to-Latest pill shown when scrolled up from the bottom.
 */
export const ChatJumpToLatestPill: React.FC<{
  visible: boolean;
  unseenCount: number;
  label: string;
  unseenLabel?: string;
  onClick: () => void;
  className?: string;
}> = ({
  visible,
  unseenCount,
  label,
  unseenLabel,
  onClick,
  className = '',
}) => {
  const { reducedMotion } = useMotionPreference();

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.88 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.9 }}
          transition={
            reducedMotion
              ? { duration: 0.08, ease: 'linear' }
              : IMESSAGE_MICRO_SPRING
          }
          className={`pointer-events-none absolute inset-x-0 bottom-2.5 z-20 flex justify-center px-3 ${className}`}
        >
          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.94 }}
            onClick={onClick}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)]/95 backdrop-blur-xs border border-[var(--border-subtle)] shadow-md text-[11.5px] font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          >
            <ArrowDown className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
            <span>{unseenCount > 0 && unseenLabel ? unseenLabel : label}</span>
            {unseenCount > 0 && (
              <motion.span
                key={unseenCount}
                initial={reducedMotion ? undefined : { scale: 0.75 }}
                animate={{ scale: 1 }}
                transition={IMESSAGE_MICRO_SPRING}
                className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] font-mono-tabular text-[10px] font-semibold inline-flex items-center justify-center"
              >
                {unseenCount > 99 ? '99+' : unseenCount}
              </motion.span>
            )}
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
