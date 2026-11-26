import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ClipboardList, Radio, Search, Users, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';

interface SearchResult {
  id: string;
  label: string;
  meta: string;
  kind: 'Navigasi' | 'Kelas' | 'Kelas Langsung' | 'Tugas' | 'Materi' | 'Mahasiswa';
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    role,
    searchOpen,
    setSearchOpen,
    setAssistantOpen,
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

    const navShortcuts: { id: string; label: string; meta: string; onSelect: () => void }[] =
      role === 'admin'
        ? [
            { id: 'nav-beranda', label: 'Beranda', meta: 'Ringkasan operasional admin', onSelect: () => navigate({ view: 'beranda' }) },
            { id: 'nav-dukungan', label: 'Dukungan', meta: 'Kotak masuk tiket bantuan & reset tamu', onSelect: () => navigate({ view: 'dukungan' }) },
            { id: 'nav-pengguna', label: 'Pengguna', meta: 'Aktivasi roster NIM & direktori akun', onSelect: () => navigate({ view: 'pengguna' }) },
            { id: 'nav-ai-providers', label: 'AI & Penyedia', meta: 'Konfigurasi provider, model, & routing AI', onSelect: () => navigate({ view: 'ai_providers' }) },
            { id: 'nav-audit', label: 'Audit', meta: 'Log audit global seluruh platform', onSelect: () => navigate({ view: 'audit' }) },
            { id: 'nav-galat', label: 'Galat', meta: 'Ringkasan telemetri & galat klien (P4)', onSelect: () => navigate({ view: 'galat' }) },
            { id: 'nav-settings', label: 'Pengaturan', meta: 'Profil, bahasa, & keamanan akun', onSelect: () => navigate({ view: 'settings' }) },
          ]
        : role === 'dosen'
        ? [
            { id: 'nav-beranda', label: 'Beranda', meta: 'Ringkasan hari ini & tugas', onSelect: () => navigate({ view: 'beranda' }) },
            { id: 'nav-kelas', label: 'Kelas', meta: 'Daftar mata kuliah', onSelect: () => navigate({ view: 'kelas' }) },
            { id: 'nav-kalender', label: 'Kalender Jadwal', meta: 'Jadwal gabungan semua kelas', onSelect: () => navigate({ view: 'kelas', showCalendar: true }) },
            { id: 'nav-tugas', label: 'Tugas', meta: 'Daftar tugas lintas kelas', onSelect: () => navigate({ view: 'tugas' }) },
            { id: 'nav-nilai', label: 'Perlu dinilai', meta: 'Antrean koreksi tugas dosen', onSelect: () => navigate({ view: 'tugas', tab: 'perlu_dinilai' }) },
            { id: 'nav-berkas', label: 'Berkas', meta: 'Pustaka materi & dokumen', onSelect: () => navigate({ view: 'berkas' }) },
            { id: 'nav-asisten', label: 'Asisten AI', meta: 'Buka panel Asisten draf RPS & tugas', onSelect: () => setAssistantOpen(true) },
            { id: 'nav-wawasan', label: 'Wawasan (Analitik & Riset)', meta: 'Analitik capaian & ekspor riset', onSelect: () => navigate({ view: 'wawasan' }) },
          ]
        : [
            { id: 'nav-beranda', label: 'Beranda', meta: 'Ringkasan hari ini & tugas', onSelect: () => navigate({ view: 'beranda' }) },
            { id: 'nav-kelas', label: 'Kelas', meta: 'Daftar mata kuliah', onSelect: () => navigate({ view: 'kelas' }) },
            { id: 'nav-kalender', label: 'Kalender Jadwal', meta: 'Jadwal gabungan semua kelas', onSelect: () => navigate({ view: 'kelas', showCalendar: true }) },
            { id: 'nav-tugas', label: 'Tugas', meta: 'Daftar tugas lintas kelas', onSelect: () => navigate({ view: 'tugas' }) },
            { id: 'nav-latihan', label: 'Latihan', meta: 'Latihan mandiri mahasiswa', onSelect: () => navigate({ view: 'latihan' }) },
            { id: 'nav-berkas', label: 'Berkas', meta: 'Pustaka materi & dokumen', onSelect: () => navigate({ view: 'berkas' }) },
            { id: 'nav-nilaisaya', label: 'Ringkasan Nilai', meta: 'Nilai tugas semua kelas', onSelect: () => navigate({ view: 'tugas', tab: 'nilai' }) },
          ];

    for (const item of navShortcuts) {
      if (!q || `${item.label} ${item.meta}`.toLowerCase().includes(q)) {
        out.push({
          id: item.id,
          label: item.label,
          meta: item.meta,
          kind: 'Navigasi',
          onSelect: item.onSelect,
        });
      }
    }

    if (role !== 'admin') {
      for (const c of courses) {
        if (!q || `${c.code} ${c.title} ${c.semester}`.toLowerCase().includes(q)) {
          out.push({
            id: `c-${c.id}`,
            label: `${c.code} · ${c.title}`,
            meta: `${c.semester} · ${c.scheduleLabel}`,
            kind: 'Kelas',
            onSelect: () => navigate({ view: 'course', courseId: c.id, tab: 'ringkasan' }),
          });
        }
      }

      for (const ls of liveSessions) {
        if (!q || ls.title.toLowerCase().includes(q)) {
          out.push({
            id: `ls-${ls.id}`,
            label: ls.title,
            meta: `${ls.scheduledDate} · ${ls.startTime} (${ls.status})`,
            kind: 'Kelas Langsung',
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
            kind: 'Materi',
            onSelect: () =>
              navigate({ view: 'course', courseId: l.courseId, tab: 'ringkasan', openLessonId: l.id }),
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
              kind: 'Mahasiswa',
              onSelect: () => navigate({ view: 'course', courseId: courses[0]?.id ?? 'crs-data', tab: 'mahasiswa' }),
            });
          }
        }
      }
    }

    return out.slice(0, 12);
  }, [query, courses, liveSessions, assignments, lessons, students, role, navigate, setAssistantOpen]);

  if (!searchOpen) return null;

  const iconFor = (kind: SearchResult['kind']) => {
    if (kind === 'Kelas' || kind === 'Navigasi') return <BookOpen className="w-4 h-4 text-[var(--brand-text)] shrink-0" />;
    if (kind === 'Kelas Langsung') return <Radio className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />;
    if (kind === 'Mahasiswa') return <Users className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />;
    return <ClipboardList className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />;
  };

  return (
    <div
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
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
            placeholder={
              role === 'admin'
                ? 'Cari halaman admin: Dukungan, Pengguna, AI, Audit...'
                : 'Jump to a course, live class, tugas, lesson, or NIM...'
            }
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
