import React from 'react';
import { AlertTriangle, Inbox, Shield } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { ForbiddenState } from '../states';

export const AdminPlaceholderView: React.FC<{
  title: string;
  phaseLabel: string;
  description: string;
}> = ({ title, phaseLabel, description }) => {
  const { role, navigate } = useLMS();
  const t = useT();
  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-6 pb-12 space-y-6">
      <div className="bento-card p-6 sm:p-8 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 text-[var(--semantic-warning)] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
              {phaseLabel}
            </span>
            <h1 className="text-xl font-bold text-[var(--text-ink)] mt-2">{title}</h1>
            <p className="text-xs sm:text-sm text-[var(--text-ink-2)] mt-1 leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => navigate({ view: 'audit' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
          >
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminPlaceholder.openAudit')}
          </button>
          <button
            type="button"
            onClick={() => navigate({ view: 'dukungan' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminPlaceholder.openSupport')}
          </button>
        </div>
      </div>
    </div>
  );
};
