import React, { useEffect, useMemo } from 'react';
import { Maximize2, Sparkles, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useI18n } from '../i18n';
import { StudentPracticeView } from './StudentPracticeViewLazy';
import { AnimatedDrawer } from './motion';

/**
 * Student-only quick assistant drawer.
 * Lecturers now use the dedicated full-page AI Studio (`/asisten`).
 */
export const AssistantDrawer: React.FC = () => {
  const {
    role,
    courses,
    assistantOpen,
    setAssistantOpen,
    assistantContextSeed,
    clearAssistantContextSeed,
    navigate,
  } = useLMS();
  const { locale, t } = useI18n();
  const isEn = locale === 'en';

  const studentAssistantEnabled = useMemo(
    () =>
      courses.some(
        (c) =>
          c.studentAILimits?.enabled &&
          (c.studentAILimits.allowedFeatures ?? ['assistant', 'practice']).includes('assistant')
      ),
    [courses]
  );

  const isOpen = assistantOpen && role === 'mahasiswa' && studentAssistantEnabled;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAssistantOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setAssistantOpen]);

  return (
    <AnimatedDrawer
      open={isOpen}
      side="right"
      onClose={() => setAssistantOpen(false)}
      ariaLabel={t('assistant.drawer.studentLabel')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="w-full max-w-2xl h-full bg-[var(--bg-canvas)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="h-14 px-5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--text-ink)] truncate">
              {t('assistant.drawer.title')}
            </h2>
            <p className="text-[11px] text-[var(--text-ink-3)] truncate">
              {t('assistant.drawer.studentHint')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAssistantOpen(false);
              navigate({ view: 'latihan' });
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isEn ? 'Full Studio' : 'Buka Penuh'}</span>
          </button>
          <button
            type="button"
            onClick={() => setAssistantOpen(false)}
            aria-label={t('assistant.drawer.close')}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {role === 'mahasiswa' ? (
          <StudentPracticeView
            embedded
            initialCourseId={assistantContextSeed?.courseId}
            contextSeed={assistantContextSeed}
            onConsumeContextSeed={clearAssistantContextSeed}
          />
        ) : null}
      </div>
    </AnimatedDrawer>
  );
};
