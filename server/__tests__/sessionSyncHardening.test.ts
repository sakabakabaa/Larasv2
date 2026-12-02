import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { eq } from 'drizzle-orm';

process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;
process.env.NODE_ENV = 'test';

import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { sessions, users } from '../db/schema.ts';
import { hashPassword } from '../security.ts';
import * as sessionsRepo from '../repositories/sessionsRepo.ts';

test('stale Bearer token falls back to valid session cookie, heals X-Session-Token, and WS auth never rotates token', async (t) => {
  await runMigrations();
  const { app, resolveChatWsAuth } = await import('../../server.ts');

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
  });

  const db = getDb();
  const userId = 'test-dos-sync-001';
  await db.insert(users).values({
    id: userId,
    role: 'dosen',
    name: 'Dr. Sync Test',
    email: 'sync.test@larasv2.test',
    initials: 'ST',
    language: 'id',
    passwordHash: hashPassword('SyncPass123!'),
    passwordHashAlgo: 'scrypt',
    mustChangePassword: false,
    emailVerified: true,
    recoveryEmail: null,
    recoveryEmailVerified: false,
  });

  // 1. Create a session aged >15 minutes so a rotating check WOULD rotate it
  const past20m = new Date(Date.now() - sessionsRepo.SESSION_RENEW_INTERVAL_MS - 5 * 60_000);
  const created = await sessionsRepo.createSession(userId, { now: past20m });
  const [beforeWs] = await db
    .select({ tokenHash: sessions.tokenHash })
    .from(sessions)
    .where(eq(sessions.id, created.id))
    .limit(1);

  // 2. WebSocket auth validates the aged session WITHOUT rotating tokenHash
  const wsRes = await resolveChatWsAuth(created.token);
  assert.equal(wsRes.ok, true);
  const [afterWs] = await db
    .select({ tokenHash: sessions.tokenHash, previousTokenHash: sessions.previousTokenHash })
    .from(sessions)
    .where(eq(sessions.id, created.id))
    .limit(1);
  assert.equal(afterWs.tokenHash, beforeWs.tokenHash);
  assert.equal(afterWs.previousTokenHash, null);

  // 3. HTTP request with the valid token rotates it (returning new X-Session-Token + Set-Cookie)
  const rotateRes = await fetch(`${baseUrl}/api/auth/session`, {
    headers: { Authorization: `Bearer ${created.token}` },
  });
  assert.equal(rotateRes.status, 200);
  const rotatedToken = rotateRes.headers.get('X-Session-Token');
  assert.ok(rotatedToken && rotatedToken !== created.token, 'HTTP request should rotate aged token');

  // Force the grace window on the old token to be expired (simulating >30s elapsed in Tab B)
  await db
    .update(sessions)
    .set({ previousTokenGraceUntil: new Date(Date.now() - 60_000) })
    .where(eq(sessions.id, created.id));

  // Verify stale Bearer alone is rejected
  const staleOnlyRes = await fetch(`${baseUrl}/api/auth/session`, {
    headers: { Authorization: `Bearer ${created.token}` },
  });
  assert.equal(staleOnlyRes.status, 200);
  const staleOnlyBody = (await staleOnlyRes.json()) as { authenticated: boolean };
  assert.equal(staleOnlyBody.authenticated, false);

  // 4. Tab B sends stale Bearer header + fresh browser Cookie -> falls back to Cookie and heals X-Session-Token
  const healedRes = await fetch(`${baseUrl}/api/auth/session`, {
    headers: {
      Authorization: `Bearer ${created.token}`,
      Cookie: `larasv2_session=${encodeURIComponent(rotatedToken)}`,
      'X-Requested-With': 'LarasApp',
    },
  });
  assert.equal(healedRes.status, 200);
  assert.equal(healedRes.headers.get('X-Session-Token'), rotatedToken);
  const healedBody = (await healedRes.json()) as { authenticated: boolean; token?: string; user?: { id: string } };
  assert.equal(healedBody.authenticated, true);
  assert.equal(healedBody.user?.id, userId);
  assert.equal(healedBody.token, rotatedToken);

  // 5. Logout with stale Bearer + valid Cookie revokes the cookie session too
  const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${created.token}`,
      Cookie: `larasv2_session=${encodeURIComponent(rotatedToken)}`,
      'X-Requested-With': 'LarasApp',
    },
  });
  assert.equal(logoutRes.status, 200);
  const afterLogout = await sessionsRepo.getAndRenewSession(rotatedToken, { rotate: false });
  assert.equal(afterLogout, null);
});
