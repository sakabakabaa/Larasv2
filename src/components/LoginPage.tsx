import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useI18n } from '../i18n';
import { api, generateRequestId, unwrapResult } from '../data/api';
import { UserRole } from '../types/lms';
import { GuestSupportMessenger } from './GuestSupportMessenger';
import { LanguageSwitcher } from './LanguageSwitcher';
import { LarasLogo } from './LarasLogo';
import { LoginWorldMapBackground } from './LoginWorldMapBackground';
import { ThemeToggle } from './ThemeToggle';
import { ErrorShake } from './motion';
import { BackButton } from './ui/BackButton';
import { openLegalNotice } from './LegalNoticePage';
import { loadLoginPrefs, saveLoginPrefs } from '../shared/loginPrefs';

interface LoginPageProps {
  initialResetToken?: string;
}

export const LoginPage: React.FC<LoginPageProps> = ({ initialResetToken }) => {
  const { workspaceClaimed, login, bootstrapWorkspace, pushToast } = useLMS();
  const { t, locale } = useI18n();

  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>(
    initialResetToken ? 'reset' : 'login'
  );
  const [initialPrefs] = useState(() => loadLoginPrefs());
  const [identifier, setIdentifier] = useState(initialPrefs.identifier);
  const [rememberMe, setRememberMe] = useState(initialPrefs.remember);
  const [keepSignedIn, setKeepSignedIn] = useState(initialPrefs.keepSignedIn);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapRole, setBootstrapRole] = useState<UserRole>('dosen');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Forgot & Reset password states
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotInfo, setForgotInfo] = useState<{ message: string } | null>(null);
  const [resetToken, setResetToken] = useState(initialResetToken ?? '');
  const [newPassword, setNewPassword] = useState('');

  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset');
    }
  }, [initialResetToken]);

  const switchMode = (nextMode: 'login' | 'forgot' | 'reset') => {
    setError('');
    setShowPassword(false);
    if (nextMode === 'forgot') {
      setForgotInfo(null);
    }
    setMode(nextMode);
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await bootstrapWorkspace(bootstrapPassword, bootstrapRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.bootstrap.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(identifier, password, { keepSignedIn });
      saveLoginPrefs({ remember: rememberMe, keepSignedIn, identifier });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.login.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = unwrapResult(
        await api.auth.forgotPassword(forgotEmail, generateRequestId())
      );
      setForgotInfo({ message: data.message });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.forgot.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      unwrapResult(
        await api.auth.resetPassword(resetToken, newPassword, generateRequestId())
      );
      pushToast(t('auth.reset.successToast'), 'success');
      switchMode('login');
      setPassword('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.reset.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const isBootstrapMode = !workspaceClaimed && mode === 'login';
  const headingText = isBootstrapMode
    ? t('auth.bootstrap.title')
    : mode === 'forgot'
    ? t('auth.forgot.title')
    : mode === 'reset'
    ? t('auth.reset.title')
    : t('auth.login.title');

  const subtitleText = isBootstrapMode
    ? t('auth.bootstrap.subtitle')
    : mode === 'forgot'
    ? t('auth.forgot.subtitle')
    : mode === 'reset'
    ? t('auth.reset.subtitle')
    : t('auth.login.subtitle');

  return (
    <div className="relative min-h-screen ios-login-canvas text-[var(--text-ink)] flex flex-col justify-between overflow-hidden selection:bg-[var(--brand-tint)] selection:text-[var(--brand-text)]">
      {/* Interactive LARAS Dotted World Map Background */}
      <LoginWorldMapBackground />

      {/* Floating Minimal Top Utility Bar */}
      <header
        data-map-keep
        className="relative z-10 w-full max-w-5xl mx-auto px-5 sm:px-8 pt-5 pb-2 flex items-center justify-end gap-4"
      >
        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher variant="compact" />
          <ThemeToggle variant="icon" className="rounded-full min-w-[40px] min-h-[40px]" />
        </div>
      </header>

      {/* Main Centered Apple ID / iCloud Frosted Sheet */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 py-8 sm:py-12">
        <div data-map-keep className="w-full max-w-[420px] space-y-4">
          <section
            aria-labelledby="auth-sheet-title"
            className="ios-sheet rounded-[28px] p-7 sm:p-9 space-y-6"
          >
            {/* Back navigation for secondary modes */}
            {(mode === 'forgot' || mode === 'reset') && (
              <div className="-mt-1 -mb-2">
                <BackButton
                  fallback={{ view: 'login' }}
                  variant="link"
                  label={t('auth.backToSignIn')}
                  onClick={() => switchMode('login')}
                />
              </div>
            )}

            {/* Centered Emblem & Heading */}
            <div className="flex flex-col items-center text-center space-y-3">
              <LarasLogo variant="full" size="lg" showTagline />

              <div className="space-y-1.5">
                <h1
                  id="auth-sheet-title"
                  className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-ink)]"
                >
                  {headingText}
                </h1>
                <p className="text-[13.5px] text-[var(--text-ink-2)] leading-relaxed max-w-[32ch] mx-auto">
                  {subtitleText}
                </p>
              </div>
            </div>

            {/* Inline Semantic Error Banner */}
            {error && (
              <ErrorShake triggerKey={error}>
                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2.5 p-3.5 bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 rounded-2xl text-[13px] text-[var(--semantic-danger)] leading-snug"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              </ErrorShake>
            )}

            {/* MODE 1: FIRST-RUN WORKSPACE CLAIM */}
            {isBootstrapMode ? (
              <form onSubmit={handleBootstrap} className="space-y-5">
                <div className="space-y-2">
                  <span className="block text-xs font-medium text-[var(--text-ink-2)] text-center">
                    {t('auth.bootstrap.initialRoleLabel')}
                  </span>
                  <div
                    role="radiogroup"
                    aria-label={t('auth.bootstrap.initialRoleAria')}
                    className="grid grid-cols-2 gap-1 p-1 rounded-[16px] bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={bootstrapRole === 'dosen'}
                      onClick={() => setBootstrapRole('dosen')}
                      className={`py-2.5 px-3 rounded-[12px] text-center transition-all ${
                        bootstrapRole === 'dosen'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] border border-transparent'
                      }`}
                    >
                      <p className="text-[13px] font-semibold">{t('auth.role.lecturer')}</p>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={bootstrapRole === 'mahasiswa'}
                      onClick={() => setBootstrapRole('mahasiswa')}
                      className={`py-2.5 px-3 rounded-[12px] text-center transition-all ${
                        bootstrapRole === 'mahasiswa'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] border border-transparent'
                      }`}
                    >
                      <p className="text-[13px] font-semibold">{t('auth.role.student')}</p>
                    </button>
                  </div>
                </div>

                <div className="ios-input-group">
                  <div className="px-4 py-3 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="setup-pw"
                        className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                      >
                        {t('auth.bootstrap.passwordLabel')}
                      </label>
                      <input
                        id="setup-pw"
                        type={showPassword ? 'text' : 'password'}
                        minLength={8}
                        required
                        autoComplete="new-password"
                        value={bootstrapPassword}
                        onChange={(e) => setBootstrapPassword(e.target.value)}
                        placeholder={t('auth.bootstrap.passwordPlaceholder')}
                        className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t('auth.login.hidePassword')
                          : t('auth.login.showPassword')
                      }
                      className="inline-flex items-center justify-center w-10 h-10 -mr-1.5 rounded-full text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors shrink-0"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {submitting ? t('auth.bootstrap.submitting') : t('auth.bootstrap.submit')}
                  </span>
                </button>

                <p className="text-[12px] text-[var(--text-ink-3)] text-center leading-relaxed">
                  {t('auth.bootstrap.hint')}
                </p>
              </form>
            ) : mode === 'login' ? (
              /* MODE 2: STANDARD SIGN-IN */
              <form onSubmit={handleSignIn} className="space-y-5">
                <div className="ios-input-group">
                  <div className="px-4 py-3">
                    <label
                      htmlFor="login-id"
                      className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                    >
                      {t('auth.login.identifierLabel')}
                    </label>
                    <input
                      id="login-id"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={t('auth.login.identifierPlaceholder')}
                      className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                    />
                  </div>

                  <div className="h-px bg-[var(--border-subtle)] mx-4" aria-hidden="true" />

                  <div className="px-4 py-3 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="login-pw"
                        className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                      >
                        {t('auth.login.passwordLabel')}
                      </label>
                      <input
                        ref={passwordInputRef}
                        id="login-pw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t('auth.login.passwordPlaceholder')}
                        className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t('auth.login.hidePassword')
                          : t('auth.login.showPassword')
                      }
                      className="inline-flex items-center justify-center w-10 h-10 -mr-1.5 rounded-full text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors shrink-0"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-[13px] text-[var(--text-ink-2)]">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--brand-action)]"
                    />
                    <span>{t('auth.login.rememberMe')}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--brand-action)]"
                    />
                    <span>{t('auth.login.keepSignedIn')}</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{submitting ? t('auth.login.submitting') : t('auth.login.submit')}</span>
                </button>

                <div className="flex items-center justify-center gap-2.5 text-[13px] text-[var(--text-ink-3)] pt-0.5">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="font-medium text-[var(--brand-text)] hover:underline whitespace-nowrap"
                  >
                    {t('auth.login.forgotLink')}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:underline whitespace-nowrap"
                  >
                    {t('auth.login.haveTokenLink')}
                  </button>
                </div>
              </form>
            ) : mode === 'forgot' ? (
              /* MODE 3: FORGOT PASSWORD */
              <form onSubmit={handleForgotSubmit} className="space-y-5">
                <div className="ios-input-group">
                  <div className="px-4 py-3">
                    <label
                      htmlFor="forgot-email"
                      className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                    >
                      {t('auth.forgot.emailLabel')}
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder={t('auth.forgot.emailPlaceholder')}
                      className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {submitting ? t('auth.forgot.submitting') : t('auth.forgot.submit')}
                  </span>
                </button>

                {forgotInfo && (
                  <div
                    role="status"
                    className="p-3.5 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-2xl text-[13px] text-[var(--semantic-success)]"
                  >
                    <p className="flex items-start gap-2 font-medium leading-relaxed">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{forgotInfo.message}</span>
                    </p>
                  </div>
                )}
              </form>
            ) : (
              /* MODE 4: TOKEN RESET */
              <form onSubmit={handleResetSubmit} className="space-y-5">
                <div className="ios-input-group">
                  <div className="px-4 py-3">
                    <label
                      htmlFor="reset-tok"
                      className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                    >
                      {t('auth.reset.tokenLabel')}
                    </label>
                    <input
                      id="reset-tok"
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder={t('auth.reset.tokenPlaceholder')}
                      className="w-full mt-0.5 text-[13px] font-mono-tabular bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                    />
                  </div>

                  <div className="h-px bg-[var(--border-subtle)] mx-4" aria-hidden="true" />

                  <div className="px-4 py-3 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="reset-pw"
                        className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                      >
                        {t('auth.reset.newPasswordLabel')}
                      </label>
                      <input
                        id="reset-pw"
                        type={showPassword ? 'text' : 'password'}
                        minLength={8}
                        required
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={t('auth.bootstrap.passwordPlaceholder')}
                        className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t('auth.login.hidePassword')
                          : t('auth.login.showPassword')
                      }
                      className="inline-flex items-center justify-center w-10 h-10 -mr-1.5 rounded-full text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors shrink-0"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {submitting ? t('auth.reset.submitting') : t('auth.reset.submit')}
                  </span>
                </button>
              </form>
            )}
          </section>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer
        data-map-keep
        className="relative z-10 py-5 px-5 text-center text-xs text-[var(--text-ink-3)] space-y-1"
      >
        <div>
          <span>laraslernen.com</span>
          <span className="mx-1.5" aria-hidden="true">·</span>
          <a
            href="/privacy"
            onClick={(e) => {
              e.preventDefault();
              openLegalNotice('privacy');
            }}
            className="hover:text-[var(--text-ink)] underline-offset-2 hover:underline transition-colors"
          >
            {locale === 'id' ? 'Privasi' : 'Privacy'}
          </a>
          <span className="mx-1.5" aria-hidden="true">·</span>
          <a
            href="/cookies"
            onClick={(e) => {
              e.preventDefault();
              openLegalNotice('cookies');
            }}
            className="hover:text-[var(--text-ink)] underline-offset-2 hover:underline transition-colors"
          >
            {locale === 'id' ? 'Cookie' : 'Cookies'}
          </a>
        </div>
        <p className="text-[11px] text-[var(--text-ink-3)]/80">
          {locale === 'id'
            ? 'Hanya menggunakan penyimpanan sesi & preferensi esensial, tanpa pelacak pihak ketiga.'
            : 'Uses essential session & preference storage only, with no third-party trackers.'}
        </p>
      </footer>

      {/* Intercom-style Floating Guest Support Messenger */}
      <GuestSupportMessenger />
    </div>
  );
};
