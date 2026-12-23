import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  shouldReloadForMissingChunk,
} from '../../src/shared/chunkRecovery.ts';
import { EAGER_CATALOGS } from '../../src/i18n/eagerCatalogs.build.ts';
import { LOCALES } from '../../src/i18n/registry.ts';
import { serveBuiltApp } from '../staticApp.ts';

test('a missing screen file is a 404, while page addresses still get the app shell', async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'laras-dist-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>shell</title>');
  fs.writeFileSync(path.join(dist, 'assets', 'App-abc.js'), 'export default 1;');
  const app = express();
  serveBuiltApp(app, dist);
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const present = await fetch(`${base}/assets/App-abc.js`);
    assert.equal(present.status, 200);
    assert.match(present.headers.get('cache-control') ?? '', /immutable/);

    const gone = await fetch(`${base}/assets/App-old.js`);
    assert.equal(gone.status, 404);
    assert.equal(gone.headers.get('cache-control'), 'no-store');
    assert.ok(!(await gone.text()).includes('shell'));

    const page = await fetch(`${base}/courses/anything`);
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes('shell'));

    assert.equal((await fetch(`${base}/api/unknown`)).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dist, { recursive: true, force: true });
  }
});

test('a missing screen file reloads the page once, never offline and never in a loop', () => {
  const now = 1_000_000;
  assert.equal(shouldReloadForMissingChunk({ online: true, lastReloadAt: null, now }), true);
  assert.equal(shouldReloadForMissingChunk({ online: false, lastReloadAt: null, now }), false);
  assert.equal(
    shouldReloadForMissingChunk({ online: true, lastReloadAt: String(now - 1000), now }),
    false
  );
  assert.equal(
    shouldReloadForMissingChunk({
      online: true,
      lastReloadAt: String(now - CHUNK_RELOAD_COOLDOWN_MS - 1),
      now,
    }),
    true
  );
});

test('production ships no language up front, and every language can be loaded', async () => {
  assert.deepEqual(Object.keys(EAGER_CATALOGS), []);
  for (const locale of LOCALES) {
    const { default: catalog } = await locale.load();
    assert.ok(catalog['common.retry'], locale.code);
  }
});
