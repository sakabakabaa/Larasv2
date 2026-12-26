import { useRef, useState } from 'react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { defaultAssignmentDueDate } from '../../shared/assignmentBuilder';
import type { Course } from '../../types/lms';
import { DESKTOP_ONLY_MIN_WIDTH } from '../workspace/DesktopOnlyGate';
import { useWorkspaceMinWidth } from '../workspace/tokens';

/** Creates a draft task and opens it in the builder (tablet or computer only). */
export function useCreateTaskDraft(course: Course | undefined) {
  const { assignments, addAssignment, navigate, pushToast } = useLMS();
  const t = useT();
  const builderFits = useWorkspaceMinWidth(DESKTOP_ONLY_MIN_WIDTH);
  const busy = useRef(false);
  const [creating, setCreating] = useState(false);

  const createTaskDraft = async () => {
    if (!course || busy.current) return;
    if (!builderFits) {
      pushToast(t('courseAsg.createDesktopOnly'), 'info');
      return;
    }
    busy.current = true;
    setCreating(true);
    try {
      const n = assignments.filter((a) => a.courseId === course.id).length + 1;
      const created = await addAssignment(course.id, {
        title: t('courseAsg.untitledDraftTitle', { n }),
        category: 'Assignments',
        dueDate: defaultAssignmentDueDate(),
        dueTime: '23:59',
        points: 100,
        allowedAttempts: 2,
        published: false,
        brief: '',
        instructions: [],
        criteria: [],
        elements: [],
      });
      if (!created) return;
      navigate({ view: 'builder', courseId: course.id, targetType: 'assignment', targetId: created.id });
    } finally {
      busy.current = false;
      setCreating(false);
    }
  };

  return { createTaskDraft, creating };
}
