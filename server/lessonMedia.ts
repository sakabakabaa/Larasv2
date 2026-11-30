// Authenticated static files for imported LARAS v1 lesson media (`/media/lessons/<id>/<file>`).
// The directory comes from LESSON_MEDIA_DIR (a read-only mount on the VPS). Unset or missing: every request is a 404.
// Only media file types are served; no directory listing, no dotfiles, no redirects, no path traversal. Range requests work
// (express.static), so a browser can seek in a video. The caller mounts it behind the session check.
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';

const MEDIA_EXTENSIONS = new Set(['.mp4', '.webm', '.m4v', '.mov', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp3', '.m4a', '.ogg', '.wav', '.vtt']);

/** `getDir` is read on every request so the setting can change without a restart (and tests can set it). */
export function createLessonMediaHandler(getDir: () => string | undefined = () => process.env.LESSON_MEDIA_DIR): RequestHandler {
  const statics = new Map<string, RequestHandler>();
  const staticFor = (dir: string): RequestHandler => {
    let handler = statics.get(dir);
    if (!handler) {
      handler = express.static(dir, {
        dotfiles: 'ignore',
        index: false,
        redirect: false,
        fallthrough: true,
        etag: true,
        setHeaders(res) {
          // Signed-in students only: never cached by a shared proxy.
          res.setHeader('Cache-Control', 'private, max-age=3600');
          res.setHeader('X-Content-Type-Options', 'nosniff');
        },
      });
      statics.set(dir, handler);
    }
    return handler;
  };
  const notFound = (res: Response): void => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(404).json({ error: 'Not found.' });
  };

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res);
    const configured = getDir()?.trim();
    if (!configured) return notFound(res);
    const dir = path.resolve(configured);
    try {
      if (!fs.statSync(dir).isDirectory()) return notFound(res);
    } catch {
      return notFound(res);
    }
    let rel: string;
    try {
      rel = decodeURIComponent(req.path);
    } catch {
      return notFound(res);
    }
    const parts = rel.split('/').filter(Boolean);
    if (
      parts.length === 0 ||
      rel.includes('\0') ||
      rel.includes('\\') ||
      parts.some((p) => p === '..' || p === '.' || p.startsWith('.')) ||
      !MEDIA_EXTENSIONS.has(path.extname(parts[parts.length - 1]).toLowerCase())
    ) {
      return notFound(res);
    }
    return staticFor(dir)(req, res, (err?: unknown) => (err ? next(err) : notFound(res)));
  };
}
