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
  ringkasan: 'Ringkasan',
  jadwal: 'Jadwal',
  mahasiswa: 'Mahasiswa',
  berkas: 'Berkas',
  nilai: 'Nilai',
  audit: 'Log Aktivitas',
};

const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  profile: 'Profil & Bahasa',
  security: 'Kata Sandi & Keamanan',
  sessions: 'Sesi Aktif',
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
    if (route.view === 'beranda' || route.view === 'login') {
      return [];
    }

    const list: Crumb[] = [
      {
        label: 'Beranda',
        isHome: true,
        onClick: () => navigate({ view: 'beranda' }),
      },
    ];

    switch (route.view) {
      case 'kelas':
        if (route.showCalendar) {
          list.push({
            label: 'Kelas',
            onClick: () => navigate({ view: 'kelas' }),
          });
          list.push({ label: 'Kalender' });
        } else {
          list.push({ label: 'Kelas' });
        }
        break;

      case 'tugas': {
        const course = route.courseId ? getCourseById(route.courseId) : undefined;
        const assignment = route.assignmentId
          ? assignments.find((a) => a.id === route.assignmentId)
          : undefined;
        const subLabel =
          route.tab === 'perlu_dinilai'
            ? 'Perlu dinilai'
            : route.tab === 'nilai'
            ? 'Nilai'
            : null;

        if (subLabel || course || assignment) {
          list.push({
            label: 'Tugas',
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
          list.push({ label: 'Tugas' });
        }
        break;
      }

      case 'berkas':
        list.push({ label: 'Berkas' });
        break;

      case 'dukungan':
        list.push({ label: 'Dukungan' });
        break;

      case 'pengguna':
        list.push({ label: 'Pengguna' });
        break;

      case 'admin_user':
        list.push({
          label: 'Pengguna',
          onClick: () => navigate({ view: 'pengguna' }),
        });
        list.push({ label: 'Profil 360°' });
        break;

      case 'ai_providers':
        list.push({ label: 'AI & Penyedia' });
        break;

      case 'galat':
        if (route.errorId) {
          list.push({
            label: 'Galat',
            onClick: () => navigate({ view: 'galat' }),
          });
          list.push({ label: 'Detail Galat' });
        } else {
          list.push({ label: 'Galat' });
        }
        break;

      case 'wawasan':
        list.push({ label: route.tab === 'riset' ? 'Wawasan · Riset' : 'Wawasan' });
        break;

      case 'help':
        list.push({ label: 'Bantuan' });
        break;

      case 'audit':
        list.push({ label: 'Audit' });
        break;

      case 'settings': {
        const activeSection: SettingsSection = route.section ?? 'profile';
        list.push({
          label: 'Pengaturan',
          onClick:
            activeSection !== 'profile'
              ? () => navigate({ view: 'settings', section: 'profile' })
              : undefined,
        });
        list.push({ label: SETTINGS_SECTION_LABELS[activeSection] });
        break;
      }

      case 'latihan': {
        if (route.courseId) {
          const course = getCourseById(route.courseId);
          list.push({
            label: 'Kelas',
            onClick: () => navigate({ view: 'kelas' }),
          });
          if (course) {
            list.push({
              label: `${course.code} · ${course.title}`,
              onClick: () =>
                navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' }),
            });
          }
        }
        list.push({ label: 'Latihan' });
        break;
      }

      case 'course': {
        const course = getCourseById(route.courseId);
        list.push({
          label: 'Kelas',
          onClick: () => navigate({ view: 'kelas' }),
        });

        const courseLabel = course ? `${course.code} · ${course.title}` : 'Kelas';
        list.push({
          label: courseLabel,
          onClick: () =>
            navigate({ view: 'course', courseId: route.courseId, tab: 'ringkasan' }),
        });

        const tabLabel = COURSE_TAB_LABELS[route.tab] ?? 'Ringkasan';
        if (route.openLessonId) {
          const lesson = lessons.find((l) => l.id === route.openLessonId);
          list.push({
            label: tabLabel,
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'ringkasan' }),
          });
          list.push({ label: lesson?.title ?? 'Materi' });
        } else {
          list.push({ label: tabLabel });
        }
        break;
      }

      case 'assignment': {
        const course = getCourseById(route.courseId);
        const assignment = assignments.find((a) => a.id === route.assignmentId);
        list.push({
          label: 'Kelas',
          onClick: () => navigate({ view: 'kelas' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' }),
          });
        }
        list.push({
          label: 'Tugas',
          onClick: () =>
            navigate({ view: 'tugas', courseId: route.courseId }),
        });
        list.push({ label: assignment?.title ?? 'Tugas' });
        break;
      }

      case 'live_class': {
        const course = getCourseById(route.courseId);
        const session = liveSessions.find((s) => s.id === route.sessionId);
        list.push({
          label: 'Kelas',
          onClick: () => navigate({ view: 'kelas' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' }),
          });
        }
        list.push({
          label: 'Jadwal',
          onClick: () =>
            navigate({ view: 'course', courseId: route.courseId, tab: 'jadwal' }),
        });
        list.push({ label: session?.title ?? 'Kelas Langsung' });
        break;
      }

      case 'builder': {
        const course = getCourseById(route.courseId);
        const targetType = route.targetType ?? 'live_class';
        const resolvedId = route.targetId ?? route.sessionId ?? '';

        list.push({
          label: 'Kelas',
          onClick: () => navigate({ view: 'kelas' }),
        });
        if (course) {
          list.push({
            label: course.code,
            onClick: () =>
              navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' }),
          });
        }

        if (targetType === 'lesson') {
          const lesson = lessons.find((l) => l.id === resolvedId);
          list.push({
            label: 'Ringkasan',
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'ringkasan' }),
          });
          if (lesson) {
            list.push({ label: lesson.title });
          }
        } else if (targetType === 'assignment') {
          const assignment = assignments.find((a) => a.id === resolvedId);
          list.push({
            label: 'Tugas',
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
            label: 'Jadwal',
            onClick: () =>
              navigate({ view: 'course', courseId: route.courseId, tab: 'jadwal' }),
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
