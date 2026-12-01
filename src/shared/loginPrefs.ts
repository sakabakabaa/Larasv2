/**
 * Login form preferences kept on this device.
 * - "Remember me" keeps the email or NIM only (never the password) so the field can be prefilled.
 * - "Keep me signed in" is the last choice, so people who tick it do not have to tick it again.
 * Everything is best effort: storage can be missing or blocked.
 */
export interface LoginPrefs {
  remember: boolean;
  keepSignedIn: boolean;
  identifier: string;
}

export const LOGIN_PREFS_KEY = 'laras_login_prefs';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const defaults = (): LoginPrefs => ({ remember: false, keepSignedIn: false, identifier: '' });

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadLoginPrefs(storage: StorageLike | null = defaultStorage()): LoginPrefs {
  if (!storage) return defaults();
  try {
    const raw = storage.getItem(LOGIN_PREFS_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as Partial<LoginPrefs>;
    const remember = parsed.remember === true;
    return {
      remember,
      keepSignedIn: parsed.keepSignedIn === true,
      identifier: remember && typeof parsed.identifier === 'string' ? parsed.identifier.slice(0, 254) : '',
    };
  } catch {
    return defaults();
  }
}

/** Saves after a successful sign-in. Unticking "Remember me" clears the stored identifier. */
export function saveLoginPrefs(prefs: LoginPrefs, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(
      LOGIN_PREFS_KEY,
      JSON.stringify({
        remember: prefs.remember,
        keepSignedIn: prefs.keepSignedIn,
        identifier: prefs.remember ? prefs.identifier.trim().slice(0, 254) : '',
      })
    );
  } catch {
    /* storage unavailable: the form still works, it just forgets */
  }
}
