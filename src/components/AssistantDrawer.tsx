import React, { useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { AIStudioView } from './AIStudioView';

export const AssistantDrawer: React.FC = () => {
  const { role, assistantOpen, setAssistantOpen } = useLMS();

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

  if (role !== 'dosen' || !assistantOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-[var(--scrim)] backdrop-blur-xs"
        onClick={() => setAssistantOpen(false)}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Asisten AI Dosen"
        className="relative z-10 w-full max-w-2xl h-full bg-[var(--bg-canvas)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="h-14 px-5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--text-ink)] truncate">Asisten</h2>
              <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                Semua hasil dibuat sebagai draf sampai Anda setujui
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAssistantOpen(false)}
            aria-label="Tutup panel Asisten"
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <AIStudioView embedded />
        </div>
      </aside>
    </div>
  );
};
