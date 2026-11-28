import React from 'react';
import { Monitor } from 'lucide-react';
import { useT } from '../../i18n';
import type { LegacyRoute } from '../../types/lms';
import { BackButton } from '../ui/BackButton';
import { useWorkspaceMinWidth } from './tokens';

/** Below this width (px) complex editing workspaces show a "use a larger screen" notice instead. */
export const DESKTOP_ONLY_MIN_WIDTH = 768;

export interface DesktopOnlyGateProps {
  /** Human-readable workspace name, used in the notice ("{name} is designed for larger screens"). */
  name: string;
  /** Where Back goes when there is no in-app history (deep link / refresh). */
  backFallback: LegacyRoute;
  children: React.ReactNode;
}

/**
 * Complex workspaces (Visual Builder, Grading Studio) are not designed for phone-sized screens.
 * Below tablet width they are not mounted at all; a short notice with a Back button is shown instead.
 */
export const DesktopOnlyGate: React.FC<DesktopOnlyGateProps> = ({ name, backFallback, children }) => {
  const t = useT();
  const wideEnough = useWorkspaceMinWidth(DESKTOP_ONLY_MIN_WIDTH);

  if (wideEnough) return <>{children}</>;

  return (
    <div
      data-desktop-only-notice=""
      role="status"
      className="max-w-md mx-auto px-5 pt-6 pb-10 space-y-5"
    >
      <BackButton fallback={backFallback} variant="link" />
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center space-y-3">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center">
          <Monitor className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="text-base font-semibold text-[var(--text-ink)]">
          {t('workspace.desktopOnly.title', { name })}
        </h1>
        <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">
          {t('workspace.desktopOnly.body')}
        </p>
      </div>
    </div>
  );
};
