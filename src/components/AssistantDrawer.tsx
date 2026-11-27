import React, { useEffect, useMemo } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';
import { AIStudioView } from './AIStudioView';
import { StudentPracticeView } from './StudentPracticeView';

export const AssistantDrawer: React.FC = () => {
  const { role, courses, assistantOpen, setAssistantOpen } = useLMS();
  const t = useT();

  const studentAssistantEnabled = useMemo(
    () =>
      courses.some(
        (c) =>
          c.studentAILimits?.enabled &&
          (c.studentAILimits.allowedFeatures ?? ['assistant', 'practice']).includes('assistant')
      ),
    [courses]
  );

  useEffect(() => {
    if (!assistantOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAssistantOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [assistantOpen, setAssistantOpen]);

  if (!assistantOpen) return null;
  if (role === 'admin') return null;
  if (role !== 'dosen' && !(role === 'mahasiswa' && studentAssistantEnabled)) return null;

  return (
    <div className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex justify-end">
      <div
        className="fixed inset-0 top-[var(--impersonation-bar-h)] bg-[var(--scrim)] backdrop-blur-xs"
        onClick={() => setAssistantOpen(false)}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={role === 'dosen' ? t('assistant.drawer.lecturerLabel') : t('assistant.drawer.studentLabel')}
        className="relative z-10 w-full max-w-2xl h-full bg-[var(--bg-canvas)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="h-14 px-5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--text-ink)] truncate">{t('assistant.drawer.title')}</h2>
              <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                {role === 'dosen'
                  ? t('assistant.drawer.lecturerHint')
                  : t('assistant.drawer.studentHint')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAssistantOpen(false)}
            aria-label={t('assistant.drawer.close')}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {role === 'dosen' ? (
            <AIStudioView embedded />
          ) : role === 'mahasiswa' ? (
            <StudentPracticeView embedded />
          ) : null}
        </div>
      </aside>
    </div>
  );
};
