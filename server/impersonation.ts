import { eq } from 'drizzle-orm';
import { getDb } from './db/client.ts';
import { isImpersonationEnabled } from './config.ts';
import { sessions, users } from './db/schema.ts';
import { appendAudit } from './repositories/auditRepo.ts';

export const STEP_UP_MAX_AGE_MS = 5 * 60 * 1000;
export const IMPERSONATION_DEFAULT_TTL_MINUTES = 15;
export const IMPERSONATION_MIN_TTL_MINUTES = 5;
export const IMPERSONATION_MAX_TTL_MINUTES = 60;

export const IMPERSONATION_READ_ONLY_ALLOWLIST: ReadonlySet<string> = new Set([
  '/api/admin/impersonation/stop',
  '/api/admin/impersonation/upgrade',
  '/api/admin/step-up',
  '/api/auth/logout',
  '/api/telemetry/client-error',
]);

export function isReadOnlyImpersonationAllowed(method: string, urlPath: string): boolean {
  const upperMethod = method.toUpperCase();
  if (upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS') {
    return true;
  }
  const pathOnly = urlPath.split('?')[0] || '/';
  const normalizedApiPath = pathOnly.startsWith('/api/')
    ? pathOnly
    : `/api${pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`}`;
  return IMPERSONATION_READ_ONLY_ALLOWLIST.has(normalizedApiPath);
}

export class ImpersonationError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ImpersonationError';
    this.status = status;
    this.code = code;
  }
}

export function clampImpersonationTtlMinutes(raw?: number): number {
  if (raw === undefined || raw === null || !Number.isFinite(raw)) {
    return IMPERSONATION_DEFAULT_TTL_MINUTES;
  }
  return Math.min(
    IMPERSONATION_MAX_TTL_MINUTES,
    Math.max(IMPERSONATION_MIN_TTL_MINUTES, Math.round(raw))
  );
}

function normalizeAndValidateReason(reason: unknown): string {
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  if (trimmed.length < 5 || trimmed.length > 500) {
    throw new ImpersonationError(
      400,
      'INVALID_REASON',
      'Alasan penyamaran wajib diisi (5–500 karakter).'
    );
  }
  return trimmed;
}

function normalizeTicketRef(ticketRef: unknown): string | null {
  if (typeof ticketRef !== 'string') return null;
  const trimmed = ticketRef.trim();
  return trimmed ? trimmed.slice(0, 120) : null;
}

export async function recordStepUp(sessionId: string, now: Date = new Date()): Promise<Date> {
  const db = getDb();
  const [updated] = await db
    .update(sessions)
    .set({ stepUpVerifiedAt: now, updatedAt: now })
    .where(eq(sessions.id, sessionId))
    .returning({ id: sessions.id, stepUpVerifiedAt: sessions.stepUpVerifiedAt });

  if (!updated) {
    throw new ImpersonationError(404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan.');
  }
  return updated.stepUpVerifiedAt ?? now;
}

export async function requireRecentStepUp(
  sessionId: string,
  maxAgeMs: number = STEP_UP_MAX_AGE_MS,
  now: Date = new Date()
): Promise<Date> {
  const db = getDb();
  const [sess] = await db
    .select({ stepUpVerifiedAt: sessions.stepUpVerifiedAt })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);

  if (!sess || !sess.stepUpVerifiedAt) {
    throw new ImpersonationError(
      403,
      'STEP_UP_REQUIRED',
      'Verifikasi ulang kata sandi diperlukan.'
    );
  }
  const ageMs = now.getTime() - sess.stepUpVerifiedAt.getTime();
  if (ageMs < 0 || ageMs > maxAgeMs) {
    throw new ImpersonationError(
      403,
      'STEP_UP_REQUIRED',
      'Verifikasi ulang kata sandi telah kedaluwarsa. Masukkan kata sandi Anda lagi.'
    );
  }
  return sess.stepUpVerifiedAt;
}

export interface ImpersonationTransitionResult {
  sessionId: string;
  adminId: string;
  targetUserId: string;
  mode: 'view' | 'full';
  reason: string;
  ticketRef: string | null;
  startedAt: Date;
  expiresAt: Date;
}

export async function startImpersonation(params: {
  sessionId: string;
  adminId: string;
  targetUserId: string;
  mode?: 'view' | 'full';
  reason: string;
  ticketRef?: string | null;
  ttlMinutes?: number;
  confirmDeactivated?: boolean;
  now?: Date;
}): Promise<ImpersonationTransitionResult> {
  if (!isImpersonationEnabled()) {
    throw new ImpersonationError(
      403,
      'IMPERSONATION_DISABLED',
      'Fitur penyamaran dinonaktifkan oleh konfigurasi server.'
    );
  }

  const now = params.now ?? new Date();
  const mode: 'view' | 'full' = params.mode === 'full' ? 'full' : 'view';
  const cleanReason = normalizeAndValidateReason(params.reason);
  const cleanTicketRef = normalizeTicketRef(params.ticketRef);
  const ttlMinutes = clampImpersonationTtlMinutes(params.ttlMinutes);
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
  const db = getDb();

  return await db.transaction(async (tx) => {
    const [sess] = await tx
      .select()
      .from(sessions)
      .where(eq(sessions.id, params.sessionId))
      .for('update');

    if (!sess) {
      throw new ImpersonationError(404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan.');
    }
    if (sess.userId !== params.adminId) {
      throw new ImpersonationError(
        403,
        'SESSION_ACTOR_MISMATCH',
        'Sesi ini bukan milik administrator yang sedang masuk.'
      );
    }

    const [admin] = await tx
      .select()
      .from(users)
      .where(eq(users.id, params.adminId))
      .limit(1);
    if (!admin || admin.role !== 'admin' || admin.status !== 'active') {
      throw new ImpersonationError(
        403,
        'ADMIN_REQUIRED',
        'Hanya administrator aktif yang dapat memulai penyamaran.'
      );
    }

    if (
      sess.impersonatingUserId &&
      sess.impersonationExpiresAt &&
      sess.impersonationExpiresAt.getTime() > now.getTime()
    ) {
      throw new ImpersonationError(
        409,
        'IMPERSONATION_ALREADY_ACTIVE',
        'Akhiri sesi penyamaran aktif terlebih dahulu sebelum menyamar sebagai pengguna lain.'
      );
    }

    if (params.targetUserId === admin.id) {
      throw new ImpersonationError(
        403,
        'CANNOT_IMPERSONATE_SELF',
        'Tidak dapat menyamar sebagai akun Anda sendiri.'
      );
    }

    const [target] = await tx
      .select()
      .from(users)
      .where(eq(users.id, params.targetUserId))
      .limit(1);
    if (!target) {
      throw new ImpersonationError(
        404,
        'TARGET_NOT_FOUND',
        'Akun pengguna target tidak ditemukan.'
      );
    }
    if (target.role === 'admin') {
      throw new ImpersonationError(
        403,
        'CANNOT_IMPERSONATE_ADMIN',
        'Tidak diizinkan menyamar sebagai akun administrator lain.'
      );
    }
    if (target.status === 'deactivated' && !params.confirmDeactivated) {
      throw new ImpersonationError(
        403,
        'TARGET_DEACTIVATED',
        'Akun ini telah dinonaktifkan. Konfirmasi diperlukan untuk melihatnya.'
      );
    }

    if (mode === 'full') {
      const verifiedAt = sess.stepUpVerifiedAt;
      if (
        !verifiedAt ||
        now.getTime() - verifiedAt.getTime() > STEP_UP_MAX_AGE_MS ||
        now.getTime() - verifiedAt.getTime() < 0
      ) {
        throw new ImpersonationError(
          403,
          'STEP_UP_REQUIRED',
          'Verifikasi ulang kata sandi diperlukan untuk masuk mode Kendali Penuh.'
        );
      }
    }

    await tx
      .update(sessions)
      .set({
        impersonatingUserId: target.id,
        impersonationMode: mode,
        impersonationReason: cleanReason,
        impersonationTicketRef: cleanTicketRef,
        impersonationStartedAt: now,
        impersonationExpiresAt: expiresAt,
        updatedAt: now,
      })
      .where(eq(sessions.id, sess.id));

    await appendAudit(
      {
        category: 'impersonation',
        actorId: admin.id,
        actorName: admin.name,
        actorRole: admin.role,
        action: mode === 'full' ? 'Started Full Impersonation' : 'Started View Impersonation',
        target: `${target.name} (${target.email})`,
        targetId: target.id,
        details: `Mode: ${mode}. Reason: ${cleanReason}${cleanTicketRef ? `. Ticket: ${cleanTicketRef}` : ''}${target.status === 'deactivated' ? ' (deactivated account confirmed)' : ''}. TTL: ${ttlMinutes}m.`,
        actedByAdminId: null,
        actedByAdminName: null,
      },
      tx
    );

    return {
      sessionId: sess.id,
      adminId: admin.id,
      targetUserId: target.id,
      mode,
      reason: cleanReason,
      ticketRef: cleanTicketRef,
      startedAt: now,
      expiresAt,
    };
  });
}

export async function upgradeToFull(params: {
  sessionId: string;
  adminId: string;
  reason: string;
  ticketRef?: string | null;
  ttlMinutes?: number;
  now?: Date;
}): Promise<ImpersonationTransitionResult> {
  if (!isImpersonationEnabled()) {
    throw new ImpersonationError(
      403,
      'IMPERSONATION_DISABLED',
      'Fitur penyamaran dinonaktifkan oleh konfigurasi server.'
    );
  }

  const now = params.now ?? new Date();
  const cleanReason = normalizeAndValidateReason(params.reason);
  const ttlMinutes = clampImpersonationTtlMinutes(params.ttlMinutes);
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
  const db = getDb();

  return await db.transaction(async (tx) => {
    const [sess] = await tx
      .select()
      .from(sessions)
      .where(eq(sessions.id, params.sessionId))
      .for('update');

    if (!sess) {
      throw new ImpersonationError(404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan.');
    }
    if (sess.userId !== params.adminId) {
      throw new ImpersonationError(
        403,
        'SESSION_ACTOR_MISMATCH',
        'Sesi ini bukan milik administrator yang sedang masuk.'
      );
    }
    if (!sess.impersonatingUserId) {
      throw new ImpersonationError(
        409,
        'IMPERSONATION_NOT_ACTIVE',
        'Tidak ada sesi penyamaran aktif untuk ditingkatkan.'
      );
    }
    if (!sess.impersonationExpiresAt || sess.impersonationExpiresAt.getTime() <= now.getTime()) {
      throw new ImpersonationError(
        409,
        'IMPERSONATION_EXPIRED',
        'Sesi penyamaran telah berakhir.'
      );
    }

    const verifiedAt = sess.stepUpVerifiedAt;
    if (
      !verifiedAt ||
      now.getTime() - verifiedAt.getTime() > STEP_UP_MAX_AGE_MS ||
      now.getTime() - verifiedAt.getTime() < 0
    ) {
      throw new ImpersonationError(
        403,
        'STEP_UP_REQUIRED',
        'Verifikasi ulang kata sandi diperlukan untuk meningkatkan ke Kendali Penuh.'
      );
    }

    const [admin] = await tx
      .select()
      .from(users)
      .where(eq(users.id, params.adminId))
      .limit(1);
    const [target] = await tx
      .select()
      .from(users)
      .where(eq(users.id, sess.impersonatingUserId))
      .limit(1);

    if (!admin || admin.role !== 'admin' || admin.status !== 'active') {
      throw new ImpersonationError(403, 'ADMIN_REQUIRED', 'Administrator access required.');
    }
    if (!target || target.role === 'admin') {
      throw new ImpersonationError(404, 'TARGET_NOT_FOUND', 'Target user not found.');
    }

    const nextTicketRef =
      params.ticketRef !== undefined
        ? normalizeTicketRef(params.ticketRef)
        : (sess.impersonationTicketRef ?? null);

    await tx
      .update(sessions)
      .set({
        impersonationMode: 'full',
        impersonationReason: cleanReason,
        impersonationTicketRef: nextTicketRef,
        impersonationExpiresAt: expiresAt,
        updatedAt: now,
      })
      .where(eq(sessions.id, sess.id));

    await appendAudit(
      {
        category: 'impersonation',
        actorId: admin.id,
        actorName: admin.name,
        actorRole: admin.role,
        action: 'Upgraded Impersonation to Full',
        target: `${target.name} (${target.email})`,
        targetId: target.id,
        details: `Reason: ${cleanReason}${nextTicketRef ? `. Ticket: ${nextTicketRef}` : ''}. TTL: ${ttlMinutes}m.`,
        actedByAdminId: null,
        actedByAdminName: null,
      },
      tx
    );

    return {
      sessionId: sess.id,
      adminId: admin.id,
      targetUserId: target.id,
      mode: 'full',
      reason: cleanReason,
      ticketRef: nextTicketRef,
      startedAt: sess.impersonationStartedAt ?? now,
      expiresAt,
    };
  });
}

export async function stopImpersonation(
  sessionId: string,
  options?: { now?: Date; reason?: string }
): Promise<{
  stopped: boolean;
  previousTargetUserId?: string;
  previousMode?: 'view' | 'full';
}> {
  const now = options?.now ?? new Date();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const [sess] = await tx
      .select()
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .for('update');

    if (!sess || !sess.impersonatingUserId) {
      return { stopped: false };
    }

    const previousTargetUserId = sess.impersonatingUserId;
    const previousMode: 'view' | 'full' = sess.impersonationMode === 'full' ? 'full' : 'view';
    const durationSec = sess.impersonationStartedAt
      ? Math.max(0, Math.round((now.getTime() - sess.impersonationStartedAt.getTime()) / 1000))
      : 0;

    const [admin] = await tx
      .select()
      .from(users)
      .where(eq(users.id, sess.userId))
      .limit(1);
    const [target] = await tx
      .select()
      .from(users)
      .where(eq(users.id, previousTargetUserId))
      .limit(1);

    await tx
      .update(sessions)
      .set({
        impersonatingUserId: null,
        impersonationMode: null,
        impersonationReason: null,
        impersonationTicketRef: null,
        impersonationStartedAt: null,
        impersonationExpiresAt: null,
        updatedAt: now,
      })
      .where(eq(sessions.id, sess.id));

    await appendAudit(
      {
        category: 'impersonation',
        actorId: admin?.id ?? sess.userId,
        actorName: admin?.name ?? 'Admin',
        actorRole: admin?.role ?? 'admin',
        action: 'Stopped Impersonation',
        target: target ? `${target.name} (${target.email})` : previousTargetUserId,
        targetId: previousTargetUserId,
        details: `Ended ${previousMode} impersonation after ${durationSec}s.${options?.reason ? ` Note: ${options.reason}` : ''}`,
        actedByAdminId: null,
        actedByAdminName: null,
      },
      tx
    );

    return {
      stopped: true,
      previousTargetUserId,
      previousMode,
    };
  });
}
