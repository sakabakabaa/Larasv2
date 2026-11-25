import React, { useMemo } from 'react';
import { ChevronRight, Home } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { CourseTab, SettingsSection } from '../types/lms';

interface Crumb {
  label: string;
  onClick?: () => void;
  isHome?: boolean;
}

const COURSE_TAB_LABELS: Record<CourseTab, string> = {
  overview: 'Lessons',
  live: 'Live',
  assignments: 'Assignments',
  grades: 'Grades',
  files: 'Files',
  qa: 'Q&A',
  roster: 'People',
};

const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  profile: 'Profile & Language',
  security: 'Password & Security',
  sessions: 'Active Session',
};

export const BreadcrumbBar: React.FC = () => {
  const {
    route,
    navigate,
    getCourseById,
    lessons,
    assignments,
    liveSessions,
  } = useLMS();

  const crumbs = useMemo<Crumb[]>(() => {
    if (route.view === 'home' || route.view === 'login') {
      return [];
    }

    const list: Crumb[] = [
      {
        label: 'Dashboard',
        isHome: true,
        onClick: () => navigate({ view: 'home' }),
      },
    ];

    switch (route.view) {
      case 'courses':
        list.push({ label: 'Courses' });
        break;

      case 'calendar':
        list.push({ label: 'Calendar' });
        break;

      case 'grades':
        list.push({ label: 'Grades' });
        break;

      case 'files':
        list.push({ label: 'Files' });
        break;

      case 'ai_hub':
        list.push({ label: 'AI Helper' });
        break;

      case 'analytics':
        list.push({ label: 'Analytics' });
        break;

      case 'support':
        list.push({ label: 'Support' });
        break;

      case 'help':
        list.push({ label: 'Help' });
        break;

      case 'audit':
        list.push({ label: 'Activity Log' });
        break;

      case 'settings': {
        const activeSection: SettingsSection = route.section ?? 'profile';
        list.push({
          label: 'Settings',
          onClick:
            activeSection !== 'profile'
              ? () => navigate({ view: 'settings', section: 'profile' })
              : undefined,
        });
        list.push({ label: SETTINGS_SECTION_LABELS[activeSection] });
        break;
      }

      case 'practice': {
        if (route.courseId) {
          const course = getCourseById(route.courseId);
          list.push({
            label: 'Courses',
            onClick: () => navigate({ view: 'courses' }),
          });
          if (course) {
            list.push({
              label: `${course.code} · ${course.title}`,
              onClick: () =>
                navigate({ view: 'course', courseId: course.id, tab: 'overview' }),
            });
          }
        }
        list.push({ label: 'AI Helper' });
        break;
      }

      case 'course': {
        const course = getCourseById(route.courseId);
        list.push({
          label: 'Courses',
          onClick: () => navigate({ view: 'courses' }),
        });

        const courseLabel = course ? `${course.code} · ${course.title}` : 'Course';
        list.push({
          label: courseLabel,
          onClick: () =>
            navigate({ view: 'course', courseId: route.courseId, tab: 'overview' }),
        });

        const tabLabel = COURSE_TAB_LABELS[route.tab] ?? 'Lessons';
        if (route.openLessonId) {
          const lesson = lessons.find((l) => l.id === route.openLessonId);
          list.push({
            label: tabLabel,
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'overview' }),
          });
          list.push({ label: lesson?.title ?? 'Lesson' });
        } else {
          list.push({ label: tabLabel });
        }
        break;
      }

      case 'assignment': {
        const course = getCourseById(route.courseId);
        const assignment = assignments.find((a) => a.id === route.assignmentId);
        list.push({
          label: 'Courses',
          onClick: () => navigate({ view: 'courses' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'overview' }),
          });
        }
        list.push({
          label: 'Assignments',
          onClick: () =>
            navigate({ view: 'course', courseId: route.courseId, tab: 'assignments' }),
        });
        list.push({ label: assignment?.title ?? 'Assignment' });
        break;
      }

      case 'live_class': {
        const course = getCourseById(route.courseId);
        const session = liveSessions.find((s) => s.id === route.sessionId);
        list.push({
          label: 'Courses',
          onClick: () => navigate({ view: 'courses' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'overview' }),
          });
        }
        list.push({
          label: 'Live',
          onClick: () =>
            navigate({ view: 'course', courseId: route.courseId, tab: 'live' }),
        });
        list.push({ label: session?.title ?? 'Live Class' });
        break;
      }

      case 'builder': {
        const course = getCourseById(route.courseId);
        const targetType = route.targetType ?? 'live_class';
        const resolvedId = route.targetId ?? route.sessionId ?? '';

        list.push({
          label: 'Courses',
          onClick: () => navigate({ view: 'courses' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'overview' }),
          });
        }

        if (targetType === 'lesson') {
          const lesson = lessons.find((l) => l.id === resolvedId);
          list.push({
            label: 'Lessons',
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'overview' }),
          });
          if (lesson) {
            list.push({ label: lesson.title });
          }
        } else if (targetType === 'assignment') {
          const assignment = assignments.find((a) => a.id === resolvedId);
          list.push({
            label: 'Assignments',
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'assignments' }),
          });
          if (assignment) {
            list.push({
              label: assignment.title,
              onClick: () =>
                navigate({
                  view: 'assignment',
                  courseId: route.courseId,
                  assignmentId: assignment.id,
                }),
            });
          }
        } else {
          const session = liveSessions.find((s) => s.id === resolvedId);
          list.push({
            label: 'Live',
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'live' }),
          });
          if (session) {
            list.push({
              label: session.title,
              onClick: () =>
                navigate({
                  view: 'live_class',
                  courseId: route.courseId,
                  sessionId: session.id,
                }),
            });
          }
        }
        list.push({ label: 'Visual Builder' });
        break;
      }

      case 'grading': {
        const course = route.courseId ? getCourseById(route.courseId) : undefined;
        const assignment = route.assignmentId
          ? assignments.find((a) => a.id === route.assignmentId)
          : undefined;

        if (course || assignment) {
          list.push({
            label: 'Grading',
            onClick: () => navigate({ view: 'grading' }),
          });
          if (course) {
            list.push({
              label: `${course.code} · ${course.title}`,
              onClick: assignment
                ? () => navigate({ view: 'grading', courseId: course.id })
                : undefined,
            });
          }
          if (assignment) {
            list.push({ label: assignment.title });
          }
        } else {
          list.push({ label: 'Grading' });
        }
        break;
      }
    }

    return list;
  }, [route, navigate, getCourseById, lessons, assignments, liveSessions]);

  if (crumbs.length === 0) return null;

  return (
    <div className="px-5 sm:px-8 pt-3 lg:pt-1 pb-1">
      <nav aria-label="Breadcrumb" className="w-full max-w-[1600px] mx-auto">
        <ol className="flex items-center gap-1 text-[12px] leading-none overflow-x-auto no-scrollbar whitespace-nowrap py-1">
          {crumbs.map((crumb, index) => {
            const isLast = index === crumbs.length - 1;
            return (
              <li
                key={`${crumb.label}-${index}`}
                className="inline-flex items-center gap-1 min-w-0 shrink-0"
              >
                {index > 0 && (
                  <ChevronRight
                    className="w-3.5 h-3.5 text-[var(--text-ink-3)] opacity-60 shrink-0"
                    aria-hidden="true"
                  />
                )}
                {isLast || !crumb.onClick ? (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--text-ink)] max-w-[200px] sm:max-w-[300px] truncate"
                    title={crumb.label}
                  >
                    {crumb.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    title={crumb.label}
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--text-ink-3)] hover:text-[var(--brand-text)] transition-colors rounded-md py-0.5 px-1 -mx-1 max-w-[170px] sm:max-w-[240px] truncate"
                  >
                    {crumb.isHome && (
                      <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{crumb.label}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
};
