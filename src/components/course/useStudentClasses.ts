import { useEffect, useState } from 'react';
import { api } from '../../data/api';
import type { StudentSectionMap } from '../../shared/gradebookClassView';

export type StudentClassesStatus = 'idle' | 'loading' | 'ok' | 'error';

/**
 * Loads each enrolled student's class in one course (lecturer only).
 * `status` tells "still loading" and "failed" apart from "really no students",
 * and `map` holds exactly the students enrolled in the course once status is 'ok'.
 */
export function useStudentClassesState(
  courseId: string,
  enabled: boolean
): { map: StudentSectionMap; status: StudentClassesStatus } {
  const [state, setState] = useState<{ map: StudentSectionMap; status: StudentClassesStatus }>({
    map: new Map(),
    status: enabled ? 'loading' : 'idle',
  });

  useEffect(() => {
    if (!enabled) {
      setState({ map: new Map(), status: 'idle' });
      return;
    }
    setState({ map: new Map(), status: 'loading' });
    let cancelled = false;
    void api.courses.listStudents(courseId).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setState({ map: new Map(), status: 'error' });
        return;
      }
      setState({
        map: new Map(
          res.data.students.map((stu) => [
            stu.id,
            { sectionId: stu.sectionId ?? null, sectionName: stu.sectionName ?? null },
          ])
        ),
        status: 'ok',
      });
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, enabled]);

  return state;
}

/**
 * Loads each enrolled student's class in one course (lecturer only).
 * Returns an empty map until loaded, when disabled, or when the request fails.
 */
export function useStudentClasses(courseId: string, enabled: boolean): StudentSectionMap {
  return useStudentClassesState(courseId, enabled).map;
}
