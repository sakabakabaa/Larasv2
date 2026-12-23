import express, { type Express } from 'express';
import path from 'path';

/** Serves the built web app: its files, then the app shell for every page address. */
export function serveBuiltApp(app: Express, distDir: string): void {
  app.use(
    express.static(distDir, {
      setHeaders(res, filePath) {
        const rel = path.relative(distDir, filePath).split(path.sep).join('/');
        if (rel === 'index.html') {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (rel.startsWith('assets/')) {
          // Vite fingerprints these file names, so they never change under the same URL.
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    })
  );
  // A screen file from an older version is gone, not a page: the shell here would be cached as script.
  app.use('/assets', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).type('text/plain').send('Not found');
  });
  // Express 4 pattern: any non-API, non-socket GET gets the app shell so deep links and reloads work.
  app.get(/^\/(?!api\/|ws\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}
