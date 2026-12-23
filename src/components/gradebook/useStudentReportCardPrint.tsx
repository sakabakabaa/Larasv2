import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Course } from '../../types/lms';
import type { CourseGradebookLedger, ResolvedStudentRow } from '../../shared/gradebook';
import { courseForClass } from '../../shared/gradebook';
import {
  buildStudentReportCardModel,
  type StudentReportCardModel,
} from '../../shared/studentReportCard';
import { useLMS } from '../../context/LMSContext';
import { StudentReportCardPrintSheet } from '../penilaian/StudentReportCardPrintSheet';

export type StudentPrintUnavailableReason = 'no_row' | 'no_published';

export interface StudentPrintAvailability {
  canPrint: boolean;
  reason: StudentPrintUnavailableReason | null;
}

interface ActivePrintJob {
  course: Course;
  row: ResolvedStudentRow;
  model: StudentReportCardModel;
  generatedAt: Date;
}

/**
 * Shared student self-service report card print controller.
 *
 * Security & privacy guarantees:
 * - Resolves student identity strictly from authenticated store state (`useLMS()`),
 *   never from URL parameters or UI-passed studentId props.
 * - Only activates for `role === 'mahasiswa'`.
 * - Builds the report card model with `audience: 'student'` so unpublished scores
 *   and lecturer-only data never enter the model or DOM.
 * - Mounts the shared A4 print sheet portal, sets `body[data-report-card-open="true"]`,
 *   triggers `window.print()`, and cleans up reliably on `afterprint` / unmount.
 */
export function useStudentReportCardPrint() {
  const { role, currentStudent, classGradebooks } = useLMS();
  const isStudentRole = role === 'mahasiswa' && Boolean(currentStudent?.id);

  const [activeJob, setActiveJob] = useState<ActivePrintJob | null>(null);
  const [busyCourseId, setBusyCourseId] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const getPrintAvailability = useCallback(
    (ledger: CourseGradebookLedger | null): StudentPrintAvailability => {
      if (!isStudentRole || !ledger) {
        return { canPrint: false, reason: 'no_row' };
      }
      const ownRow = ledger.rows.find((r) => r.student.id === currentStudent.id) ?? null;
      if (!ownRow) {
        return { canPrint: false, reason: 'no_row' };
      }
      const hasVisiblePublished = ledger.columns.some(
        (col) => col.published && !ownRow.cellsByColumnId[col.id]?.notApplicable
      );
      if (!hasVisiblePublished) {
        return { canPrint: false, reason: 'no_published' };
      }
      return { canPrint: true, reason: null };
    },
    [currentStudent.id, isStudentRole]
  );

  const triggerPrint = useCallback(
    (course: Course, ledger: CourseGradebookLedger | null) => {
      if (!isStudentRole || !ledger) return;
      const ownRow = ledger.rows.find((r) => r.student.id === currentStudent.id) ?? null;
      if (!ownRow) return;
      const hasVisiblePublished = ledger.columns.some(
        (col) => col.published && !ownRow.cellsByColumnId[col.id]?.notApplicable
      );
      if (!hasVisiblePublished) return;

      const own = classGradebooks.find((b) => b.courseId === course.id);
      const model = buildStudentReportCardModel({
        course: courseForClass(course, classGradebooks, own?.sectionId),
        row: ownRow,
        columns: ledger.columns,
        audience: 'student',
      });

      setBusyCourseId(course.id);
      setActiveJob({
        course,
        row: ownRow,
        model,
        generatedAt: new Date(),
      });
    },
    [currentStudent.id, isStudentRole, classGradebooks]
  );

  useEffect(() => {
    if (!activeJob || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    let cleaned = false;
    let printInvoked = false;
    let raf1: number | null = null;
    let raf2: number | null = null;
    let focusTimer: number | null = null;

    document.body.setAttribute('data-report-card-open', 'true');

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      document.body.removeAttribute('data-report-card-open');
      setBusyCourseId(null);
      setActiveJob(null);
    };

    cleanupRef.current = cleanup;

    const handleAfterPrint = () => {
      cleanup();
    };

    const handleWindowFocus = () => {
      if (!printInvoked) return;
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        cleanup();
      }, 200);
    };

    const mediaQueryList =
      typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
    const handleMediaChange = (event: MediaQueryListEvent) => {
      if (printInvoked && !event.matches) {
        cleanup();
      }
    };

    window.addEventListener('afterprint', handleAfterPrint);
    window.addEventListener('focus', handleWindowFocus);
    if (mediaQueryList) {
      if (typeof mediaQueryList.addEventListener === 'function') {
        mediaQueryList.addEventListener('change', handleMediaChange);
      } else if (typeof mediaQueryList.addListener === 'function') {
        mediaQueryList.addListener(handleMediaChange);
      }
    }

    // Wait two animation frames so the portaled print sheet commits and lays out before printing.
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cleaned) return;
        printInvoked = true;
        try {
          window.print();
        } catch {
          cleanup();
        }
      });
    });

    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      window.removeEventListener('focus', handleWindowFocus);
      if (mediaQueryList) {
        if (typeof mediaQueryList.removeEventListener === 'function') {
          mediaQueryList.removeEventListener('change', handleMediaChange);
        } else if (typeof mediaQueryList.removeListener === 'function') {
          mediaQueryList.removeListener(handleMediaChange);
        }
      }
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      document.body.removeAttribute('data-report-card-open');
      cleanupRef.current = null;
    };
  }, [activeJob]);

  const printSheetPortal = activeJob ? (
    <StudentReportCardPrintSheet
      course={activeJob.course}
      row={activeJob.row}
      model={activeJob.model}
      generatedAt={activeJob.generatedAt}
      audience="student"
    />
  ) : null;

  return {
    isStudentRole,
    busyCourseId,
    getPrintAvailability,
    triggerPrint,
    printSheetPortal,
  };
}
