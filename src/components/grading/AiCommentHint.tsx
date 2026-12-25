import React from 'react';
import { EyeOff } from 'lucide-react';
import { useT } from '../../i18n';

/** Shown next to feedback that holds AI text: students get the feedback without it. */
export const AiCommentHint: React.FC<{ aiText: string | null }> = ({ aiText }) => {
  const t = useT();
  if (!aiText) return null;
  return (
    <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-ink-3)]">
      <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      {t('grading.aiCommentHidden')}
    </p>
  );
};
