import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { getServerConfig } from './config.ts';
import { sha256Hex } from './security.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEV_STORAGE_DIR = path.resolve(__dirname, '../.data/storage');

let _supabaseStorageClient: SupabaseClient | null = null;

function getSupabaseStorageClient(): { client: SupabaseClient; bucket: string } | null {
  const cfg = getServerConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseServiceRoleKey || !cfg.supabaseStorageBucket) {
    return null;
  }
  if (!_supabaseStorageClient) {
    // Server-side ONLY Supabase client using service role key strictly for Storage private bucket.
    // Never used for Auth or database queries, and never exposed to the browser.
    _supabaseStorageClient = createClient(cfg.supabaseUrl, cfg.supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return { client: _supabaseStorageClient, bucket: cfg.supabaseStorageBucket };
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'file.bin';
}

export interface UploadedObjectMeta {
  storagePath: string;
  sizeBytes: number;
  mimeType: string;
  checksumSha256: string;
}

/** Storage key of a library or attachment object: courses/<courseId>/<fileId>/<sanitized file name>. */
export function buildPrivateFileStoragePath(params: { courseId: string; fileId: string; fileName: string }): string {
  const safeName = sanitizeFileName(params.fileName);
  return `courses/${params.courseId.replace(/[^a-zA-Z0-9_-]/g, '')}/${params.fileId.replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  )}/${safeName}`;
}

/** True when uploads go to the Supabase Storage private bucket (not the development disk fallback). */
export function isSupabaseStorageConfigured(): boolean {
  return getSupabaseStorageClient() !== null;
}

/**
 * Size of an object in the private bucket, or null when it does not exist. Used by one-off tools to skip an upload
 * that is already there. Any other storage error throws. Only meaningful with Supabase Storage configured; the
 * development disk fallback is checked on disk.
 */
export async function statPrivateFileObject(storagePath: string): Promise<{ sizeBytes: number } | null> {
  const supa = getSupabaseStorageClient();
  if (supa) {
    const { data, error } = await supa.client.storage.from(supa.bucket).info(storagePath);
    if (error) {
      const e = error as { status?: number; statusCode?: string | number; code?: string };
      if (e.code === 'NoSuchKey' || e.status === 404 || e.statusCode === 404 || e.statusCode === '404') return null;
      throw new Error(`Storage lookup failed: ${error.message}`);
    }
    const size = Number((data as { size?: number } | null)?.size);
    return Number.isFinite(size) ? { sizeBytes: size } : null;
  }
  const fullPath = path.resolve(DEV_STORAGE_DIR, storagePath);
  if (!fullPath.startsWith(DEV_STORAGE_DIR + path.sep) || !fs.existsSync(fullPath)) return null;
  return { sizeBytes: fs.statSync(fullPath).size };
}

export async function uploadPrivateFileObject(params: {
  courseId: string;
  fileId: string;
  fileName: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<UploadedObjectMeta> {
  const storagePath = buildPrivateFileStoragePath(params);
  const checksumSha256 = sha256Hex(params.buffer);
  const sizeBytes = params.buffer.byteLength;

  const supa = getSupabaseStorageClient();
  if (supa) {
    const { error } = await supa.client.storage
      .from(supa.bucket)
      .upload(storagePath, params.buffer, {
        contentType: params.mimeType,
        upsert: true,
      });
    if (error) {
      throw new Error(`Storage upload failed: ${error.message}`);
    }
    return {
      storagePath,
      sizeBytes,
      mimeType: params.mimeType,
      checksumSha256,
    };
  }

  // Development-only local disk fallback when Supabase Storage env vars are not yet configured.
  const cfg = getServerConfig();
  if (cfg.isProduction) {
    throw new Error('Supabase Storage configuration is required in production.');
  }

  const destPath = path.resolve(DEV_STORAGE_DIR, storagePath);
  if (!destPath.startsWith(DEV_STORAGE_DIR + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, params.buffer);

  return {
    storagePath,
    sizeBytes,
    mimeType: params.mimeType,
    checksumSha256,
  };
}

/** Storage key for a user's profile avatar: avatars/<userId>/<fileId>.<ext>. */
export function buildPrivateAvatarStoragePath(params: {
  userId: string;
  fileId: string;
  ext: 'png' | 'jpg' | 'webp';
}): string {
  const safeUser = params.userId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFile = params.fileId.replace(/[^a-zA-Z0-9_-]/g, '');
  return `avatars/${safeUser || 'user'}/${safeFile || 'avatar'}.${params.ext}`;
}

export async function uploadPrivateAvatarObject(params: {
  userId: string;
  fileId: string;
  ext: 'png' | 'jpg' | 'webp';
  buffer: Buffer;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
}): Promise<UploadedObjectMeta> {
  const storagePath = buildPrivateAvatarStoragePath(params);
  const checksumSha256 = sha256Hex(params.buffer);
  const sizeBytes = params.buffer.byteLength;

  const supa = getSupabaseStorageClient();
  if (supa) {
    const { error } = await supa.client.storage
      .from(supa.bucket)
      .upload(storagePath, params.buffer, {
        contentType: params.mimeType,
        upsert: true,
      });
    if (error) {
      throw new Error(`Storage upload failed: ${error.message}`);
    }
    return {
      storagePath,
      sizeBytes,
      mimeType: params.mimeType,
      checksumSha256,
    };
  }

  const cfg = getServerConfig();
  if (cfg.isProduction) {
    throw new Error('Supabase Storage configuration is required in production.');
  }

  const destPath = path.resolve(DEV_STORAGE_DIR, storagePath);
  if (!destPath.startsWith(DEV_STORAGE_DIR + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, params.buffer);

  return {
    storagePath,
    sizeBytes,
    mimeType: params.mimeType,
    checksumSha256,
  };
}

export async function deletePrivateFileObject(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  const supa = getSupabaseStorageClient();
  if (supa) {
    await supa.client.storage.from(supa.bucket).remove([storagePath]).catch(() => {});
    return;
  }
  const fullPath = path.resolve(DEV_STORAGE_DIR, storagePath);
  if (fullPath.startsWith(DEV_STORAGE_DIR + path.sep) && fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}

export interface DetectedImageFormat {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  ext: 'png' | 'jpg' | 'webp';
}

/**
 * Verifies image payload magic bytes against PNG, JPEG, or WebP signatures.
 * Returns null for any unrecognized or spoofed payload (e.g., SVG, HTML, scripts).
 */
export function detectSafeImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }
  return null;
}

export async function readPrivateFileObject(
  storagePath: string | null | undefined
): Promise<Buffer | null> {
  if (!storagePath) return null;
  const supa = getSupabaseStorageClient();
  if (supa) {
    const { data, error } = await supa.client.storage
      .from(supa.bucket)
      .download(storagePath);
    if (error || !data) return null;
    const ab = await data.arrayBuffer();
    return Buffer.from(ab);
  }
  const fullPath = path.resolve(DEV_STORAGE_DIR, storagePath);
  if (!fullPath.startsWith(DEV_STORAGE_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return null;
  }
  return fs.readFileSync(fullPath);
}

/**
 * The Storage client reaches Storage over the internal network (SUPABASE_URL=http://gateway), so the signed URL it
 * returns names that internal host, which a browser cannot reach. When STORAGE_PUBLIC_URL is set, swap the origin for
 * the public one (the signed path and token are untouched). Without it the URL is returned unchanged.
 */
export function rewriteSignedUrlOrigin(signedUrl: string, publicBase: string | undefined): string {
  const base = publicBase?.trim().replace(/\/+$/, '');
  if (!base) return signedUrl;
  try {
    const u = new URL(signedUrl);
    return `${base}${u.pathname}${u.search}`;
  } catch {
    return signedUrl;
  }
}

/**
 * Generates a short-lived signed download URL (default 120 seconds).
 * In production/Supabase mode, calls Supabase Storage createSignedUrl.
 * In local dev mode, returns a short-lived HMAC-signed server route URL.
 */
export async function createSignedDownloadUrl(params: {
  storagePath: string;
  fileName: string;
  mimeType: string;
  expiresInSeconds?: number;
  fileId?: string;
  studentUserId?: string;
}): Promise<{ signedUrl: string; expiresAt: string }> {
  const ttl = params.expiresInSeconds ?? 120;
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  const supa = getSupabaseStorageClient();
  if (supa) {
    const { data, error } = await supa.client.storage
      .from(supa.bucket)
      .createSignedUrl(params.storagePath, ttl, {
        download: params.fileName,
      });
    if (error || !data?.signedUrl) {
      throw new Error(`Could not generate signed download URL: ${error?.message ?? 'unknown'}`);
    }
    return { signedUrl: rewriteSignedUrlOrigin(data.signedUrl, process.env.STORAGE_PUBLIC_URL), expiresAt };
  }

  const cfg = getServerConfig();
  const payloadObj: {
    p: string;
    n: string;
    m: string;
    exp: number;
    fid?: string;
    uid?: string;
  } = {
    p: params.storagePath,
    n: sanitizeFileName(params.fileName),
    m: params.mimeType,
    exp: Math.floor(Date.now() / 1000) + ttl,
  };
  if (params.fileId) payloadObj.fid = params.fileId;
  if (params.studentUserId) payloadObj.uid = params.studentUserId;
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', cfg.devSigningSecret)
    .update(payloadB64)
    .digest('base64url');
  const token = `${payloadB64}.${sig}`;
  return {
    signedUrl: `/api/files/signed/${encodeURIComponent(token)}`,
    expiresAt,
  };
}

export function verifyAndReadDevSignedFile(token: string): {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  fileId?: string;
  studentUserId?: string;
} | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const cfg = getServerConfig();
  const expectedSig = crypto
    .createHmac('sha256', cfg.devSigningSecret)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  let parsed: { p: string; n: string; m: string; exp: number; fid?: string; uid?: string };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }

  const fullPath = path.resolve(DEV_STORAGE_DIR, parsed.p);
  if (!fullPath.startsWith(DEV_STORAGE_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return null;
  }

  return {
    buffer: fs.readFileSync(fullPath),
    fileName: parsed.n,
    mimeType: parsed.m || 'application/octet-stream',
    fileId: typeof parsed.fid === 'string' ? parsed.fid : undefined,
    studentUserId: typeof parsed.uid === 'string' ? parsed.uid : undefined,
  };
}
