/**
 * After a deploy, a page that is still open asks for screen files that no longer
 * exist. Reloading once picks up the new version.
 */
export const CHUNK_RELOAD_KEY = 'laras_chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

export function shouldReloadForMissingChunk(params: {
  online: boolean;
  lastReloadAt: string | null;
  now: number;
}): boolean {
  // Offline, a reload cannot help and would only lose what is on screen.
  if (!params.online) return false;
  const last = Number(params.lastReloadAt);
  if (params.lastReloadAt && Number.isFinite(last)) {
    return params.now - last > CHUNK_RELOAD_COOLDOWN_MS;
  }
  return true;
}

/** Returns true when the page is about to reload. */
export function reloadOnceForMissingChunk(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const ok = shouldReloadForMissingChunk({
      online: navigator.onLine !== false,
      lastReloadAt: window.sessionStorage.getItem(CHUNK_RELOAD_KEY),
      now,
    });
    if (!ok) return false;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // Without storage a reload loop could not be stopped.
    return false;
  }
  window.location.reload();
  return true;
}
