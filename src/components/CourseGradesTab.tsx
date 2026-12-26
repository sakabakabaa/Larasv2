import React, { useEffect, useMemo } from 'react';
import type { CourseSectionsListing } from '../data/api/types';
import { useLMS } from '../context/LMSContext';
import { Course } from '../types/lms';
import { buildCourseGradebook, courseForClass } from '../shared/gradebook';
import { useT } from '../i18n';
import { DesktopOnlyGate } from './workspace';
import { PenilaianWorkspace } from './penilaian';
import { GradebookStudentView } from './gradebook/GradebookStudentView';

export const CourseGradesTab: React.FC<{ course: Course; knownSections?: CourseSectionsListing }> = ({
  course,
  knownSections,
}) => {
  const {
    role,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    classGradebooks,
    students,
    currentStudent,
    studentSectionsByCourse,
    markNotificationTargetSeen,
    navigate,
  } = useLMS();
  const t = useT();

  useEffect(() => {
    if (role !== 'mahasiswa') return;
    void markNotificationTargetSeen('gradebook_published', course.id);
  }, [role, course.id, markNotificationTargetSeen]);

  const studentLedger = useMemo(() => {
    if (role !== 'mahasiswa') return null;
    const sectionMap = studentSectionsByCourse[course.id] ?? {};
    const baseList = students.some((s) => s.id === currentStudent.id)
      ? students
      : [currentStudent];
    const studentList = baseList.map((s) => {
      const assigned = sectionMap[s.id];
      return assigned
        ? { ...s, sectionId: assigned.sectionId, sectionName: assigned.sectionName }
        : s;
    });
    return buildCourseGradebook({
      course,
      students: studentList,
      assignments,
      submissions,
      liveSessions,
      attendance,
      persistedColumns: gradebookColumns,
      persistedEntries: gradebookEntries,
      classGradebooks,
      viewerRole: 'mahasiswa',
      viewerStudentId: currentStudent.id,
    });
  }, [
    role,
    course,
    students,
    currentStudent,
    studentSectionsByCourse,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    classGradebooks,
  ]);

  const courseAssignments = useMemo(
    () => assignments.filter((a) => a.courseId === course.id),
    [assignments, course.id]
  );

  const studentSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) => s.courseId === course.id && s.studentId === currentStudent.id
      ),
    [submissions, course.id, currentStudent.id]
  );

  const courseLiveSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === course.id),
    [liveSessions, course.id]
  );

  const courseAttendance = useMemo(
    () => attendance.filter((a) => a.courseId === course.id),
    [attendance, course.id]
  );

  if (role === 'mahasiswa') {
    if (!studentLedger) return null;
    return (
      <GradebookStudentView
        course={courseForClass(course, classGradebooks, classGradebooks.find((b) => b.courseId === course.id)?.sectionId)}
        ledger={studentLedger}
        assignments={courseAssignments}
        submissions={studentSubmissions}
        liveSessions={courseLiveSessions}
        attendance={courseAttendance}
        studentId={currentStudent.id}
        onOpenAssignment={(assignmentId) =>
          navigate({ view: 'assignment', courseId: course.id, assignmentId })
        }
        onOpenLiveSession={(sessionId) =>
          navigate({ view: 'live_class', courseId: course.id, sessionId })
        }
      />
    );
  }

  if (role !== 'dosen' && role !== 'admin') {
    return null;
  }

  return (
    <DesktopOnlyGate
      name={t('workspace.desktopOnly.namePenilaian')}
      backFallback={{ view: 'course', courseId: course.id, tab: 'materi' }}
    >
      <PenilaianWorkspace embeddedCourseId={course.id} knownSections={knownSections} />
    </DesktopOnlyGate>
  );
};
