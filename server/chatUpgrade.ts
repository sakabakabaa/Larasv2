import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';

export interface ChatUpgradeDeps {
  httpServer: http.Server;
  /** Runs for every accepted socket. A rejection closes that socket only. */
  onConnection: (ws: WebSocket, req: http.IncomingMessage) => Promise<void>;
  isShuttingDown: () => boolean;
  /** Called only when the client sends an Origin header (browsers always do). */
  isOriginAllowed: (origin: string, req: http.IncomingMessage) => boolean;
  /** Refuse other upgrade paths. Off in development, where Vite's HMR socket shares the server. */
  closeUnknownPaths: boolean;
  heartbeatMs?: number;
}

const REASONS: Record<number, string> = { 403: 'Forbidden', 404: 'Not Found', 503: 'Service Unavailable' };

function refuse(socket: Duplex, status: number): void {
  socket.end(`HTTP/1.1 ${status} ${REASONS[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/**
 * Accepts `/ws/chat` upgrades. Everything here handles input from clients that may not be signed in, so no
 * error may escape: an uncaught one would stop the whole server.
 */
export function attachChatUpgrade(deps: ChatUpgradeDeps): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const awaitingPong = new WeakSet<WebSocket>();

  deps.httpServer.on('upgrade', (req, socket, head) => {
    if ((req.url ?? '').split('?')[0] !== '/ws/chat') {
      if (deps.closeUnknownPaths) {
        socket.on('error', () => socket.destroy());
        refuse(socket, 404);
      }
      return;
    }
    socket.on('error', () => socket.destroy());
    if (deps.isShuttingDown()) return refuse(socket, 503);
    const origin = req.headers.origin;
    if (origin && !deps.isOriginAllowed(origin, req)) return refuse(socket, 403);

    wss.handleUpgrade(req, socket, head, (ws) => {
      // Oversized or malformed frames arrive as an 'error' event.
      ws.on('error', () => ws.terminate());
      ws.on('pong', () => awaitingPong.delete(ws));
      deps.onConnection(ws, req).catch(() => {
        console.error('Chat socket setup failed.');
        ws.close(1011);
      });
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (awaitingPong.has(ws)) {
        ws.terminate();
        continue;
      }
      awaitingPong.add(ws);
      ws.ping();
    }
  }, deps.heartbeatMs ?? 30_000);
  heartbeat.unref();
  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}
