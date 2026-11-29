import { useEffect, useState } from 'react';
import { api } from '../../data/api';
import type { StudentSectionMap } from '../../shared/gradebookClassView';

/**
 * Loads each enrolled student's class in one course (lecturer only).
 * Returns an empty map until loaded, when disabled, or when the request fails.
 */
export function useStudentClasses(courseId: string, enabled: boolean): StudentSectionMap {
  const [map, setMap] = useState<StudentSectionMap>(new Map());

  useEffect(() => {
    setMap(new Map());
    if (!enabled) return;
    let cancelled = false;
    void api.courses.listStudents(courseId).then((res) => {
      if (cancelled || !res.ok) return;
      setMap(
        new Map(
          res.data.students.map((stu) => [
            stu.id,
            { sectionId: stu.sectionId ?? null, sectionName: stu.sectionName ?? null },
          ])
        )
      );
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, enabled]);

  return map;
}
