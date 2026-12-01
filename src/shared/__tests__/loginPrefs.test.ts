import test from 'node:test';
import assert from 'node:assert/strict';
import { LOGIN_PREFS_KEY, loadLoginPrefs, saveLoginPrefs } from '../loginPrefs.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    raw: () => data.get(LOGIN_PREFS_KEY),
  };
}

test('defaults: nothing remembered, not kept signed in', () => {
  assert.deepEqual(loadLoginPrefs(memoryStorage()), { remember: false, keepSignedIn: false, identifier: '' });
  assert.deepEqual(loadLoginPrefs(null), { remember: false, keepSignedIn: false, identifier: '' });
});

test('remember stores the identifier only when ticked', () => {
  const s = memoryStorage();
  saveLoginPrefs({ remember: true, keepSignedIn: true, identifier: '  230610042 ' }, s);
  assert.deepEqual(loadLoginPrefs(s), { remember: true, keepSignedIn: true, identifier: '230610042' });
  saveLoginPrefs({ remember: false, keepSignedIn: true, identifier: '230610042' }, s);
  assert.equal(loadLoginPrefs(s).identifier, '');
  assert.equal(JSON.parse(s.raw()!).identifier, '');
});

test('never stores a password and tolerates corrupt or blocked storage', () => {
  const s = memoryStorage({ [LOGIN_PREFS_KEY]: '{not json' });
  assert.deepEqual(loadLoginPrefs(s), { remember: false, keepSignedIn: false, identifier: '' });
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
  assert.doesNotThrow(() => saveLoginPrefs({ remember: true, keepSignedIn: false, identifier: 'a@b.c' }, blocked));
  assert.deepEqual(loadLoginPrefs(blocked), { remember: false, keepSignedIn: false, identifier: '' });
  assert.ok(!Object.keys(loadLoginPrefs(memoryStorage())).includes('password'));
});
