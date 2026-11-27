import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { clientErrorReporter } from '../data/api';
import { t } from '../i18n/store';

interface ErrorBoundaryState {
  hasError: boolean;
  referenceId: string | null;
}

function makeFallbackReferenceId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `ui_${Date.now().toString(36)}_${rand}`.slice(0, 24);
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, referenceId: null };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return {
      hasError: true,
      referenceId: makeFallbackReferenceId(),
    };
  }

  componentDidCatch(error: Error): void {
    const refId = this.state.referenceId ?? makeFallbackReferenceId();
    try {
      clientErrorReporter.report({
        source: 'react',
        message: error?.message || 'Terjadi kesalahan pada antarmuka pengguna.',
        name: error?.name || 'ReactRenderError',
        requestId: refId,
      });
    } catch {
      // Ignore telemetry failure inside error boundary
    }
  }

  render() {
    if (this.state.hasError) {
      const shortRef = this.state.referenceId ? this.state.referenceId.slice(0, 8) : null;
      return (
        <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] flex items-center justify-center p-4">
          <div className="bento-card max-w-md w-full p-6 bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h1 className="text-base font-bold text-[var(--text-ink)]">
                  {t('errorBoundary.title')}
                </h1>
                <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                  {t('errorBoundary.description')}
                </p>
                {shortRef && (
                  <p className="text-[11px] font-mono text-[var(--text-ink-3)] pt-1">
                    {t('errorBoundary.referenceCode')}: {shortRef}
                  </p>
                )}
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn-brand inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold"
              >
                <RotateCw className="w-3.5 h-3.5" />
                {t('errorBoundary.reload')}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
