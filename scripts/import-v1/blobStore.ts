// Object storage used by stage 4. The default store is the v2 storage service (Supabase Storage private bucket), so
// keys, content types and checksums are exactly what a normal v2 upload produces. Tests inject an in-memory store.
import {
  isSupabaseStorageConfigured,
  statPrivateFileObject,
  uploadPrivateFileObject,
  type UploadedObjectMeta,
} from '../../server/storageService.ts';
import { ImportAbort } from './abort.ts';

export interface BlobKeyParams {
  courseId: string;
  fileId: string;
  fileName: string;
}

export interface BlobStore {
  /** Size of the stored object, or null when it does not exist. */
  stat(storagePath: string): Promise<{ sizeBytes: number } | null>;
  upload(p: BlobKeyParams & { buffer: Buffer; mimeType: string }): Promise<UploadedObjectMeta>;
}

/** The v2 storage service. Refuses to run without Supabase Storage so an import never writes to a local disk folder. */
export function createV2BlobStore(): BlobStore {
  if (!isSupabaseStorageConfigured()) {
    throw new ImportAbort('Stage 4 --commit needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_STORAGE_BUCKET (private bucket) in the environment.');
  }
  return { stat: statPrivateFileObject, upload: uploadPrivateFileObject };
}

/** Runs `fn` over `items` with at most `limit` in flight. Results keep the item order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length || 1)) }, worker));
  return out;
}
