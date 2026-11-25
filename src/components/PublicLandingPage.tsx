import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Globe, MessageSquare, ShieldCheck, Sparkles } from 'lucide-react';
import { useLMS } from '../context/LMSContext';

export const PublicLandingPage: React.FC = () => {
  const { navigate } = useLMS();
  const [healthOk, setHealthOk] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setHealthOk(d.status === 'ok'))
      .catch(() => setHealthOk(false));
  }, []);

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#111827] flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <button
            onClick={() => navigate({ view: 'landing' })}
            className="font-display text-lg font-bold tracking-tight text-gray-900 whitespace-nowrap shrink-0"
          >
            Alder
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-gray-600">
            <a href="#roles" className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0">
              Roles
            </a>
            <a href="#live-class" className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0">
              Live Class
            </a>
            <a href="#assessment" className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0">
              Grading & AI
            </a>
            <button
              onClick={() => navigate({ view: 'login' })}
              className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0"
            >
              Guest Support
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => navigate({ view: 'login' })}
              className="px-4 py-2 text-sm font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-sm font-medium text-indigo-700">
              University Learning Workspace · Ganjil 2026/2027
            </p>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-gray-900 leading-[1.12]">
              Calm teaching, bilingual live classes, and human-reviewed AI.
            </h1>
            <p className="text-base text-gray-600 leading-relaxed max-w-xl">
              Alder brings lecturers (Dosen) and students (Mahasiswa) together across RPS lesson
              plans, interactive live sessions, paper-to-digital grading, course file libraries,
              and transparent analytics.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={() => navigate({ view: 'login' })}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Open Sign-In Portal</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => navigate({ view: 'login' })}
                className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <MessageSquare className="w-4 h-4 text-gray-500" />
                <span>Need NIM help? Contact Support</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-gray-200 bg-white">
              <img
                src="/src/assets/images/course_microeconomics_1795599370256.jpg"
                alt="Modern university stone colonnade bathed in calm daylight"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* Role Overview */}
        <section id="roles" className="border-t border-gray-200 bg-white">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 space-y-8">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight text-gray-900">
                Built around three clear roles
              </h2>
              <p className="text-sm text-gray-600">
                Every workflow maps cleanly to how university courses run week to week.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-6 bg-[#F8F9FA] border border-gray-200 rounded-xl space-y-2.5">
                <BookOpen className="w-5 h-5 text-indigo-700" />
                <h3 className="text-base font-semibold text-gray-900">Dosen (Lecturer)</h3>
                <p className="text-sm text-gray-600 leading-relaxed">
                  Manage RPS linked to CPL/CPMK, bulk-activate up to 200 students by NIM, build
                  15-element live classes, grade with AI drafts and inline annotations, and review
                  course analytics.
                </p>
              </div>
              <div className="p-6 bg-[#F8F9FA] border border-gray-200 rounded-xl space-y-2.5">
                <Globe className="w-5 h-5 text-indigo-700" />
                <h3 className="text-base font-semibold text-gray-900">Mahasiswa (Student)</h3>
                <p className="text-sm text-gray-600 leading-relaxed">
                  Identified by NIM. Check in to live sessions with autosaved answers and bilingual
                  instructions (your language + German), submit typed/file/audio work, and practice
                  with speaking and quiz drills.
                </p>
              </div>
              <div className="p-6 bg-[#F8F9FA] border border-gray-200 rounded-xl space-y-2.5">
                <ShieldCheck className="w-5 h-5 text-indigo-700" />
                <h3 className="text-base font-semibold text-gray-900">Tamu (Guest)</h3>
                <p className="text-sm text-gray-600 leading-relaxed">
                  Not logged in? Reach faculty support right from the login page with your NIM—with
                  built-in privacy protection so unrecognized NIMs never leak enrollment status.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Live Class & Human-in-the-loop AI */}
        <section id="live-class" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 grid grid-cols-1 md:grid-cols-2 gap-10">
          <div className="space-y-3">
            <h2 className="text-xl font-bold text-gray-900">Visual Live Class & Activity Builder</h2>
            <p className="text-sm text-gray-600 leading-relaxed">
              Design interactive classes directly on the student canvas—from multiple choice,
              gap-fill, sorting, and pairing to passages, audio/video, and reflections. Pre-publish
              checks catch missing alt text or answer keys before class starts.
            </p>
            <ul className="space-y-2 text-sm text-gray-700 pt-1">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Autosave and offline recovery across tabs
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Per-element German translation toggle
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Read-only &ldquo;View as Student&rdquo; live monitoring
              </li>
            </ul>
          </div>

          <div id="assessment" className="space-y-3">
            <h2 className="text-xl font-bold text-gray-900">Human-Approved AI & Staged Grading</h2>
            <p className="text-sm text-gray-600 leading-relaxed">
              Every AI draft—whether an RPS outline, assignment rubric, grading evaluation, or
              student study hint—stays clearly marked as a draft until a lecturer approves and
              publishes it.
            </p>
            <ul className="space-y-2 text-sm text-gray-700 pt-1">
              <li className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                Stale draft alerts when students upload a newer revision
              </li>
              <li className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                Bulk paper scan upload with text extraction and NIM matching
              </li>
              <li className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                Complete audit trail for roster, grade overrides, and AI tools
              </li>
            </ul>
          </div>
        </section>
      </main>

      {/* Quiet Footer with platform endpoints */}
      <footer className="border-t border-gray-200 bg-white">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-gray-500">
          <span>Alder University Learning Management System</span>
          <div className="flex items-center gap-4">
            <a href="/api/health" target="_blank" rel="noreferrer" className="hover:text-gray-900">
              Health ({healthOk ? 'OK' : 'Check'})
            </a>
            <a href="/robots.txt" target="_blank" rel="noreferrer" className="hover:text-gray-900">
              robots.txt
            </a>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-gray-900">
              sitemap.xml
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
