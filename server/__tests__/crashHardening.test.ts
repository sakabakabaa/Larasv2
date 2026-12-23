import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.SUPPORT_HASH_KEY = 'crash-hardening-test-key';
delete process.env.DATABASE_URL;

const PASSWORD = 'ValidPass123!';
const JSON_HEADERS = { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' };

async function listen(server: http.Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

/** Sends a hand-written upgrade request and returns the first response line ('' when the socket just closes). */
function rawUpgrade(port: number, path: string, headers: Record<string, string> = {}): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    const socket = net.connect(port, '127.0.0.1', () => {
      const lines = Object.entries({ Host: `127.0.0.1:${port}`, ...headers }).map(([k, v]) => `${k}: ${v}`);
      socket.write(
        `GET ${path} HTTP/1.1\r\n${lines.join('\r\n')}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
          'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n'
      );
    });
    socket.on('data', (chunk) => {
      data += String(chunk);
      socket.destroy();
    });
    socket.on('error', () => {});
    socket.on('close', () => resolve(data.split('\r\n')[0]));
    socket.setTimeout(3000, () => socket.destroy());
  });
}

test('parseCookies keeps a malformed cookie as raw text instead of throwing', async () => {
  const { parseCookies } = await import('../security.ts');
  assert.deepEqual(parseCookies('x=%; ok=a%20b'), { x: '%', ok: 'a b' });
});

test('chat WebSocket survives hostile clients', async (t) => {
  const [{ handleChatConnection }, { attachChatUpgrade }, { runMigrations }] = await Promise.all([
    import('../../server.ts'),
    import('../chatUpgrade.ts'),
    import('../db/client.ts'),
  ]);
  await runMigrations();
  let shuttingDown = false;
  const server = http.createServer((_req, res) => res.end('ok'));
  const chat = attachChatUpgrade({
    httpServer: server,
    onConnection: handleChatConnection,
    isShuttingDown: () => shuttingDown,
    isOriginAllowed: (origin) => origin === 'https://laras.test',
    closeUnknownPaths: true,
    heartbeatMs: 60,
  });
  const port = await listen(server);
  const alive = async () => assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);

  await t.test('oversized frame closes only that socket', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`);
    ws.on('error', () => {});
    ws.on('open', () => ws.send('x'.repeat(70_000)));
    await new Promise((resolve) => ws.on('close', resolve));
    await alive();
  });
  await t.test('malformed cookie still upgrades as signed out', async () => {
    assert.match(await rawUpgrade(port, '/ws/chat', { Cookie: 'x=%' }), /101/);
    await alive();
  });
  await t.test('unparseable URL and unknown path are refused', async () => {
    assert.match(await rawUpgrade(port, '//'), /404/);
    assert.match(await rawUpgrade(port, '/other'), /404/);
    await alive();
  });
  await t.test('another site is refused, our own origin and header-less clients are accepted', async () => {
    assert.match(await rawUpgrade(port, '/ws/chat', { Origin: 'https://evil.test' }), /403/);
    assert.match(await rawUpgrade(port, '/ws/chat', { Origin: 'https://laras.test' }), /101/);
    assert.match(await rawUpgrade(port, '/ws/chat'), /101/);
  });
  await t.test('a peer that stops answering pings is dropped', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, { autoPong: false });
    const closed = new Promise((resolve) => ws.on('close', () => resolve('closed')));
    const result = await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve('open'), 1500))]);
    ws.terminate();
    assert.equal(result, 'closed');
  });
  await t.test('upgrades are refused while shutting down', async () => {
    shuttingDown = true;
    assert.match(await rawUpgrade(port, '/ws/chat'), /503/);
  });

  chat.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

test('AI routes answer 400 for wrong input types instead of rejecting unhandled', async () => {
  const [{ app }, { getDb, runMigrations }, schema, { hashPassword }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../security.ts'),
  ]);
  await runMigrations();
  const db = getDb();
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' }).onConflictDoNothing();
  await db.insert(schema.users).values([
    { id: 'ch-lec', role: 'dosen', name: 'Lecturer', email: 'ch-lec@example.test', initials: 'LE', passwordHash: hashPassword(PASSWORD) },
    { id: 'ch-stu', role: 'mahasiswa', name: 'Student', email: 'ch-stu@example.test', nim: '30990001', initials: 'ST', passwordHash: hashPassword(PASSWORD) },
  ]);
  const server = http.createServer(app);
  const port = await listen(server);
  const call = async (path: string, body: unknown, token?: string) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    return { status: res.status, body: (await res.json()) as { token?: string } };
  };
  try {
    const login = async (identifier: string) => (await call('/api/auth/login', { identifier, password: PASSWORD })).body.token;
    const lecturer = await login('ch-lec@example.test');
    const student = await login('ch-stu@example.test');
    assert.equal((await call('/api/ai/student-help', { mode: 'assistant', prompt: 123 }, student)).status, 400);
    assert.equal((await call('/api/ai/lecturer-assistant', { message: 123 }, lecturer)).status, 400);
    assert.equal((await call('/api/ai/lecturer-assistant/execute-action', { actionType: 'x', courseId: 5 }, lecturer)).status, 400);
    // String({ toString: 1 }) throws: the wrapper must turn it into a normal error response.
    for (const path of ['/api/ai/student/quick-practice', '/api/ai/student/chat']) {
      assert.equal((await call(path, { message: 'hi', courseId: { toString: 1 } }, student)).status, 500, path);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
