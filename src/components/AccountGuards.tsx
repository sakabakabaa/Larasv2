import React, { useState } from 'react';
import { AlertCircle, KeyRound, LogOut, Mail, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { shouldShowRecoveryEmailPrompt } from '../shared/impersonation';
import { isRecoveryPromptSnoozed, snoozeRecoveryPrompt } from '../utils/recoverySnooze';
import { LarasLogo } from './LarasLogo';
import { ThemeToggle } from './ThemeToggle';

export const AccountGuards: React.FC = () => {
  const { authUser, impersonation, changePassword, submitRecoveryEmail, logout } = useLMS();

  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const [recoveryInput, setRecoveryInput] = useState('');
  const [savingRecovery, setSavingRecovery] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [snoozedLocally, setSnoozedLocally] = useState(false);

  if (!authUser) return null;

  // 1. FORCED PASSWORD CHANGE ON FIRST LOGIN (blocks all other routes)
  if (authUser.mustChangePassword) {
    const handleForcedChange = async (e: React.FormEvent) => {
      e.preventDefault();
      setPwError('');
      if (newPw.length < 8) {
        setPwError('Choose at least 8 characters.');
        return;
      }
      if (newPw !== confirmPw) {
        setPwError('Passwords do not match.');
        return;
      }
      setSavingPw(true);
      try {
        await changePassword('', newPw);
        setNewPw('');
        setConfirmPw('');
      } catch (err) {
        setPwError(err instanceof Error ? err.message : 'Unable to update password.');
      } finally {
        setSavingPw(false);
      }
    };

    return (
      <div
        className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex flex-col items-center justify-center p-4 bg-[var(--bg-canvas)] text-[var(--text-ink)]"
        role="dialog"
        aria-modal="true"
        aria-label="Required password change"
      >
        <div className="fixed top-[calc(1rem+var(--impersonation-bar-h))] right-4">
          <ThemeToggle variant="icon" />
        </div>
        <div className="mb-5">
          <LarasLogo variant="full" size="md" />
        </div>
        <form
          onSubmit={handleForcedChange}
          className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-[var(--brand-text)]">
              <KeyRound className="w-5 h-5" />
              <h2 className="text-base font-bold text-[var(--text-ink)]">Set Your Personal Password</h2>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
          <p className="text-sm text-[var(--text-ink-2)]">
            {authUser.role === 'admin'
              ? 'Akun administrator Anda memerlukan kata sandi pribadi sebelum melanjutkan.'
              : 'Because your account was activated from the course roster (or reset by an administrator), please choose a new password before continuing.'}
          </p>
          {pwError && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{pwError}</span>
            </div>
          )}
          <div className="space-y-3">
            <input
              type="password"
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Confirm new password"
              className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
          </div>
          <button
            type="submit"
            disabled={savingPw}
            className="w-full py-2.5 btn-brand disabled:opacity-50 text-sm font-medium rounded-xl"
          >
            {savingPw ? 'Saving…' : 'Save New Password'}
          </button>
        </form>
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
        setRecoveryError(err instanceof Error ? err.message : 'Unable to save recovery email.');
      } finally {
        setSavingRecovery(false);
      }
    };

    return (
      <div
        className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-label="Add recovery email"
      >
        <form
          onSubmit={handleSaveRecovery}
          className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[var(--brand-text)]">
              <Mail className="w-5 h-5" />
              <h2 className="text-base font-bold text-[var(--text-ink)]">Add a Recovery Email?</h2>
            </div>
            <button
              type="button"
              onClick={handleSkip}
              aria-label="Remind me in 3 days"
              className="text-[var(--text-ink-3)] hover:text-[var(--text-ink)] p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm text-[var(--text-ink-2)]">
            Add a personal email to reset your password yourself. We&apos;ll send a verification
            link before it can be used for resets. Skipping snoozes this reminder for 3 days.
          </p>
          {recoveryError && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] font-medium">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{recoveryError}</span>
            </div>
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
              Remind me in 3 days
            </button>
            <button
              type="submit"
              disabled={savingRecovery || !recoveryInput.trim()}
              className="px-4 py-2 text-xs font-medium btn-brand disabled:opacity-50 rounded-xl"
            >
              {savingRecovery ? 'Sending link…' : 'Send Verification Link'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return null;
};
