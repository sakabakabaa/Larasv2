import {createRoot} from 'react-dom/client';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './index.css';
import { SW_UPDATE_EVENT } from './components/pwa/swUpdateEvent';
import { preloadInitialLocale } from './i18n/initialLocale';
import { reloadOnceForMissingChunk } from './shared/chunkRecovery';

// The app and the visitor's language download side by side; nothing renders until both are here.
void Promise.all([import('./App.tsx'), preloadInitialLocale()])
  .then(([{ default: App }]) => {
    createRoot(document.getElementById('root')!).render(<App />);
  })
  .catch((err) => {
    if (reloadOnceForMissingChunk()) return;
    console.error('LARAS could not start:', err);
    const message = document.createElement('p');
    message.style.cssText = 'padding:24px;font-family:sans-serif;text-align:center';
    message.textContent = 'LARAS tidak dapat dimuat. Periksa internet lalu muat ulang halaman. / LARAS could not load. Check your internet, then reload.';
    document.getElementById('root')!.replaceChildren(message);
  });

if (import.meta.env.PROD && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const notifyUpdate = (registration: ServiceWorkerRegistration) => {
    window.dispatchEvent(new CustomEvent(SW_UPDATE_EVENT, { detail: { registration } }));
  };

  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        if (registration.waiting && navigator.serviceWorker.controller) {
          notifyUpdate(registration);
        }
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyUpdate(registration);
            }
          });
        });
      })
      .catch(() => {
        // Service worker registration is non-fatal
      });
  });
}
