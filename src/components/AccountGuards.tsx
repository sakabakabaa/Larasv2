import React, { useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, KeyRound, LogOut, Mail, ShieldCheck, X } from 'lucide-react';
import { generateRequestId, getApi } from '../data/api';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { useT } from '../i18n';
import { shouldShowRecoveryEmailPrompt } from '../shared/impersonation';
import { isRecoveryPromptSnoozed, snoozeRecoveryPrompt } from '../utils/recoverySnooze';
import { LarasLogo } from './LarasLogo';
import { openLegalNotice } from './LegalNoticePage';
import { ThemeToggle } from './ThemeToggle';

export const CURRENT_PRIVACY_NOTICE_VERSION = '2026-04';

/**
 * The acceptance gate is OFF until the notice text and its version are final (the public /privacy page is
 * dated 2026-12-01, this version is '2026-04'). Turn it on by setting this to true; acceptance is already
 * stored per user (users.privacy_notice_version), so nothing else changes.
 */
export const PRIVACY_GATE_ENABLED = false;
import { AnimatedModal, ErrorShake, MODAL_TRANSITION } from './motion';

export const AccountGuards: React.FC = () => {
  const { authUser, impersonation, changePassword, submitRecoveryEmail, refreshWorkspace, logout } = useLMS();
  const { reducedMotion } = useMotionPreference();
  const t = useT();

  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const [recoveryInput, setRecoveryInput] = useState('');
  const [savingRecovery, setSavingRecovery] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [snoozedLocally, setSnoozedLocally] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyError, setPrivacyError] = useState('');

  if (!authUser) return null;

  // 1. FORCED PASSWORD CHANGE ON FIRST LOGIN (blocks all other routes)
  if (authUser.mustChangePassword) {
    const handleForcedChange = async (e: React.FormEvent) => {
      e.preventDefault();
      setPwError('');
      if (newPw.length < 8) {
        setPwError(t('account.forced.tooShort'));
        return;
      }
      if (newPw !== confirmPw) {
        setPwError(t('account.forced.mismatch'));
        return;
      }
      setSavingPw(true);
      try {
        await changePassword('', newPw);
        setNewPw('');
        setConfirmPw('');
      } catch (err) {
        setPwError(err instanceof Error ? err.message : t('account.forced.updateFailed'));
      } finally {
        setSavingPw(false);
      }
    };

    return (
      <div
        className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex flex-col items-center justify-center p-4 bg-[var(--bg-canvas)] text-[var(--text-ink)]"
        role="dialog"
        aria-modal="true"
        aria-label={t('account.forced.dialogLabel')}
      >
        <div className="fixed top-[calc(1rem+var(--impersonation-bar-h))] right-4">
          <ThemeToggle variant="icon" />
        </div>
        <div className="mb-5">
          <LarasLogo variant="full" size="md" />
        </div>
        <motion.form
          onSubmit={handleForcedChange}
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={reducedMotion ? { duration: 0.08 } : MODAL_TRANSITION}
          className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-[var(--brand-text)]">
              <KeyRound className="w-5 h-5" />
              <h2 className="text-base font-bold text-[var(--text-ink)]">{t('account.forced.heading')}</h2>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t('common.signOut')}
            </button>
          </div>
          <p className="text-sm text-[var(--text-ink-2)]">
            {authUser.role === 'admin'
              ? t('account.forced.adminBody')
              : t('account.forced.body')}
          </p>
          {pwError && (
            <ErrorShake triggerKey={pwError}>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{pwError}</span>
              </div>
            </ErrorShake>
          )}
          <div className="space-y-3">
            <input
              type="password"
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder={t('account.forced.newPassword')}
              className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder={t('account.forced.confirmPassword')}
              className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
          </div>
          <button
            type="submit"
            disabled={savingPw}
            className="w-full py-2.5 btn-brand disabled:opacity-50 text-sm font-medium rounded-xl"
          >
            {savingPw ? t('account.forced.saving') : t('account.forced.save')}
          </button>
        </motion.form>
      </div>
    );
  }

  // 1.5. PRIVACY & COOKIE NOTICE ACCEPTANCE GATE (suppressed during admin impersonation)
  if (
    PRIVACY_GATE_ENABLED &&
    !impersonation?.active &&
    authUser.privacyNoticeVersion !== CURRENT_PRIVACY_NOTICE_VERSION
  ) {
    const handleAcceptPrivacy = async () => {
      setPrivacyError('');
      setSavingPrivacy(true);
      try {
        const res = await getApi().auth.updateSettings(
          { privacyNoticeVersion: CURRENT_PRIVACY_NOTICE_VERSION },
          generateRequestId()
        );
        if (!res.ok) {
          setPrivacyError(res.error.message || t('privacyGate.saveError'));
          return;
        }
        await refreshWorkspace();
      } catch (err) {
        setPrivacyError(err instanceof Error ? err.message : t('privacyGate.saveError'));
      } finally {
        setSavingPrivacy(false);
      }
    };

    return (
      <div className="fixed inset-0 z-50 bg-[var(--bg-canvas)]/95 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
        <div className="w-full max-w-md bento-card p-6 sm:p-7 space-y-5 shadow-lg">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--text-ink)]">
                {t('privacyGate.title')}
              </h2>
              <p className="text-xs text-[var(--text-ink-2)] mt-1 leading-relaxed">
                {t('privacyGate.subtitle')}
              </p>
            </div>
          </div>

          <ul className="space-y-2 text-xs text-[var(--text-ink-2)] list-disc pl-5 leading-relaxed">
            <li>{t('privacyGate.bulletAcademic')}</li>
            <li>{t('privacyGate.bulletCookies')}</li>
          </ul>

          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={() => openLegalNotice('privacy')}
              className="text-[var(--brand-text)] hover:underline"
            >
              {t('privacyGate.readPrivacy')}
            </button>
            <button
              type="button"
              onClick={() => openLegalNotice('cookies')}
              className="text-[var(--brand-text)] hover:underline"
            >
              {t('privacyGate.readCookies')}
            </button>
          </div>

          {privacyError && (
            <div className="flex items-start gap-2 rounded-xl border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] px-3 py-2 text-xs text-[var(--semantic-danger)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{privacyError}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('privacyGate.signOut')}</span>
            </button>
            <button
              type="button"
              disabled={savingPrivacy}
              onClick={() => void handleAcceptPrivacy()}
              className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-semibold btn-brand disabled:opacity-50"
            >
              {savingPrivacy ? t('privacyGate.saving') : t('privacyGate.acceptButton')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. SKIPPABLE RECOVERY EMAIL PROMPT (Students — snoozes 3 days locally per user, suppressed when impersonating)
  const isSnoozed = snoozedLocally || isRecoveryPromptSnoozed(authUser.id);
  if (shouldShowRecoveryEmailPrompt({ user: authUser, impersonation, isSnoozed })) {
    const handleSkip = () => {
      snoozeRecoveryPrompt(authUser.id);
      setSnoozedLocally(true);
    };

    const handleSaveRecovery = async (e: React.FormEvent) => {
      e.preventDefault();
      const email = recoveryInput.trim();
      if (!email) return;
      setRecoveryError('');
      setSavingRecovery(true);
      try {
        await submitRecoveryEmail(email);
        setRecoveryInput('');
      } catch (err) {
        setRecoveryError(err instanceof Error ? err.message : t('account.recovery.unableSave'));
      } finally {
        setSavingRecovery(false);
      }
    };

    return (
      <AnimatedModal
        open={true}
        onBackdropClick={handleSkip}
        ariaLabel={t('account.recovery.dialogLabel')}
        panelClassName="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 shadow-xl"
      >
        <form onSubmit={handleSaveRecovery} className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[var(--brand-text)]">
              <Mail className="w-5 h-5" />
              <h2 className="text-base font-bold text-[var(--text-ink)]">{t('account.recovery.heading')}</h2>
            </div>
            <button
              type="button"
              onClick={handleSkip}
              aria-label={t('account.recovery.remindLater')}
              className="text-[var(--text-ink-3)] hover:text-[var(--text-ink)] p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm text-[var(--text-ink-2)]">
            {t('account.recovery.body')}
          </p>
          {recoveryError && (
            <ErrorShake triggerKey={recoveryError}>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{recoveryError}</span>
              </div>
            </ErrorShake>
          )}
          <input
            type="email"
            required
            value={recoveryInput}
            onChange={(e) => setRecoveryInput(e.target.value)}
            placeholder="name@laraslernen.com"
            className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleSkip}
              className="px-4 py-2 text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
            >
              {t('account.recovery.remindLater')}
            </button>
            <button
              type="submit"
              disabled={savingRecovery || !recoveryInput.trim()}
              className="px-4 py-2 text-xs font-medium btn-brand disabled:opacity-50 rounded-xl"
            >
              {savingRecovery ? t('account.recovery.sending') : t('account.recovery.send')}
            </button>
          </div>
        </form>
      </AnimatedModal>
    );
  }

  return null;
};
