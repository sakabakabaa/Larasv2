import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ClipboardList, Radio, Search, Users, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT, type TKey } from '../i18n';
import { AnimatedModal } from './motion';
import { formatCourseTerm } from '../shared/courseOverview';

type SearchKind = 'navigation' | 'course' | 'liveClass' | 'assignment' | 'lesson' | 'student';

const KIND_LABEL_KEYS: Record<SearchKind, TKey> = {
  navigation: 'palette.kind.navigation',
  course: 'palette.kind.course',
  liveClass: 'palette.kind.liveClass',
  assignment: 'palette.kind.assignment',
  lesson: 'palette.kind.lesson',
  student: 'palette.kind.student',
};

interface SearchResult {
  id: string;
  label: string;
  meta: string;
  kind: SearchKind;
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    role,
    searchOpen,
    setSearchOpen,
    setAssistantOpen,
    courses,
    academicTerms,
    lessons,
    assignments,
    liveSessions,
    students,
    navigate,
  } = useLMS();
  const t = useT();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(!searchOpen);
      } else if (e.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, setSearchOpen]);

  useEffect(() => {
    if (searchOpen) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [searchOpen]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    const out: SearchResult[] = [];

    const navShortcuts: { id: string; label: string; meta: string; onSelect: () => void }[] =
      role === 'admin'
        ? [
            { id: 'nav-beranda', label: t('nav.item.beranda'), meta: t('palette.meta.adminHome'), onSelect: () => navigate({ view: 'beranda' }) },
            { id: 'nav-dukungan', label: t('nav.item.dukungan'), meta: t('palette.meta.support'), onSelect: () => navigate({ view: 'dukungan' }) },
            { id: 'nav-pengguna', label: t('nav.item.pengguna'), meta: t('palette.meta.users'), onSelect: () => navigate({ view: 'pengguna' }) },
            { id: 'nav-admin-courses', label: t('nav.item.adminCourses'), meta: t('palette.meta.adminCourses'), onSelect: () => navigate({ view: 'admin_courses' }) },
            { id: 'nav-ai-providers', label: t('nav.item.aiProviders'), meta: t('palette.meta.aiProviders'), onSelect: () => navigate({ view: 'ai_providers' }) },
            { id: 'nav-audit', label: t('nav.item.audit'), meta: t('palette.meta.audit'), onSelect: () => navigate({ view: 'audit' }) },
            { id: 'nav-galat', label: t('nav.item.galat'), meta: t('palette.meta.errors'), onSelect: () => navigate({ view: 'galat' }) },
            { id: 'nav-settings', label: t('nav.item.settings'), meta: t('palette.meta.settings'), onSelect: () => navigate({ view: 'settings' }) },
          ]
        : role === 'dosen'
        ? [
            { id: 'nav-beranda', label: t('nav.item.beranda'), meta: t('palette.meta.homeToday'), onSelect: () => navigate({ view: 'beranda' }) },
            { id: 'nav-kelas', label: t('nav.item.kelas'), meta: t('palette.meta.courses'), onSelect: () => navigate({ view: 'kelas' }) },
            { id: 'nav-kalender', label: t('palette.item.calendar'), meta: t('palette.meta.calendarAll'), onSelect: () => navigate({ view: 'jadwal' }) },
            { id: 'nav-tugas', label: t('nav.item.tugas'), meta: t('palette.meta.assignmentsAll'), onSelect: () => navigate({ view: 'tugas' }) },
            { id: 'nav-penilaian', label: t('nav.item.penilaian'), meta: t('palette.meta.penilaian'), onSelect: () => navigate({ view: 'penilaian' }) },
            { id: 'nav-nilai', label: t('nav.item.perluDinilai'), meta: t('palette.meta.needsGrading'), onSelect: () => navigate({ view: 'tugas', tab: 'perlu_dinilai' }) },
            { id: 'nav-live-grading', label: t('palette.item.liveClassGrading'), meta: t('palette.meta.liveClassGrading'), onSelect: () => navigate({ view: 'tugas', tab: 'live_class' }) },
            { id: 'nav-berkas', label: t('nav.item.berkas'), meta: t('palette.meta.files'), onSelect: () => navigate({ view: 'berkas' }) },
            { id: 'nav-asisten', label: t('palette.item.assistant'), meta: t('palette.meta.assistant'), onSelect: () => navigate({ view: 'asisten' }) },
            { id: 'nav-wawasan', label: t('palette.item.insights'), meta: t('palette.meta.insights'), onSelect: () => navigate({ view: 'wawasan' }) },
          ]
        : [
            { id: 'nav-beranda', label: t('nav.item.beranda'), meta: t('palette.meta.homeToday'), onSelect: () => navigate({ view: 'beranda' }) },
            { id: 'nav-kelas', label: t('nav.item.kelas'), meta: t('palette.meta.courses'), onSelect: () => navigate({ view: 'kelas' }) },
            { id: 'nav-kalender', label: t('palette.item.calendar'), meta: t('palette.meta.calendarAll'), onSelect: () => navigate({ view: 'jadwal' }) },
            { id: 'nav-tugas', label: t('nav.item.tugas'), meta: t('palette.meta.assignmentsAll'), onSelect: () => navigate({ view: 'tugas' }) },
            { id: 'nav-latihan', label: t('nav.item.latihan'), meta: t('palette.meta.practice'), onSelect: () => navigate({ view: 'latihan' }) },
            { id: 'nav-berkas', label: t('nav.item.berkas'), meta: t('palette.meta.files'), onSelect: () => navigate({ view: 'berkas' }) },
            { id: 'nav-nilaisaya', label: t('palette.item.gradeSummary'), meta: t('palette.meta.gradeSummary'), onSelect: () => navigate({ view: 'tugas', tab: 'nilai' }) },
            { id: 'nav-pemberitahuan', label: t('nav.item.notifications'), meta: t('palette.meta.notifications'), onSelect: () => navigate({ view: 'pemberitahuan' }) },
          ];

    for (const item of navShortcuts) {
      if (!q || `${item.label} ${item.meta}`.toLowerCase().includes(q)) {
        out.push({
          id: item.id,
          label: item.label,
          meta: item.meta,
          kind: 'navigation',
          onSelect: item.onSelect,
        });
      }
    }

    if (role !== 'admin') {
      for (const c of courses) {
        const termLabel = formatCourseTerm(c, academicTerms);
        if (!q || `${c.code} ${c.title} ${termLabel}`.toLowerCase().includes(q)) {
          out.push({
            id: `c-${c.id}`,
            label: `${c.code} · ${c.title}`,
            meta: `${termLabel} · ${c.scheduleLabel}`,
            kind: 'course',
            onSelect: () => navigate({ view: 'course', courseId: c.id, tab: 'materi' }),
          });
        }
      }

      for (const ls of liveSessions) {
        if (!q || ls.title.toLowerCase().includes(q)) {
          out.push({
            id: `ls-${ls.id}`,
            label: ls.title,
            meta: `${ls.scheduledDate} · ${ls.startTime} (${ls.status})`,
            kind: 'liveClass',
            onSelect: () => navigate({ view: 'live_class', courseId: ls.courseId, sessionId: ls.id }),
          });
        }
        if (role === 'dosen') {
          const gradeLabel = t('palette.item.gradeLiveSession', { title: ls.title });
          const gradeMeta = t('palette.meta.gradeLiveSession', { date: ls.scheduledDate });
          if (
            !q ||
            `${ls.title} ${gradeLabel} ${gradeMeta} penilaian nilai live`.toLowerCase().includes(q)
          ) {
            out.push({
              id: `ls-grade-${ls.id}`,
              label: gradeLabel,
              meta: gradeMeta,
              kind: 'liveClass',
              onSelect: () =>
                navigate({ view: 'live_grading', courseId: ls.courseId, sessionId: ls.id }),
            });
          }
        }
      }

      for (const a of assignments) {
        if (!q || `${a.title} ${a.category}`.toLowerCase().includes(q)) {
          out.push({
            id: `a-${a.id}`,
            label: a.title,
            meta: t('palette.meta.assignment', { category: a.category, dueDate: a.dueDate, points: a.points }),
            kind: 'assignment',
            onSelect: () => navigate({ view: 'assignment', courseId: a.courseId, assignmentId: a.id }),
          });
        }
      }

      for (const l of lessons) {
        if (!q || `${l.title} ${l.topic}`.toLowerCase().includes(q)) {
          out.push({
            id: `l-${l.id}`,
            label: l.title,
            meta: t('palette.meta.lesson', { week: l.week, topic: l.topic }),
            kind: 'lesson',
            onSelect: () =>
              navigate({ view: 'lesson', courseId: l.courseId, lessonId: l.id }),
          });
        }
      }

      if (role === 'dosen') {
        for (const s of students) {
          if (!q || `${s.name} ${s.nim} ${s.email}`.toLowerCase().includes(q)) {
            out.push({
              id: `s-${s.id}`,
              label: `${s.name} (${s.nim})`,
              meta: t('palette.meta.student', { major: s.major, language: s.language.toUpperCase() }),
              kind: 'student',
              onSelect: () => navigate({ view: 'course', courseId: courses[0]?.id ?? 'crs-data', tab: 'mahasiswa' }),
            });
          }
        }
      }
    }

    return out.slice(0, 12);
  }, [query, courses, liveSessions, assignments, lessons, students, role, navigate, setAssistantOpen, t]);

  const iconFor = (kind: SearchKind) => {
    if (kind === 'course' || kind === 'navigation') return <BookOpen className="w-4 h-4 text-[var(--brand-text)] shrink-0" />;
    if (kind === 'liveClass') return <Radio className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />;
    if (kind === 'student') return <Users className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />;
    return <ClipboardList className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />;
  };

  return (
    <AnimatedModal
      open={searchOpen}
      onBackdropClick={() => setSearchOpen(false)}
      ariaLabel={role === 'admin' ? t('palette.placeholderAdmin') : t('palette.placeholder')}
      scrimClassName="bg-[var(--scrim-strong)] backdrop-blur-xs"
      containerClassName="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-start justify-center pt-[12vh] px-4"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden"
    >
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center gap-3">
          <Search className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && results[selectedIdx]) {
                e.preventDefault();
                results[selectedIdx].onSelect();
                setSearchOpen(false);
              }
            }}
            placeholder={role === 'admin' ? t('palette.placeholderAdmin') : t('palette.placeholder')}
            className="flex-1 text-sm bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="p-1 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {results.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--text-ink-3)]">{t('palette.empty')}</p>
          ) : (
            results.map((r, idx) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  r.onSelect();
                  setSearchOpen(false);
                }}
                className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                  idx === selectedIdx ? 'bg-[var(--brand-tint-soft)]' : 'hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {iconFor(r.kind)}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-ink)] truncate">{r.label}</p>
                    <p className="text-xs text-[var(--text-ink-3)] truncate">{r.meta}</p>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-[var(--text-ink-3)] shrink-0">{t(KIND_LABEL_KEYS[r.kind])}</span>
              </button>
            ))
          )}
        </div>
    </AnimatedModal>
  );
};
