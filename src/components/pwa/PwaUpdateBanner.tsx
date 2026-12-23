import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useI18n } from '../../i18n';

import { SW_UPDATE_EVENT } from './swUpdateEvent';

interface SwUpdateDetail {
  registration: ServiceWorkerRegistration;
}

export const PwaUpdateBanner: React.FC = () => {
  const { locale } = useI18n();
  const isId = locale === 'id';
  const isDe = locale === 'de';

  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onUpdateAvailable = (event: Event) => {
      const detail = (event as CustomEvent<SwUpdateDetail>).detail;
      if (detail?.registration?.waiting) {
        setWaitingWorker(detail.registration.waiting);
      }
    };

    const onControllerChange = () => {
      if (updating) {
        window.location.reload();
      }
    };

    window.addEventListener(SW_UPDATE_EVENT, onUpdateAvailable);
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);
    return () => {
      window.removeEventListener(SW_UPDATE_EVENT, onUpdateAvailable);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
    };
  }, [updating]);

  if (!waitingWorker) return null;

  const handleUpdate = () => {
    setUpdating(true);
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    // Fallback reload if controllerchange does not fire promptly
    window.setTimeout(() => window.location.reload(), 1500);
  };

  const title = isId
    ? 'Pembaruan LARAS tersedia'
    : isDe
      ? 'LARAS-Update verfügbar'
      : 'New LARAS version ready';
  const actionLabel = isId ? 'Perbarui' : isDe ? 'Aktualisieren' : 'Update';

  return (
    <div className="fixed left-3 right-3 bottom-[calc(var(--mobile-dock-h)+10px)] lg:left-6 lg:right-auto lg:bottom-6 z-40 flex justify-center lg:justify-start pointer-events-none">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto w-full max-w-sm flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-[var(--text-ink)] text-[var(--bg-surface)] shadow-xl"
      >
        <p className="text-xs font-semibold truncate">{title}</p>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={updating}
            onClick={handleUpdate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${updating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{actionLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => setWaitingWorker(null)}
            aria-label={isId ? 'Tutup' : isDe ? 'Schließen' : 'Dismiss'}
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--bg-surface)]/75 hover:text-[var(--bg-surface)]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
