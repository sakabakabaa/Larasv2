import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { AnimatedSheet } from '../motion';
import { useI18n } from '../../i18n';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'laras_pwa_install_dismissed_at';
const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isSafari;
}

function wasRecentlyDismissed(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export const PwaInstallPrompt: React.FC = () => {
  const { locale } = useI18n();
  const isId = locale === 'id';
  const isDe = locale === 'de';

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosGuideEligible, setIosGuideEligible] = useState(false);
  const [iosSheetOpen, setIosSheetOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() => isStandaloneMode() || wasRecentlyDismissed());

  useEffect(() => {
    if (dismissed || isStandaloneMode()) return;

    if (isIosSafari()) {
      setIosGuideEligible(true);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIosGuideEligible(false);
      setDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [dismissed]);

  if (dismissed || (!deferredPrompt && !iosGuideEligible)) return null;

  const handleDismiss = () => {
    setDismissed(true);
    setIosSheetOpen(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDismissed(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setIosSheetOpen(true);
  };

  const title = isId
    ? 'Pasang LARAS di layar utama'
    : isDe
      ? 'LARAS zum Startbildschirm hinzufügen'
      : 'Install LARAS app';
  const subtitle = isId
    ? 'Akses kelas & tugas lebih cepat, layar penuh'
    : isDe
      ? 'Schnellerer Vollbild-Zugriff auf Kurse & Aufgaben'
      : 'Faster full-screen access to classes & tasks';
  const ctaLabel = isId ? 'Pasang' : isDe ? 'Installieren' : 'Install';

  return (
    <>
      <div className="lg:hidden fixed left-3 right-3 bottom-[calc(var(--mobile-dock-h)+10px)] z-30 flex justify-center pointer-events-none">
        <div className="pointer-events-auto w-full max-w-md flex items-center justify-between gap-2.5 px-3 py-2 rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-xl border border-[var(--border-subtle)] shadow-lg">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/brand/icon-192.png"
              alt=""
              aria-hidden="true"
              className="w-8 h-8 rounded-xl border border-[var(--border-subtle)] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-ink)] truncate">{title}</p>
              <p className="text-[11px] text-[var(--text-ink-3)] truncate">{subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="btn-brand inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold"
            >
              <Download className="w-3 h-3" aria-hidden="true" />
              <span>{ctaLabel}</span>
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label={isId ? 'Tutup' : isDe ? 'Schließen' : 'Dismiss'}
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <AnimatedSheet
        open={iosSheetOpen}
        onClose={() => setIosSheetOpen(false)}
        ariaLabel={title}
        panelClassName="rounded-t-3xl bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] px-5 pt-3 pb-[calc(20px+var(--safe-bottom))] shadow-2xl space-y-4 max-w-lg mx-auto"
      >
        <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/brand/icon-192.png"
              alt=""
              aria-hidden="true"
              className="w-10 h-10 rounded-2xl border border-[var(--border-subtle)]"
            />
            <div>
              <h3 className="text-sm font-bold text-[var(--text-ink)]">{title}</h3>
              <p className="text-xs text-[var(--text-ink-3)]">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIosSheetOpen(false)}
            aria-label={isId ? 'Tutup' : isDe ? 'Schließen' : 'Close'}
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ol className="space-y-2.5 text-xs text-[var(--text-ink-2)]">
          <li className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--bg-surface-2)]">
            <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
              <Share className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span>
              {isId
                ? '1. Ketuk tombol Bagikan (Share) di bilah bawah Safari.'
                : isDe
                  ? '1. Tippe unten in Safari auf das Teilen-Symbol.'
                  : '1. Tap the Share button in Safari’s bottom toolbar.'}
            </span>
          </li>
          <li className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--bg-surface-2)]">
            <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
              <PlusSquare className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span>
              {isId
                ? '2. Pilih "Tambahkan ke Layar Utama" (Add to Home Screen).'
                : isDe
                  ? '2. Wähle „Zum Home-Bildschirm“.'
                  : '2. Scroll down and tap "Add to Home Screen".'}
            </span>
          </li>
        </ol>

        <button
          type="button"
          onClick={handleDismiss}
          className="w-full py-2.5 rounded-xl bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)]"
        >
          {isId ? 'Mengerti' : isDe ? 'Verstanden' : 'Got it'}
        </button>
      </AnimatedSheet>
    </>
  );
};
