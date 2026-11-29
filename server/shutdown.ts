export interface ShutdownDeps {
  httpServer: {
    close(callback?: (err?: Error) => void): unknown;
    closeIdleConnections?: () => void;
  };
  /** Closes chat sockets so the HTTP server can finish closing. */
  closeWebSockets: () => void;
  closeDatabase: () => Promise<void>;
  /** Called first, so the health endpoint can start answering 503 and the load balancer drains. */
  onShutdownStart?: () => void;
  log?: (message: string) => void;
  exit?: (code: number) => void;
  /** Hard stop if in-flight requests do not finish. Default 25 seconds. */
  timeoutMs?: number;
}

/**
 * Graceful shutdown: stop accepting connections, let in-flight requests (for example a live-class
 * autosave) finish, close sockets and the database, then exit. A timer forces exit 1 if it hangs.
 */
export function createShutdown(deps: ShutdownDeps) {
  const log = deps.log ?? ((message: string) => console.log(message));
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  const timeoutMs = deps.timeoutMs ?? 25_000;
  let started = false;

  async function shutdown(signal: string): Promise<void> {
    if (started) return;
    started = true;
    log(`[Shutdown] ${signal} received, draining.`);
    deps.onShutdownStart?.();

    const timer = setTimeout(() => {
      log('[Shutdown] Timed out waiting for requests to finish, forcing exit.');
      exit(1);
    }, timeoutMs);
    timer.unref?.();

    try {
      const closed = new Promise<void>((resolve) => {
        // The callback also receives an error when the server was not listening; either way we are done.
        deps.httpServer.close(() => resolve());
      });
      deps.httpServer.closeIdleConnections?.();
      deps.closeWebSockets();
      await closed;
      await deps.closeDatabase();
      clearTimeout(timer);
      log('[Shutdown] Clean exit.');
      exit(0);
    } catch {
      clearTimeout(timer);
      log('[Shutdown] Error while closing, exiting.');
      exit(1);
    }
  }

  return { shutdown, hasStarted: () => started };
}
