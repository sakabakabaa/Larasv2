import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useMotionPreference } from '../../context/MotionContext';
import { useT } from '../../i18n';
import { AuthUser } from '../../types/lms';
import { CALM_EASE, ErrorShake, MODAL_TRANSITION } from '../motion';
import {
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
} from '../../data/api';
import {
  formatRoleLabelIndonesian,
  isStepUpValid,
  mapImpersonationErrorMessage,
} from '../../shared/impersonation';
import { Select } from '../ui/controls';

interface AccessibleDialogProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  maxWidthClass?: string;
  disableClose?: boolean;
  children: React.ReactNode;
}

export const AccessibleDialog: React.FC<AccessibleDialogProps> = ({
  open,
  onClose,
  titleId,
  maxWidthClass = 'max-w-md',
  disableClose = false,
  children,
}) => {
  const { reducedMotion } = useMotionPreference();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const container = containerRef.current;
    const focusTimer = window.setTimeout(() => {
      if (!container) return;
      const focusables = container.querySelectorAll<HTMLElement>(
        'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableClose) {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && container) {
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(
            'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open, onClose, disableClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.08 : 0.16, ease: CALM_EASE }}
          className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-center justify-center p-4 bg-[var(--scrim-strong)] backdrop-blur-[2px] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !disableClose) {
              onClose();
            }
          }}
        >
          <motion.div
            ref={containerRef}
            tabIndex={-1}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 4 }}
            transition={reducedMotion ? { duration: 0.08 } : MODAL_TRANSITION}
            className={`w-full ${maxWidthClass} bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl overflow-hidden my-auto`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

// ==========================================
// 1. GLOBAL STEP-UP DIALOG
// ==========================================
export const GlobalStepUpDialog: React.FC = () => {
  const {
    stepUpDialogOpen,
    stepUpDialogSubtitle,
    closeStepUpDialog,
    verifyStepUp,
  } = useLMS();
  const t = useT();
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (stepUpDialogOpen) {
      setPassword('');
      setShowPw(false);
      setError(null);
      setBusy(false);
    }
  }, [stepUpDialogOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError(t('impersonation.error.passwordRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyStepUp(password);
      setPassword('');
      closeStepUpDialog(true);
    } catch (err) {
      const apiErr = toApiError(err);
      setError(mapImpersonationErrorMessage(apiErr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccessibleDialog
      open={stepUpDialogOpen}
      onClose={() => closeStepUpDialog(false)}
      titleId="step-up-dialog-title"
      disableClose={busy}
    >
      <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="step-up-dialog-title" className="text-base font-bold text-[var(--text-ink)]">
                {t('impersonation.dialog.stepUp.title')}
              </h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {stepUpDialogSubtitle || t('impersonation.dialog.stepUp.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => closeStepUpDialog(false)}
            aria-label={t('impersonation.dialog.closeAria')}
            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <ErrorShake triggerKey={error}>
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          </ErrorShake>
        )}

        <div>
          <label
            htmlFor="step-up-password"
            className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
          >
            {t('impersonation.dialog.adminPasswordLabel')}
          </label>
          <div className="relative">
            <input
              id="step-up-password"
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('impersonation.dialog.adminPasswordPlaceholder')}
              autoComplete="current-password"
              className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => closeStepUpDialog(false)}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy || !password}
            className="px-4 py-2 rounded-xl text-xs font-semibold btn-brand disabled:opacity-50"
          >
            {busy ? t('impersonation.dialog.stepUp.verifying') : t('impersonation.dialog.stepUp.submit')}
          </button>
        </div>
      </form>
    </AccessibleDialog>
  );
};

// ==========================================
// 2. START IMPERSONATION DIALOG
// ==========================================
export const StartImpersonationDialog: React.FC<{
  targetUser: AuthUser | null;
  onClose: () => void;
}> = ({ targetUser, onClose }) => {
  const {
    stepUpActiveUntil,
    serverTimeOffsetMs,
    startImpersonation,
    ensureStepUp,
  } = useLMS();
  const t = useT();

  const [mode, setMode] = useState<'view' | 'full'>('view');
  const [reason, setReason] = useState('');
  const [ticketRef, setTicketRef] = useState('');
  const [ttlMinutes, setTtlMinutes] = useState<number>(15);
  const [confirmDeactivated, setConfirmDeactivated] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (targetUser) {
      setMode('view');
      setReason('');
      setTicketRef('');
      setTtlMinutes(15);
      setConfirmDeactivated(false);
      setAdminPassword('');
      setShowPw(false);
      setError(null);
      setBusy(false);
    }
  }, [targetUser]);

  const stepUpCached = isStepUpValid(stepUpActiveUntil, Date.now() + serverTimeOffsetMs);

  const handleModeChange = (nextMode: 'view' | 'full') => {
    setMode(nextMode);
    setTtlMinutes(15);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser) return;

    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      setError(t('impersonation.dialog.reasonMinError'));
      return;
    }
    if (targetUser.status === 'deactivated' && !confirmDeactivated) {
      setError(t('impersonation.dialog.start.confirmDeactivatedError'));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await startImpersonation({
        userId: targetUser.id,
        mode,
        reason: cleanReason,
        ticketRef: ticketRef.trim() || undefined,
        ttlMinutes,
        confirmDeactivated: confirmDeactivated || undefined,
        ...(mode === 'full' && !stepUpCached && adminPassword ? { adminPassword } : {}),
      });
      onClose();
    } catch (err) {
      const apiErr = toApiError(err);
      if (apiErr.code === 'STEP_UP_REQUIRED') {
        const verified = await ensureStepUp(t('impersonation.dialog.start.stepUpPrompt'));
        if (verified) {
          try {
            await startImpersonation({
              userId: targetUser.id,
              mode,
              reason: cleanReason,
              ticketRef: ticketRef.trim() || undefined,
              ttlMinutes,
              confirmDeactivated: confirmDeactivated || undefined,
            });
            onClose();
            return;
          } catch (retryErr) {
            setError(mapImpersonationErrorMessage(toApiError(retryErr)));
          }
        } else {
          setError(t('impersonation.dialog.stepUpCancelled'));
        }
      } else {
        setError(mapImpersonationErrorMessage(apiErr));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccessibleDialog
      open={Boolean(targetUser)}
      onClose={onClose}
      titleId="start-impersonation-title"
      maxWidthClass="max-w-lg"
      disableClose={busy}
    >
      {targetUser && (
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="start-impersonation-title" className="text-base font-bold text-[var(--text-ink)]">
                {t('impersonation.dialog.start.title', { name: targetUser.name })}
              </h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {formatRoleLabelIndonesian(targetUser.role)} · {targetUser.email}
                {targetUser.nim ? <> · {t('impersonation.dialog.nimLabel', { nim: targetUser.nim })}</> : null}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label={t('impersonation.dialog.closeAria')}
              className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {targetUser.status === 'deactivated' && (
            <div className="p-3 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 space-y-2">
              <div className="flex items-start gap-2 text-xs font-semibold text-[var(--semantic-warning)]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t('impersonation.dialog.start.deactivatedBanner')}</span>
              </div>
              <label className="flex items-start gap-2 text-xs text-[var(--text-ink-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmDeactivated}
                  onChange={(e) => setConfirmDeactivated(e.target.checked)}
                  className="mt-0.5 rounded border-[var(--border-strong)]"
                />
                <span>{t('impersonation.dialog.start.deactivatedAck')}</span>
              </label>
            </div>
          )}

          {error && (
            <ErrorShake triggerKey={error}>
              <div
                role="alert"
                className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            </ErrorShake>
          )}

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[var(--text-ink-2)]">
              {t('impersonation.dialog.start.modeLabel')}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleModeChange('view')}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  mode === 'view'
                    ? 'border-[var(--semantic-warning)] bg-[var(--semantic-warning-tint)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-ink)]">
                  <Eye className="w-3.5 h-3.5 text-[var(--semantic-warning)]" aria-hidden="true" />
                  <span>{t('impersonation.mode.view')}</span>
                </div>
                <p className="text-[11px] text-[var(--text-ink-2)] mt-1 leading-snug">
                  {t('impersonation.dialog.start.viewDesc')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange('full')}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  mode === 'full'
                    ? 'border-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-ink)]">
                  <ShieldAlert className="w-3.5 h-3.5 text-[var(--semantic-danger)]" aria-hidden="true" />
                  <span>{t('impersonation.mode.full')}</span>
                </div>
                <p className="text-[11px] text-[var(--text-ink-2)] mt-1 leading-snug">
                  {t('impersonation.dialog.start.fullDesc')}
                </p>
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="imp-start-reason"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
            >
              {t('impersonation.dialog.start.reasonLabel')} <span className="text-[var(--semantic-danger)]">*</span>
            </label>
            <textarea
              id="imp-start-reason"
              rows={2}
              required
              minLength={5}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('impersonation.dialog.start.reasonPlaceholder')}
              className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
            <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
              {t('impersonation.dialog.start.reasonHint')}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="imp-start-ticket"
                className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
              >
                {t('impersonation.dialog.ticketRefOptional')}
              </label>
              <input
                id="imp-start-ticket"
                type="text"
                value={ticketRef}
                onChange={(e) => setTicketRef(e.target.value)}
                placeholder={t('impersonation.dialog.ticketRefPlaceholder')}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>

            <div>
              <label
                htmlFor="imp-start-ttl"
                className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
              >
                {t('impersonation.dialog.start.durationLabel')}
              </label>
              <Select
                id="imp-start-ttl"
                value={ttlMinutes}
                onChange={(e) => setTtlMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              >
                {mode === 'full' ? (
                  <>
                    <option value={10}>{t('impersonation.dialog.duration.plain', { count: 10 })}</option>
                    <option value={15}>{t('impersonation.dialog.duration.default', { count: 15 })}</option>
                    <option value={30}>{t('impersonation.dialog.duration.max', { count: 30 })}</option>
                  </>
                ) : (
                  <>
                    <option value={15}>{t('impersonation.dialog.duration.plain', { count: 15 })}</option>
                    <option value={30}>{t('impersonation.dialog.duration.default', { count: 30 })}</option>
                    <option value={60}>{t('impersonation.dialog.duration.max', { count: 60 })}</option>
                  </>
                )}
              </Select>
            </div>
          </div>

          {mode === 'full' && (
            <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2">
              {stepUpCached ? (
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--semantic-success)]">
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('impersonation.dialog.start.stepUpActive')}</span>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="imp-start-pw"
                    className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
                  >
                    {t('impersonation.dialog.start.passwordRequiredForFull')}
                  </label>
                  <div className="relative">
                    <input
                      id="imp-start-pw"
                      type={showPw ? 'text' : 'password'}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder={t('impersonation.dialog.adminPasswordPlaceholder')}
                      autoComplete="current-password"
                      className="w-full pl-3 pr-9 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label={showPw ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)]"
                    >
                      {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
                mode === 'full'
                  ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] hover:bg-[var(--semantic-danger-solid-hover)]'
                  : 'btn-brand'
              }`}
            >
              {busy
                ? t('impersonation.dialog.start.starting')
                : mode === 'full'
                ? t('impersonation.dialog.start.submitFull')
                : t('impersonation.dialog.start.submitView')}
            </button>
          </div>
        </form>
      )}
    </AccessibleDialog>
  );
};

// ==========================================
// 3. UPGRADE IMPERSONATION DIALOG
// ==========================================
export const GlobalUpgradeImpersonationDialog: React.FC = () => {
  const t = useT();
  const {
    authUser,
    impersonation,
    stepUpActiveUntil,
    serverTimeOffsetMs,
    upgradeImpersonationDialogOpen,
    setUpgradeImpersonationDialogOpen,
    upgradeImpersonation,
    ensureStepUp,
  } = useLMS();

  const [reason, setReason] = useState('');
  const [ticketRef, setTicketRef] = useState('');
  const [ttlMinutes, setTtlMinutes] = useState(15);
  const [adminPassword, setAdminPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (upgradeImpersonationDialogOpen) {
      setReason(impersonation?.reason ?? '');
      setTicketRef(impersonation?.ticketRef ?? '');
      setTtlMinutes(15);
      setAdminPassword('');
      setShowPw(false);
      setError(null);
      setBusy(false);
    }
  }, [upgradeImpersonationDialogOpen, impersonation]);

  const stepUpCached = isStepUpValid(stepUpActiveUntil, Date.now() + serverTimeOffsetMs);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      setError(t('impersonation.dialog.reasonMinError'));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await upgradeImpersonation({
        reason: cleanReason,
        ticketRef: ticketRef.trim() || null,
        ttlMinutes,
        ...(!stepUpCached && adminPassword ? { adminPassword } : {}),
      });
    } catch (err) {
      const apiErr = toApiError(err);
      if (apiErr.code === 'STEP_UP_REQUIRED') {
        const verified = await ensureStepUp(
          t('impersonation.dialog.upgrade.stepUpPrompt')
        );
        if (verified) {
          try {
            await upgradeImpersonation({
              reason: cleanReason,
              ticketRef: ticketRef.trim() || null,
              ttlMinutes,
            });
            return;
          } catch (retryErr) {
            setError(mapImpersonationErrorMessage(toApiError(retryErr)));
          }
        } else {
          setError(t('impersonation.dialog.stepUpCancelled'));
        }
      } else {
        setError(mapImpersonationErrorMessage(apiErr));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccessibleDialog
      open={upgradeImpersonationDialogOpen && Boolean(impersonation?.active)}
      onClose={() => setUpgradeImpersonationDialogOpen(false)}
      titleId="upgrade-impersonation-title"
      maxWidthClass="max-w-lg"
      disableClose={busy}
    >
      <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="upgrade-impersonation-title" className="text-base font-bold text-[var(--text-ink)]">
                {t('impersonation.bar.upgrade')}
              </h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {authUser
                  ? t('impersonation.dialog.upgrade.target', {
                      name: authUser.name,
                      role: formatRoleLabelIndonesian(authUser.role),
                    })
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setUpgradeImpersonationDialogOpen(false)}
            aria-label={t('impersonation.dialog.closeAria')}
            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
          {t('impersonation.dialog.upgrade.warning')}
        </p>

        {error && (
          <ErrorShake triggerKey={error}>
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          </ErrorShake>
        )}

        <div>
          <label
            htmlFor="imp-upgrade-reason"
            className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
          >
            {t('impersonation.dialog.upgrade.reasonLabel')}{' '}
            <span className="text-[var(--semantic-danger)]">*</span>
          </label>
          <textarea
            id="imp-upgrade-reason"
            rows={2}
            required
            minLength={5}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('impersonation.dialog.upgrade.reasonPlaceholder')}
            className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="imp-upgrade-ticket"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
            >
              {t('impersonation.dialog.ticketRefOptional')}
            </label>
            <input
              id="imp-upgrade-ticket"
              type="text"
              value={ticketRef}
              onChange={(e) => setTicketRef(e.target.value)}
              placeholder={t('impersonation.dialog.ticketRefPlaceholder')}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)]"
            />
          </div>
          <div>
            <label
              htmlFor="imp-upgrade-ttl"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
            >
              {t('impersonation.dialog.upgrade.durationLabel')}
            </label>
            <Select
              id="imp-upgrade-ttl"
              value={ttlMinutes}
              onChange={(e) => setTtlMinutes(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)]"
            >
              <option value={10}>{t('impersonation.dialog.duration.plain', { count: 10 })}</option>
              <option value={15}>{t('impersonation.dialog.duration.default', { count: 15 })}</option>
              <option value={30}>{t('impersonation.dialog.duration.max', { count: 30 })}</option>
            </Select>
          </div>
        </div>

        {!stepUpCached && (
          <div>
            <label
              htmlFor="imp-upgrade-pw"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
            >
              {t('impersonation.dialog.adminPasswordLabel')}
            </label>
            <div className="relative">
              <input
                id="imp-upgrade-pw"
                type={showPw ? 'text' : 'password'}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder={t('impersonation.dialog.adminPasswordPlaceholder')}
                autoComplete="current-password"
                className="w-full pl-3 pr-9 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-ink-3)]"
              >
                {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => setUpgradeImpersonationDialogOpen(false)}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] hover:bg-[var(--semantic-danger-solid-hover)] disabled:opacity-50"
          >
            {busy ? t('common.processing') : t('impersonation.dialog.upgrade.submit')}
          </button>
        </div>
      </form>
    </AccessibleDialog>
  );
};

// ==========================================
// 4. ADMIN ACCOUNT ACTION DIALOGS (EMAIL, PASSWORD, STATUS, RECOVERY)
// ==========================================
export type AdminAccountActionType =
  | 'email'
  | 'password'
  | 'deactivate'
  | 'reactivate'
  | 'recovery_reset';

export const AdminAccountActionDialog: React.FC<{
  targetUser: AuthUser | null;
  action: AdminAccountActionType | null;
  onClose: () => void;
  onSuccess: () => void;
}> = ({ targetUser, action, onClose, onSuccess }) => {
  const t = useT();
  const { ensureStepUp, pushToast } = useLMS();
  const [email, setEmail] = useState('');
  const [passwordMode, setPasswordMode] = useState<'temporary' | 'set'>('temporary');
  const [manualPassword, setManualPassword] = useState('');
  const [mustChange, setMustChange] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedTempPassword, setIssuedTempPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (targetUser && action) {
      setEmail(targetUser.email);
      setPasswordMode('temporary');
      setManualPassword('');
      setMustChange(true);
      setReason('');
      setError(null);
      setBusy(false);
      setIssuedTempPassword(null);
      setCopied(false);
    }
  }, [targetUser, action]);

  const titleText =
    action === 'email'
      ? t('impersonation.accountAction.title.email')
      : action === 'password'
      ? t('impersonation.accountAction.title.password')
      : action === 'deactivate'
      ? t('impersonation.accountAction.title.deactivate')
      : action === 'reactivate'
      ? t('impersonation.accountAction.title.reactivate')
      : t('impersonation.accountAction.title.recoveryReset');

  const Icon =
    action === 'email'
      ? Mail
      : action === 'password'
      ? KeyRound
      : action === 'deactivate'
      ? UserMinus
      : action === 'reactivate'
      ? UserCheck
      : ShieldCheck;

  const executeWithStepUpRetry = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      const apiErr = toApiError(err);
      if (apiErr.code === 'STEP_UP_REQUIRED') {
        const verified = await ensureStepUp(
          t('impersonation.accountAction.stepUpPrompt', { action: titleText.toLowerCase() })
        );
        if (!verified) {
          throw new Error(t('impersonation.dialog.stepUpCancelled'));
        }
        await fn();
      } else {
        throw apiErr;
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser || !action) return;
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      setError(t('impersonation.dialog.reasonMinError'));
      return;
    }
    if (action === 'password' && passwordMode === 'set' && manualPassword.length < 12) {
      setError(t('impersonation.accountAction.manualPasswordMinError'));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const okStepUp = await ensureStepUp(
        t('impersonation.accountAction.stepUpPrompt', { action: titleText.toLowerCase() })
      );
      if (!okStepUp) {
        setError(t('impersonation.dialog.stepUpCancelled'));
        setBusy(false);
        return;
      }

      if (action === 'email') {
        await executeWithStepUpRetry(async () => {
          unwrapResult(
            await api.admin.changeUserEmail(
              targetUser.id,
              { email: email.trim(), reason: cleanReason },
              generateRequestId()
            )
          );
        });
        pushToast(t('impersonation.accountAction.toast.emailUpdated', { name: targetUser.name }), 'success');
        onSuccess();
        onClose();
      } else if (action === 'password') {
        let tempPw: string | undefined;
        await executeWithStepUpRetry(async () => {
          const res = unwrapResult(
            await api.admin.setUserPassword(
              targetUser.id,
              {
                mode: passwordMode,
                ...(passwordMode === 'set'
                  ? { password: manualPassword, mustChangePassword: mustChange }
                  : { mustChangePassword: true }),
                reason: cleanReason,
              },
              generateRequestId()
            )
          );
          tempPw = res.temporaryPassword;
        });
        onSuccess();
        if (tempPw) {
          setIssuedTempPassword(tempPw);
          pushToast(t('impersonation.accountAction.toast.tempPasswordCreated'), 'success');
        } else {
          pushToast(t('impersonation.accountAction.toast.passwordSet', { name: targetUser.name }), 'success');
          onClose();
        }
      } else if (action === 'deactivate') {
        await executeWithStepUpRetry(async () => {
          unwrapResult(
            await api.admin.deactivateUser(targetUser.id, cleanReason, generateRequestId())
          );
        });
        pushToast(t('impersonation.accountAction.toast.deactivated', { name: targetUser.name }), 'info');
        onSuccess();
        onClose();
      } else if (action === 'reactivate') {
        await executeWithStepUpRetry(async () => {
          unwrapResult(
            await api.admin.reactivateUser(targetUser.id, cleanReason, generateRequestId())
          );
        });
        pushToast(t('impersonation.accountAction.toast.reactivated', { name: targetUser.name }), 'success');
        onSuccess();
        onClose();
      } else if (action === 'recovery_reset') {
        await executeWithStepUpRetry(async () => {
          unwrapResult(
            await api.admin.resetUserRecovery(targetUser.id, cleanReason, generateRequestId())
          );
        });
        pushToast(t('impersonation.accountAction.toast.recoveryReset', { name: targetUser.name }), 'info');
        onSuccess();
        onClose();
      }
    } catch (err) {
      setError(mapImpersonationErrorMessage(toApiError(err)));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyTemp = async () => {
    if (!issuedTempPassword) return;
    try {
      await navigator.clipboard.writeText(issuedTempPassword);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast(t('impersonation.accountAction.toast.copyFailed'), 'error');
    }
  };

  return (
    <AccessibleDialog
      open={Boolean(targetUser && action)}
      onClose={onClose}
      titleId="admin-acct-action-title"
      disableClose={busy}
    >
      {targetUser && action && (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" aria-hidden="true" />
              </span>
              <div>
                <h2 id="admin-acct-action-title" className="text-base font-bold text-[var(--text-ink)]">
                  {titleText}
                </h2>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {targetUser.name} · {targetUser.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label={t('impersonation.dialog.closeAria')}
              className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {issuedTempPassword ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 space-y-2">
                <p className="text-xs font-bold text-[var(--semantic-warning)]">
                  {t('impersonation.accountAction.tempPassword.heading')}
                </p>
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <code className="font-mono text-sm font-bold text-[var(--text-ink)] select-all">
                    {issuedTempPassword}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyTemp()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] text-[var(--text-ink)]"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                        <span>{t('common.copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t('common.copy')}</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-ink-2)] leading-snug">
                  {t('impersonation.accountAction.tempPassword.hint')}
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold btn-brand"
                >
                  {t('common.done')}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <ErrorShake triggerKey={error}>
                  <div
                    role="alert"
                    className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                </ErrorShake>
              )}

              {action === 'email' && (
                <div>
                  <label
                    htmlFor="acct-new-email"
                    className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
                  >
                    {t('impersonation.accountAction.email.label')}
                  </label>
                  <input
                    id="acct-new-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                  />
                  <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
                    {t('impersonation.accountAction.email.hint')}
                  </p>
                </div>
              )}

              {action === 'password' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPasswordMode('temporary')}
                      className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left ${
                        passwordMode === 'temporary'
                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                      }`}
                    >
                      {t('impersonation.accountAction.password.modeTemporary')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPasswordMode('set')}
                      className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left ${
                        passwordMode === 'set'
                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                      }`}
                    >
                      {t('impersonation.accountAction.password.modeManual')}
                    </button>
                  </div>

                  {passwordMode === 'set' && (
                    <div className="space-y-2">
                      <div>
                        <label
                          htmlFor="acct-manual-pw"
                          className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                        >
                          {t('impersonation.accountAction.password.manualLabel')}
                        </label>
                        <input
                          id="acct-manual-pw"
                          type="password"
                          required
                          minLength={12}
                          value={manualPassword}
                          onChange={(e) => setManualPassword(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[var(--text-ink-2)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mustChange}
                          onChange={(e) => setMustChange(e.target.checked)}
                        />
                        <span>{t('impersonation.accountAction.password.mustChange')}</span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {action === 'deactivate' && (
                <p className="text-xs text-[var(--text-ink-2)] leading-relaxed bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/20 p-3 rounded-xl">
                  {t('impersonation.accountAction.deactivate.warning')}
                </p>
              )}

              {action === 'recovery_reset' && (
                <p className="text-xs text-[var(--text-ink-2)] leading-relaxed bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] p-3 rounded-xl">
                  {t('impersonation.accountAction.recoveryReset.warning')}
                </p>
              )}

              <div>
                <label
                  htmlFor="acct-action-reason"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5"
                >
                  {t('impersonation.accountAction.reasonLabel')}{' '}
                  <span className="text-[var(--semantic-danger)]">*</span>
                </label>
                <textarea
                  id="acct-action-reason"
                  rows={2}
                  required
                  minLength={5}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t('impersonation.accountAction.reasonPlaceholder')}
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50 ${
                    action === 'deactivate'
                      ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] hover:bg-[var(--semantic-danger-solid-hover)]'
                      : 'btn-brand'
                  }`}
                >
                  {busy ? t('common.processing') : t('impersonation.accountAction.submit')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </AccessibleDialog>
  );
};
