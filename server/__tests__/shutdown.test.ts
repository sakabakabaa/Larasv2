import test from 'node:test';
import assert from 'node:assert/strict';
import { createShutdown } from '../shutdown.ts';

function setup(overrides: { closeError?: boolean; neverCloses?: boolean; timeoutMs?: number } = {}) {
  const events: string[] = [];
  const exits: number[] = [];
  const done = new Promise<void>((resolve) => {
    const shutdown = createShutdown({
      httpServer: {
        close(cb) {
          events.push('http.close');
          if (!overrides.neverCloses) setImmediate(() => cb?.());
        },
        closeIdleConnections() {
          events.push('http.closeIdle');
        },
      },
      closeWebSockets: () => events.push('ws.close'),
      closeDatabase: async () => {
        events.push('db.close');
        if (overrides.closeError) throw new Error('boom');
      },
      onShutdownStart: () => events.push('start'),
      log: () => {},
      exit: (code) => {
        exits.push(code);
        resolve();
      },
      timeoutMs: overrides.timeoutMs ?? 5_000,
    });
    shutdownRef.current = shutdown;
  });
  return { events, exits, done };
}
const shutdownRef: { current: ReturnType<typeof createShutdown> | null } = { current: null };

test('drains in order: start flag, http close, sockets, database, exit 0', async () => {
  const { events, exits, done } = setup();
  await shutdownRef.current!.shutdown('SIGTERM');
  await done;
  assert.deepEqual(events, ['start', 'http.close', 'http.closeIdle', 'ws.close', 'db.close']);
  assert.deepEqual(exits, [0]);
});

test('a second signal does not run shutdown twice', async () => {
  const { events, exits, done } = setup();
  const sd = shutdownRef.current!;
  await Promise.all([sd.shutdown('SIGTERM'), sd.shutdown('SIGINT')]);
  await done;
  assert.equal(events.filter((e) => e === 'start').length, 1);
  assert.deepEqual(exits, [0]);
  assert.equal(sd.hasStarted(), true);
});

test('database close failure exits 1', async () => {
  const { exits, done } = setup({ closeError: true });
  await shutdownRef.current!.shutdown('SIGTERM');
  await done;
  assert.deepEqual(exits, [1]);
});

test('forces exit 1 when requests never finish', async () => {
  const { exits, done } = setup({ neverCloses: true, timeoutMs: 20 });
  void shutdownRef.current!.shutdown('SIGTERM');
  await done;
  assert.deepEqual(exits, [1]);
});
