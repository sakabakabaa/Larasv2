import React from 'react';
import { Cpu } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { ForbiddenState } from '../states';
import { AISettingsPanel } from './AISettingsPanel';

export const AdminAiProvidersView: React.FC = () => {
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
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
          {t('adminAi.eyebrow')}
        </p>
        <h1 className="text-2xl font-bold text-[var(--text-ink)] tracking-tight mt-1 flex items-center gap-2">
          <Cpu className="w-6 h-6 text-[var(--brand-text)]" aria-hidden="true" />
          {t('nav.item.aiProviders')}
        </h1>
        <p className="text-xs text-[var(--text-ink-2)] mt-1">
          {t('adminAi.subtitle')}
        </p>
      </header>
      <AISettingsPanel />
    </div>
  );
};
