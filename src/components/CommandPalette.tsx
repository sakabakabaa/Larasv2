import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ClipboardList, Radio, Search, Users, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';

interface SearchResult {
  id: string;
  label: string;
  meta: string;
  kind: 'Course' | 'Live Class' | 'Tugas' | 'Lesson' | 'Student';
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    role,
    searchOpen,
    setSearchOpen,
    courses,
    lessons,
    assignments,
    liveSessions,
    students,
    navigate,
  } = useLMS();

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

    for (const c of courses) {
      if (!q || `${c.code} ${c.title} ${c.semester}`.toLowerCase().includes(q)) {
        out.push({
          id: `c-${c.id}`,
          label: `${c.code} · ${c.title}`,
          meta: `${c.semester} · ${c.scheduleLabel}`,
          kind: 'Course',
          onSelect: () => navigate({ view: 'course', courseId: c.id, tab: 'overview' }),
        });
      }
    }

    for (const ls of liveSessions) {
      if (!q || ls.title.toLowerCase().includes(q)) {
        out.push({
          id: `ls-${ls.id}`,
          label: ls.title,
          meta: `${ls.scheduledDate} · ${ls.startTime} (${ls.status})`,
          kind: 'Live Class',
          onSelect: () => navigate({ view: 'live_class', courseId: ls.courseId, sessionId: ls.id }),
        });
      }
    }

    for (const a of assignments) {
      if (!q || `${a.title} ${a.category}`.toLowerCase().includes(q)) {
        out.push({
          id: `a-${a.id}`,
          label: a.title,
          meta: `${a.category} · Due ${a.dueDate} · ${a.points} pts`,
          kind: 'Tugas',
          onSelect: () => navigate({ view: 'assignment', courseId: a.courseId, assignmentId: a.id }),
        });
      }
    }

    for (const l of lessons) {
      if (!q || `${l.title} ${l.topic}`.toLowerCase().includes(q)) {
        out.push({
          id: `l-${l.id}`,
          label: l.title,
          meta: `Week ${l.week} · ${l.topic}`,
          kind: 'Lesson',
          onSelect: () =>
            navigate({ view: 'course', courseId: l.courseId, tab: 'overview', openLessonId: l.id }),
        });
      }
    }

    if (role === 'dosen') {
      for (const s of students) {
        if (!q || `${s.name} ${s.nim} ${s.email}`.toLowerCase().includes(q)) {
          out.push({
            id: `s-${s.id}`,
            label: `${s.name} (${s.nim})`,
            meta: `${s.major} · Lang: ${s.language.toUpperCase()}`,
            kind: 'Student',
            onSelect: () => navigate({ view: 'course', courseId: courses[0]?.id ?? 'crs-data', tab: 'roster' }),
          });
        }
      }
    }

    return out.slice(0, 12);
  }, [query, courses, liveSessions, assignments, lessons, students, role, navigate]);

  if (!searchOpen) return null;

  const iconFor = (kind: SearchResult['kind']) => {
    if (kind === 'Course') return <BookOpen className="w-4 h-4 text-[var(--brand-text)] shrink-0" />;
    if (kind === 'Live Class') return <Radio className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />;
    if (kind === 'Student') return <Users className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />;
    return <ClipboardList className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
      onClick={() => setSearchOpen(false)}
    >
      <div
        className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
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
            placeholder="Jump to a course, live class, tugas, lesson, or NIM..."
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
            <p className="p-6 text-center text-xs text-[var(--text-ink-3)]">No matching results.</p>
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
                <span className="text-[11px] font-medium text-[var(--text-ink-3)] shrink-0">{r.kind}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
