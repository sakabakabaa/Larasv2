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

export async function uploadPrivateFileObject(params: {
  courseId: string;
  fileId: string;
  fileName: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<UploadedObjectMeta> {
  const safeName = sanitizeFileName(params.fileName);
  const storagePath = `courses/${params.courseId.replace(/[^a-zA-Z0-9_-]/g, '')}/${params.fileId.replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  )}/${safeName}`;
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
    return { signedUrl: data.signedUrl, expiresAt };
  }

  const cfg = getServerConfig();
  const payloadObj = {
    p: params.storagePath,
    n: sanitizeFileName(params.fileName),
    m: params.mimeType,
    exp: Math.floor(Date.now() / 1000) + ttl,
  };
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

  let parsed: { p: string; n: string; m: string; exp: number };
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
  };
}
