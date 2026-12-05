import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionPreference } from '../../../context/MotionContext';
import { getPopoverOrigin, type PopoverPlacement } from '../../../shared/motionHelpers';
import { CALM_EASE } from '../../motion/MotionPrimitives';

export interface PopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  align?: 'start' | 'end';
  matchTriggerWidth?: boolean;
  maxHeight?: number;
  restoreFocusOnClose?: boolean;
  className?: string;
  children: React.ReactNode;
}

interface PopoverPosition {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

const VIEWPORT_MARGIN = 8;
const GAP = 4;

export const Popover: React.FC<PopoverProps> = ({
  open,
  onOpenChange,
  triggerRef,
  align = 'start',
  matchTriggerWidth = true,
  maxHeight = 320,
  restoreFocusOnClose = true,
  className = '',
  children,
}) => {
  const { reducedMotion } = useMotionPreference();
  const contentRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const [pos, setPos] = useState<PopoverPosition | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) return;

    const compute = () => {
      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN - GAP;
      const spaceAbove = rect.top - VIEWPORT_MARGIN - GAP;
      const contentEl = contentRef.current;
      const measuredHeight = contentEl ? Math.min(contentEl.scrollHeight, maxHeight) : Math.min(240, maxHeight);

      const placement: 'bottom' | 'top' =
        spaceBelow < measuredHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';

      const availHeight = Math.max(
        120,
        Math.min(maxHeight, placement === 'bottom' ? spaceBelow : spaceAbove)
      );

      const minWidth = matchTriggerWidth ? Math.min(rect.width, vw - VIEWPORT_MARGIN * 2) : 0;
      const contentWidth = contentEl ? Math.max(contentEl.offsetWidth, minWidth) : Math.max(rect.width, 180);

      const desiredLeft = align === 'end' ? rect.right - contentWidth : rect.left;
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(desiredLeft, vw - Math.min(contentWidth, vw - VIEWPORT_MARGIN * 2) - VIEWPORT_MARGIN)
      );

      const actualH = contentEl ? Math.min(contentEl.scrollHeight, availHeight) : availHeight;
      const top =
        placement === 'bottom'
          ? rect.bottom + GAP
          : Math.max(VIEWPORT_MARGIN, rect.top - GAP - actualH);

      setPos({ top, left, minWidth, maxHeight: availHeight, placement });
    };

    compute();
    const raf = window.requestAnimationFrame(compute);
    return () => window.cancelAnimationFrame(raf);
  }, [open, triggerRef, align, matchTriggerWidth, maxHeight]);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      if (restoreFocusOnClose && triggerRef.current) {
        triggerRef.current.focus({ preventScroll: true });
      }
    }
  }, [open, restoreFocusOnClose, triggerRef]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (contentRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onOpenChange(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onOpenChange(false);
      }
    };

    const onScrollOrResize = (event: Event) => {
      const target = event.target;
      if (contentRef.current && target instanceof Node && contentRef.current.contains(target)) {
        return;
      }
      onOpenChange(false);
    };

    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, onOpenChange, triggerRef]);

  if (typeof document === 'undefined') return null;

  const placementKey: PopoverPlacement =
    (pos?.placement ?? 'bottom') === 'top'
      ? align === 'end'
        ? 'top-right'
        : 'top-left'
      : align === 'end'
        ? 'bottom-right'
        : 'bottom-left';
  const origin = getPopoverOrigin(placementKey, reducedMotion);

  return createPortal(
    <AnimatePresence onExitComplete={() => setPos(null)}>
      {open && (
        <motion.div
          ref={contentRef}
          data-ctl-popover="true"
          data-placement={pos?.placement ?? 'bottom'}
          onMouseDown={(e) => e.stopPropagation()}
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
          style={{
            position: 'fixed',
            top: pos ? pos.top : -9999,
            left: pos ? pos.left : -9999,
            minWidth: pos ? pos.minWidth : undefined,
            maxHeight: pos ? pos.maxHeight : maxHeight,
            zIndex: 'var(--ctl-z-popover)' as unknown as number,
            visibility: pos ? 'visible' : 'hidden',
            transformOrigin: origin.transformOrigin,
          }}
          className={`ctl-menu ${className}`.trim()}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
