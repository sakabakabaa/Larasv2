import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Course, RpsPlan } from '../../types/lms';
import { useLMS } from '../../context/LMSContext';
import { planFromCourse } from '../../shared/rpsPlanEdit';
import { syncLinkedSectionIds } from '../../shared/rpsPlan';

export type RpsSaveStatus = 'saved' | 'saving' | 'unsaved' | 'error';

const AUTOSAVE_MS = 1200;

const serialize = (plan: RpsPlan) => JSON.stringify(plan);

function finalize(plan: RpsPlan): RpsPlan {
  return { ...plan, cpmkOutcomes: syncLinkedSectionIds(plan.cpmkOutcomes, plan.sections) };
}

/**
 * Local working copy of a course's RPS with debounced autosave. The editor mutates the copy;
 * saving never replaces what the lecturer is typing.
 */
export function useRpsDraft(course: Course) {
  const { saveCourseRpsPlan, registerNavigationGuard } = useLMS();
  const [plan, setPlan] = useState<RpsPlan>(() => finalize(planFromCourse(course)));
  const [status, setStatus] = useState<RpsSaveStatus>('saved');
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const leaveConfirmResolverRef = useRef<((allowed: boolean) => void) | null>(null);
  const planRef = useRef(plan);
  const savedRef = useRef(serialize(plan));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const courseId = course.id;

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (savingRef.current) return;
    const snapshot = planRef.current;
    const serialized = serialize(snapshot);
    if (serialized === savedRef.current) {
      setStatus('saved');
      return;
    }
    savingRef.current = true;
    setStatus('saving');
    const ok = await saveCourseRpsPlan(courseId, snapshot);
    savingRef.current = false;
    if (!ok) {
      setStatus('error');
      return;
    }
    savedRef.current = serialized;
    if (serialize(planRef.current) === serialized) {
      setStatus('saved');
    } else {
      setStatus('unsaved');
      timerRef.current = setTimeout(() => void flush(), AUTOSAVE_MS);
    }
  }, [courseId, saveCourseRpsPlan]);

  const update = useCallback(
    (change: (previous: RpsPlan) => RpsPlan) => {
      const changed = change(planRef.current);
      if (changed === planRef.current) return;
      const next = finalize(changed);
      planRef.current = next;
      setPlan(next);
      setStatus('unsaved');
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void flush(), AUTOSAVE_MS);
    },
    [flush]
  );

  const resolveLeaveConfirm = useCallback((allowed: boolean) => {
    setLeaveConfirmOpen(false);
    const resolver = leaveConfirmResolverRef.current;
    leaveConfirmResolverRef.current = null;
    resolver?.(allowed);
  }, []);

  useEffect(() => {
    const unregister = registerNavigationGuard({
      isDirty: () => serialize(planRef.current) !== savedRef.current,
      confirmLeave: async () => {
        // This page saves by itself, so save now and only ask when that did not work.
        await flush();
        if (serialize(planRef.current) === savedRef.current) return true;
        return new Promise<boolean>((resolve) => {
          if (leaveConfirmResolverRef.current) {
            leaveConfirmResolverRef.current(false);
          }
          leaveConfirmResolverRef.current = resolve;
          setLeaveConfirmOpen(true);
        });
      },
    });
    return () => {
      unregister();
      if (leaveConfirmResolverRef.current) {
        leaveConfirmResolverRef.current(false);
        leaveConfirmResolverRef.current = null;
      }
    };
  }, [registerNavigationGuard, flush]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (serialize(planRef.current) !== savedRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (serialize(planRef.current) !== savedRef.current) void flush();
    };
  }, [flush]);

  return useMemo(
    () => ({ plan, status, update, flush, leaveConfirmOpen, resolveLeaveConfirm }),
    [plan, status, update, flush, leaveConfirmOpen, resolveLeaveConfirm]
  );
}
