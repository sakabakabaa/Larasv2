import React, { useMemo } from 'react';
import { ChevronRight, Home } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT, type TKey } from '../i18n';
import { CourseTab, SettingsSection } from '../types/lms';

interface Crumb {
  label: string;
  onClick?: () => void;
  isHome?: boolean;
}

const COURSE_TAB_LABELS: Record<CourseTab, TKey> = {
  materi: 'nav.courseTab.materi',
  tugas: 'nav.courseTab.tugas',
  diskusi: 'nav.courseTab.diskusi',
  mahasiswa: 'nav.courseTab.mahasiswa',
  berkas: 'nav.courseTab.berkas',
  nilai: 'nav.courseTab.nilai',
  audit: 'nav.courseTab.audit',
};

const SETTINGS_SECTION_LABELS: Record<SettingsSection, TKey> = {
  profile: 'breadcrumb.settingsProfile',
  security: 'breadcrumb.settingsSecurity',
  sessions: 'breadcrumb.settingsSessions',
  notifications: 'breadcrumb.settingsNotifications',
};

export const BreadcrumbBar: React.FC = () => {
  const {
    role,
    route,
    navigate,
    getCourseById,
    lessons,
    assignments,
    liveSessions,
  } = useLMS();
  const t = useT();

  const crumbs = useMemo<Crumb[]>(() => {
    if (route.view === 'beranda' || route.view === 'login' || route.view === 'jadwal') {
      return [];
    }

    const list: Crumb[] = [
      {
        label: t('nav.item.beranda'),
        isHome: true,
        onClick: () => navigate({ view: 'beranda' }),
      },
    ];

    switch (route.view) {
      case 'kelas':
        list.push({ label: t('nav.item.kelas') });
        break;

      case 'tugas': {
        const course = route.courseId ? getCourseById(route.courseId) : undefined;
        const assignment = route.assignmentId
          ? assignments.find((a) => a.id === route.assignmentId)
          : undefined;
        const subLabel =
          route.tab === 'perlu_dinilai'
            ? t('nav.item.perluDinilai')
            : route.tab === 'live_class'
            ? t('tugas.tabLiveClass')
            : route.tab === 'nilai'
            ? t('nav.courseTab.nilai')
            : null;

        if (subLabel || course || assignment) {
          list.push({
            label: t('nav.item.tugas'),
            onClick: () => navigate({ view: 'tugas' }),
          });
          if (subLabel) {
            list.push({
              label: subLabel,
              onClick:
                course || assignment
                  ? () => navigate({ view: 'tugas', tab: route.tab })
                  : undefined,
            });
          }
          if (course) {
            list.push({
              label: `${course.code} · ${course.title}`,
              onClick: assignment
                ? () => navigate({ view: 'tugas', tab: route.tab, courseId: course.id })
                : undefined,
            });
          }
          if (assignment) {
            list.push({ label: assignment.title });
          }
        } else {
          list.push({ label: t('nav.item.tugas') });
        }
        break;
      }

      case 'penilaian': {
        const course = route.courseId ? getCourseById(route.courseId) : undefined;
        if (course) {
          list.push({
            label: t('nav.item.penilaian'),
            onClick: () => navigate({ view: 'penilaian' }),
          });
          list.push({ label: `${course.code} · ${course.title}` });
        } else {
          list.push({ label: t('nav.item.penilaian') });
        }
        break;
      }

      case 'berkas':
        list.push({ label: t('nav.item.berkas') });
        break;

      case 'dukungan':
        list.push({ label: t('nav.item.dukungan') });
        break;

      case 'pengguna':
        list.push({ label: t('nav.item.pengguna') });
        break;

      case 'admin_user':
        list.push({
          label: t('nav.item.pengguna'),
          onClick: () => navigate({ view: 'pengguna' }),
        });
        list.push({ label: t('breadcrumb.userProfile') });
        break;

      case 'academic_calendar':
        list.push({ label: t('nav.item.academicCalendar') });
        break;

      case 'ai_providers':
        list.push({ label: t('nav.item.aiProviders') });
        break;

      case 'admin_courses':
        list.push({ label: t('nav.item.adminCourses') });
        break;

      case 'galat':
        if (route.errorId) {
          list.push({
            label: t('nav.item.galat'),
            onClick: () => navigate({ view: 'galat' }),
          });
          list.push({ label: t('breadcrumb.errorDetail') });
        } else {
          list.push({ label: t('nav.item.galat') });
        }
        break;

      case 'asisten':
        list.push({ label: t('nav.item.asisten') });
        break;

      case 'wawasan':
        list.push({
          label: route.tab === 'riset' ? t('breadcrumb.insightsResearch') : t('nav.lecturer.insights'),
        });
        break;

      case 'pemberitahuan':
        list.push({ label: t('nav.item.notifications') });
        break;

      case 'help':
        list.push({ label: t('nav.userMenu.help') });
        break;

      case 'audit':
        list.push({ label: t('nav.item.audit') });
        break;

      case 'settings': {
        const activeSection: SettingsSection = route.section ?? 'profile';
        list.push({
          label: t('nav.item.settings'),
          onClick:
            activeSection !== 'profile'
              ? () => navigate({ view: 'settings', section: 'profile' })
              : undefined,
        });
        list.push({ label: t(SETTINGS_SECTION_LABELS[activeSection]) });
        break;
      }

      case 'latihan': {
        if (route.courseId) {
          const course = getCourseById(route.courseId);
          list.push({
            label: t('nav.item.kelas'),
            onClick: () => navigate({ view: 'kelas' }),
          });
          if (course) {
            list.push({
              label: `${course.code} · ${course.title}`,
              onClick: () =>
                navigate({ view: 'course', courseId: course.id, tab: 'materi' }),
            });
          }
        }
        list.push({ label: t('nav.item.latihan') });
        break;
      }

      case 'course': {
        const course = getCourseById(route.courseId);
        list.push({
          label: t('nav.item.kelas'),
          onClick: () => navigate({ view: 'kelas' }),
        });

        const courseLabel = course ? `${course.code} · ${course.title}` : t('nav.item.kelas');
        list.push({
          label: courseLabel,
          onClick: () =>
            navigate({ view: 'course', courseId: route.courseId, tab: 'materi' }),
        });

        const tabLabel = t(COURSE_TAB_LABELS[route.tab] ?? 'nav.courseTab.materi');
        list.push({ label: tabLabel });
        break;
      }

      case 'lesson': {
        const course = getCourseById(route.courseId);
        const lesson = lessons.find((l) => l.id === route.lessonId);
        list.push({
          label: t('nav.item.kelas'),
          onClick: () => navigate({ view: 'kelas' }),
        });
        list.push({
          label: course ? `${course.code} · ${course.title}` : t('nav.item.kelas'),
          onClick: () => navigate({ view: 'course', courseId: route.courseId, tab: 'materi' }),
        });
        list.push({
          label: t('nav.courseTab.materi'),
          onClick: () => navigate({ view: 'course', courseId: route.courseId, tab: 'materi' }),
        });
        list.push({ label: lesson?.title ?? t('breadcrumb.lesson') });
        break;
      }

      case 'assignment': {
        const course = getCourseById(route.courseId);
        const assignment = assignments.find((a) => a.id === route.assignmentId);
        list.push({
          label: t('nav.item.kelas'),
          onClick: () => navigate({ view: 'kelas' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'materi' }),
          });
        }
        list.push({
          label: t('nav.item.tugas'),
          onClick: () =>
            navigate({ view: 'tugas', courseId: route.courseId }),
        });
        list.push({ label: assignment?.title ?? t('nav.item.tugas') });
        break;
      }

      case 'live_class': {
        const course = getCourseById(route.courseId);
        const session = liveSessions.find((s) => s.id === route.sessionId);
        list.push({
          label: t('nav.item.kelas'),
          onClick: () => navigate({ view: 'kelas' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'materi' }),
          });
        }
        list.push({
          label: t('nav.courseTab.materi'),
          onClick: () =>
            navigate({ view: 'course', courseId: route.courseId, tab: 'materi' }),
        });
        list.push({ label: session?.title ?? t('breadcrumb.liveClass') });
        break;
      }

      case 'live_grading': {
        const course = getCourseById(route.courseId);
        const session = liveSessions.find((s) => s.id === route.sessionId);
        list.push({
          label: t('nav.item.kelas'),
          onClick: () =>
            navigate(role === 'admin' ? { view: 'admin_courses' } : { view: 'kelas' }),
        });
        if (course) {
          list.push({
            label: `${course.code} · ${course.title}`,
            onClick:
              role === 'admin'
                ? undefined
                : () => navigate({ view: 'course', courseId: course.id, tab: 'materi' }),
          });
        }
        list.push({
          label: session?.title ?? t('breadcrumb.liveClass'),
          onClick:
            role === 'admin'
              ? undefined
              : () =>
                  navigate({
                    view: 'live_class',
                    courseId: route.courseId,
                    sessionId: route.sessionId,
                  }),
        });
        list.push({ label: t('breadcrumb.liveGrading') });
        break;
      }

      case 'rps': {
        const course = getCourseById(route.courseId);
        list.push({
          label: t('nav.item.kelas'),
          onClick: () => navigate({ view: 'kelas' }),
        });
        list.push({
          label: course ? `${course.code} · ${course.title}` : t('nav.item.kelas'),
          onClick: () => navigate({ view: 'course', courseId: route.courseId, tab: 'materi' }),
        });
        list.push({ label: t('rps.title') });
        break;
      }

      case 'builder': {
        const course = getCourseById(route.courseId);
        const targetType = route.targetType ?? 'live_class';
        const resolvedId = route.targetId ?? route.sessionId ?? '';

        list.push({
          label: t('nav.item.kelas'),
          onClick: () => navigate({ view: 'kelas' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'materi' }),
          });
        }

        if (targetType === 'lesson') {
          const lesson = lessons.find((l) => l.id === resolvedId);
          list.push({
            label: t('nav.courseTab.materi'),
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'materi' }),
          });
          if (lesson) {
            list.push({ label: lesson.title });
          }
        } else if (targetType === 'assignment') {
          const assignment = assignments.find((a) => a.id === resolvedId);
          list.push({
            label: t('nav.item.tugas'),
            onClick: () =>
              navigate({ view: 'tugas', courseId: route.courseId }),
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
            label: t('nav.courseTab.materi'),
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'materi' }),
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
        list.push({ label: t('breadcrumb.visualBuilder') });
        break;
      }
    }

    return list;
  }, [role, route, navigate, getCourseById, lessons, assignments, liveSessions, t]);

  if (crumbs.length === 0) return null;

  return (
    <div className="px-5 sm:px-8 pt-3 lg:pt-1 pb-1">
      <nav aria-label={t('breadcrumb.aria')} className="w-full max-w-[1600px] mx-auto">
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
