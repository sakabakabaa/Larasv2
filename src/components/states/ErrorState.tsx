import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Lock,
  RefreshCw,
  SearchX,
  WifiOff,
} from 'lucide-react';
import { useT } from '../../i18n';
import {
  computeRetryDelayMs,
  formatRetryAfter,
  getErrorCopy,
} from './stateHelpers';

export interface ErrorStateProps {
  error?: unknown;
  contextLabel?: string;
  title?: string;
  description?: string;
  retryAfterMs?: number;
  onRetry?: () => void | Promise<void>;
  retryLabel?: string;
  secondaryAction?: { label: string; onClick: () => void };
  compact?: boolean;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  error,
  contextLabel,
  title,
  description,
  retryAfterMs: explicitRetryAfterMs,
  onRetry,
  retryLabel,
  secondaryAction,
  compact = false,
  className = '',
}) => {
  const t = useT();
  const mapped = getErrorCopy(error, contextLabel, t);
  const resolvedTitle = title ?? mapped.title;
  const resolvedDescription = description ?? mapped.description;
  const resolvedRetryAfterMs = explicitRetryAfterMs ?? mapped.retryAfterMs;

  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [cooldownMs, setCooldownMs] = useState<number>(() =>
    resolvedRetryAfterMs && resolvedRetryAfterMs > 0 ? resolvedRetryAfterMs : 0
  );

  useEffect(() => {
    if (resolvedRetryAfterMs && resolvedRetryAfterMs > 0) {
      setCooldownMs(resolvedRetryAfterMs);
    }
  }, [resolvedRetryAfterMs]);

  useEffect(() => {
    if (cooldownMs <= 0) return;
    const id = window.setInterval(() => {
      setCooldownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownMs]);

  const handleRetryClick = async () => {
    if (!onRetry || retrying || cooldownMs > 0) return;
    const nextAttempt = attempt + 1;
    setRetrying(true);
    try {
      await onRetry();
      setAttempt(0);
    } catch {
      setAttempt(nextAttempt);
      const nextDelay = computeRetryDelayMs(nextAttempt, resolvedRetryAfterMs, 1000, 16000);
      setCooldownMs(nextDelay);
    } finally {
      setRetrying(false);
    }
  };

  const Icon =
    mapped.kind === 'offline'
      ? WifiOff
      : mapped.kind === 'forbidden'
      ? Lock
      : mapped.kind === 'not_found'
      ? SearchX
      : mapped.kind === 'rate_limited'
      ? Clock
      : AlertTriangle;

  const waitDuration = cooldownMs > 0 ? formatRetryAfter(cooldownMs, t) : '';
  const buttonText = retrying
    ? t('common.retrying')
    : cooldownMs > 0
    ? t('states.error.waitButton', { duration: waitDuration })
    : retryLabel ?? mapped.actionLabel;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`bento-card border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)]/45 ${
        compact ? 'p-4' : 'p-6'
      } ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start gap-3.5">
        <div className="w-10 h-10 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-[var(--semantic-danger)] flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm sm:text-base font-semibold text-[var(--text-ink)]">
            {resolvedTitle}
          </h3>
          <p className="mt-1 text-xs sm:text-sm text-[var(--text-ink-2)] leading-relaxed">
            {resolvedDescription}
          </p>
          {cooldownMs > 0 && (
            <p className="mt-1.5 text-xs font-medium text-[var(--semantic-warning)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {t('states.error.waitHint', { duration: waitDuration })}
            </p>
          )}
          {(onRetry || secondaryAction) && (
            <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
              {onRetry && (
                <button
                  type="button"
                  onClick={handleRetryClick}
                  disabled={retrying || cooldownMs > 0}
                  className="btn-brand px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {buttonText}
                </button>
              )}
              {secondaryAction && (
                <button
                  type="button"
                  onClick={secondaryAction.onClick}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--bg-surface)] text-[var(--text-ink)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]"
                >
                  {secondaryAction.label}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
