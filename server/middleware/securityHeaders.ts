import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export interface SecurityHeaderOptions {
  isProduction: boolean;
  /** Supabase project URL; its origin is allowed for signed file downloads. */
  supabaseUrl?: string | null;
  /**
   * CSP source expressions (`'sha256-...'`) for the inline scripts in index.html.
   * Mutable on purpose: the server fills it once at startup, after the middleware
   * is already registered, so API routes registered earlier still get the headers.
   */
  inlineScriptHashes?: string[];
}

/** Returns `'sha256-...'` CSP sources for every inline (no `src`) script in an HTML document. */
export function hashInlineScripts(html: string): string[] {
  const hashes: string[] = [];
  const pattern = /<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const body = match[1];
    if (body.trim().length === 0) continue;
    hashes.push(`'sha256-${crypto.createHash('sha256').update(body).digest('base64')}'`);
  }
  return hashes;
}

function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

/**
 * Content-Security-Policy for the production single-page app.
 * Scripts: same origin plus the hashed inline theme bootstrap in index.html.
 * Styles allow inline because React sets `style` attributes and Tailwind output is same origin.
 * Images allow any https origin because course covers and avatars may be hosted elsewhere.
 */
export function buildContentSecurityPolicy(options: {
  host?: string | null;
  supabaseUrl?: string | null;
  inlineScriptHashes?: string[];
}): string {
  const connect = ["'self'"];
  // Older Safari does not treat 'self' as covering ws/wss, so name the chat socket explicitly.
  if (options.host && HOST_PATTERN.test(options.host)) {
    connect.push(`ws://${options.host}`, `wss://${options.host}`);
  }
  const supabaseOrigin = originOf(options.supabaseUrl);
  if (supabaseOrigin) connect.push(supabaseOrigin);

  const directives: string[] = [
    "default-src 'self'",
    `script-src 'self' ${(options.inlineScriptHashes ?? []).join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ];
  return directives.join('; ');
}

/**
 * Baseline browser hardening headers. HSTS and CSP are production only: the Vite dev server
 * needs inline scripts for hot reload and runs over plain http.
 */
export function securityHeaders(options: SecurityHeaderOptions) {
  return function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Microphone stays available to this origin for speaking practice; everything else is off.
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(self), geolocation=(), payment=(), usb=()'
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    if (options.isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000');
      res.setHeader(
        'Content-Security-Policy',
        buildContentSecurityPolicy({
          host: req.headers.host,
          supabaseUrl: options.supabaseUrl,
          inlineScriptHashes: options.inlineScriptHashes,
        })
      );
    }
    next();
  };
}
