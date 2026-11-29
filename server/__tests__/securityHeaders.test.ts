import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildContentSecurityPolicy,
  hashInlineScripts,
  securityHeaders,
} from '../middleware/securityHeaders.ts';

function run(options: Parameters<typeof securityHeaders>[0], host = 'laras.example.edu') {
  const headers: Record<string, string> = {};
  let nextCalled = false;
  const req = { headers: { host } } as never;
  const res = {
    setHeader(name: string, value: string) {
      headers[name] = value;
    },
  } as never;
  securityHeaders(options)(req, res, () => {
    nextCalled = true;
  });
  return { headers, nextCalled };
}

test('development gets baseline headers but no CSP or HSTS', () => {
  const { headers, nextCalled } = run({ isProduction: false });
  assert.equal(nextCalled, true);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.match(headers['Permissions-Policy'], /microphone=\(self\)/);
  assert.match(headers['Permissions-Policy'], /camera=\(\)/);
  assert.equal(headers['Content-Security-Policy'], undefined);
  assert.equal(headers['Strict-Transport-Security'], undefined);
});

test('production adds HSTS and a CSP that forbids framing and plugins', () => {
  const { headers } = run({ isProduction: true });
  assert.match(headers['Strict-Transport-Security'], /^max-age=\d+/);
  const csp = headers['Content-Security-Policy'];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-eval'/);
});

test('hashInlineScripts hashes inline scripts and ignores external ones', () => {
  const body = "(function(){window.x=1;})();";
  const html = `<html><head><script src="/a.js"></script><script>${body}</script><script>   </script></head></html>`;
  const hashes = hashInlineScripts(html);
  const expected = `'sha256-${crypto.createHash('sha256').update(body).digest('base64')}'`;
  assert.deepEqual(hashes, [expected]);
});

test('inline script hashes added after registration still reach the CSP', () => {
  const hashes: string[] = [];
  const options = { isProduction: true, inlineScriptHashes: hashes };
  assert.doesNotMatch(run(options).headers['Content-Security-Policy'], /sha256/);
  hashes.push("'sha256-abc='");
  assert.match(run(options).headers['Content-Security-Policy'], /script-src 'self' 'sha256-abc='/);
});

test('connect-src names the chat socket host and the storage origin, and drops bad hosts', () => {
  const csp = buildContentSecurityPolicy({
    host: 'laras.example.edu',
    supabaseUrl: 'https://abc.supabase.co/storage/v1',
  });
  assert.match(csp, /connect-src 'self' ws:\/\/laras\.example\.edu wss:\/\/laras\.example\.edu https:\/\/abc\.supabase\.co/);

  const bad = buildContentSecurityPolicy({ host: "evil.com; script-src *" });
  assert.doesNotMatch(bad, /evil/);
  assert.match(bad, /connect-src 'self'(;|$)/);
});
