import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { auditLogs, credentialChangeNotices, sessions, users } from '../db/schema.ts';
import type { CredentialChangeKind } from '../mailer.ts';
import {
  generateSecureToken,
  generateTemporaryPassword,
  hashPassword,
  maskEmail,
  sha256Hex,
} from '../security.ts';
import { appendAudit } from './auditRepo.ts';
import { mapUserRow, type ServerUser } from './usersRepo.ts';

export const REVERT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const ADMIN_MIN_PASSWORD_LEN = 12;

export class AdminAccountError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AdminAccountError';
    this.status = status;
    this.code = code;
  }
}

export function validateAdminReason(reason: unknown): string {
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  if (trimmed.length < 5 || trimmed.length > 500) {
    throw new AdminAccountError(
      400,
      'INVALID_REASON',
      'Alasan wajib diisi (5–500 karakter).'
    );
  }
  return trimmed;
}

export function validateRevertTokenFormat(token: unknown): string {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(trimmed)) {
    throw new AdminAccountError(
      400,
      'INVALID_REVERT_TOKEN',
      'Format tautan pemulihan tidak valid.'
    );
  }
  return trimmed;
}

async function lockTargetForAdminMutation(
  tx: Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0],
  adminId: string,
  targetUserId: string
): Promise<typeof users.$inferSelect> {
  if (!targetUserId || typeof targetUserId !== 'string') {
    throw new AdminAccountError(400, 'INVALID_TARGET', 'ID pengguna target wajib diisi.');
  }
  if (targetUserId === adminId) {
    throw new AdminAccountError(
      403,
      'CANNOT_TARGET_SELF',
      'Tidak dapat mengubah kredensial atau status akun Anda sendiri melalui endpoint ini.'
    );
  }

  const [target] = await tx
    .select()
    .from(users)
    .where(eq(users.id, targetUserId))
    .for('update');

  if (!target) {
    throw new AdminAccountError(404, 'TARGET_NOT_FOUND', 'Akun pengguna target tidak ditemukan.');
  }
  if (target.role === 'admin') {
    throw new AdminAccountError(
      403,
      'CANNOT_TARGET_ADMIN',
      'Tidak diizinkan mengubah akun administrator lain.'
    );
  }
  return target;
}

async function clearTargetImpersonationsTx(
  tx: Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0],
  targetUserId: string,
  now: Date
): Promise<number> {
  const cleared = await tx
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
    .where(eq(sessions.impersonatingUserId, targetUserId))
    .returning({ id: sessions.id });
  return cleared.length;
}

async function revokeTargetSessionsTx(
  tx: Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0],
  targetUserId: string
): Promise<number> {
  const deleted = await tx
    .delete(sessions)
    .where(eq(sessions.userId, targetUserId))
    .returning({ id: sessions.id });
  return deleted.length;
}

async function insertNoticeTx(
  tx: Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0],
  params: {
    targetUserId: string;
    actedByAdminId: string | null;
    actedByAdminName: string | null;
    changeKind: CredentialChangeKind;
    previousEmail?: string | null;
    previousEmailVerified?: boolean | null;
    previousRecoveryEmail?: string | null;
    previousRecoveryEmailVerified?: boolean | null;
    previousPasswordHash?: string | null;
    previousPasswordHashAlgo?: string | null;
    previousStatus?: string | null;
    reason?: string | null;
    now: Date;
  }
): Promise<{ noticeId: string; rawRevertToken: string; expiresAt: Date }> {
  const rawRevertToken = generateSecureToken(32); // 256-bit random token
  const revertTokenHash = sha256Hex(rawRevertToken);
  const noticeId = `ccn-${generateSecureToken(12)}`;
  const expiresAt = new Date(params.now.getTime() + REVERT_TOKEN_TTL_MS);

  await tx.insert(credentialChangeNotices).values({
    id: noticeId,
    targetUserId: params.targetUserId,
    actedByAdminId: params.actedByAdminId,
    actedByAdminName: params.actedByAdminName,
    changeKind: params.changeKind,
    revertTokenHash,
    previousEmail: params.previousEmail ?? null,
    previousEmailVerified: params.previousEmailVerified ?? null,
    previousRecoveryEmail: params.previousRecoveryEmail ?? null,
    previousRecoveryEmailVerified: params.previousRecoveryEmailVerified ?? null,
    previousPasswordHash: params.previousPasswordHash ?? null,
    previousPasswordHashAlgo: params.previousPasswordHashAlgo ?? null,
    previousStatus: params.previousStatus ?? null,
    reason: params.reason ?? null,
    expiresAt,
    usedAt: null,
    createdAt: params.now,
    updatedAt: params.now,
  });

  return { noticeId, rawRevertToken, expiresAt };
}

export async function adminChangeUserEmail(params: {
  admin: ServerUser;
  targetUserId: string;
  newEmail: unknown;
  reason: unknown;
  now?: Date;
}): Promise<{
  user: ServerUser;
  oldEmail: string;
  newEmail: string;
  rawRevertToken: string;
  sessionsRevoked: number;
  changedAt: Date;
  cleanReason: string;
}> {
  const cleanEmail = typeof params.newEmail === 'string' ? params.newEmail.trim().toLowerCase() : '';
  if (!cleanEmail || cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new AdminAccountError(400, 'INVALID_EMAIL', 'Format alamat email tidak valid.');
  }
  const cleanReason = validateAdminReason(params.reason);
  const now = params.now ?? new Date();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const target = await lockTargetForAdminMutation(tx, params.admin.id, params.targetUserId);

    if (target.email.toLowerCase() === cleanEmail) {
      throw new AdminAccountError(400, 'EMAIL_UNCHANGED', 'Email baru sama dengan email saat ini.');
    }

    const [conflict] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(sql`lower(${users.email}) = ${cleanEmail}`, ne(users.id, target.id)))
      .limit(1);

    if (conflict) {
      throw new AdminAccountError(409, 'EMAIL_TAKEN', 'Alamat email sudah digunakan oleh akun lain.');
    }

    const [updated] = await tx
      .update(users)
      .set({
        email: cleanEmail,
        emailVerified: false,
        updatedAt: now,
      })
      .where(eq(users.id, target.id))
      .returning();

    const { rawRevertToken } = await insertNoticeTx(tx, {
      targetUserId: target.id,
      actedByAdminId: params.admin.id,
      actedByAdminName: params.admin.name,
      changeKind: 'email',
      previousEmail: target.email,
      previousEmailVerified: target.emailVerified,
      reason: cleanReason,
      now,
    });

    const sessionsRevoked = await revokeTargetSessionsTx(tx, target.id);

    await appendAudit(
      {
        category: 'admin',
        actorId: params.admin.id,
        actorName: params.admin.name,
        actorRole: params.admin.role,
        action: 'Admin Changed Email',
        target: `${target.name} (${maskEmail(cleanEmail)})`,
        targetId: target.id,
        details: `Email changed from ${maskEmail(target.email)} to ${maskEmail(cleanEmail)}. Actor: ${params.admin.name} (${params.admin.id}), Subject: ${target.name} (${target.id}). Sessions revoked: ${sessionsRevoked}. Reason: ${cleanReason}`,
        actedByAdminId: params.admin.id,
        actedByAdminName: params.admin.name,
      },
      tx
    );

    return {
      user: mapUserRow(updated),
      oldEmail: target.email,
      newEmail: cleanEmail,
      rawRevertToken,
      sessionsRevoked,
      changedAt: now,
      cleanReason,
    };
  });
}

export async function adminChangeUserPassword(params: {
  admin: ServerUser;
  targetUserId: string;
  mode?: unknown;
  password?: unknown;
  mustChangePassword?: unknown;
  reason: unknown;
  now?: Date;
}): Promise<{
  user: ServerUser;
  mode: 'temporary' | 'set';
  temporaryPassword?: string;
  mustChangePassword: boolean;
  noticeEmail: string;
  rawRevertToken: string;
  sessionsRevoked: number;
  changedAt: Date;
  cleanReason: string;
}> {
  const modeRaw = params.mode === undefined ? 'temporary' : params.mode;
  if (modeRaw !== 'temporary' && modeRaw !== 'set') {
    throw new AdminAccountError(400, 'INVALID_MODE', 'Mode kata sandi harus "temporary" atau "set".');
  }
  const mode: 'temporary' | 'set' = modeRaw;

  let effectivePassword: string;
  let mustChangePassword = true;
  if (mode === 'set') {
    if (
      typeof params.password !== 'string' ||
      params.password.length < ADMIN_MIN_PASSWORD_LEN ||
      params.password.length > 200
    ) {
      throw new AdminAccountError(
        400,
        'WEAK_PASSWORD',
        `Kata sandi baru minimal ${ADMIN_MIN_PASSWORD_LEN} karakter.`
      );
    }
    effectivePassword = params.password;
    mustChangePassword =
      typeof params.mustChangePassword === 'boolean' ? params.mustChangePassword : true;
  } else {
    effectivePassword = generateTemporaryPassword();
    mustChangePassword = true;
  }

  const cleanReason = validateAdminReason(params.reason);
  const now = params.now ?? new Date();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const target = await lockTargetForAdminMutation(tx, params.admin.id, params.targetUserId);

    const [updated] = await tx
      .update(users)
      .set({
        passwordHash: hashPassword(effectivePassword),
        passwordHashAlgo: 'scrypt',
        mustChangePassword,
        updatedAt: now,
      })
      .where(eq(users.id, target.id))
      .returning();

    const { rawRevertToken } = await insertNoticeTx(tx, {
      targetUserId: target.id,
      actedByAdminId: params.admin.id,
      actedByAdminName: params.admin.name,
      changeKind: 'password',
      previousPasswordHash: target.passwordHash,
      previousPasswordHashAlgo: target.passwordHashAlgo,
      reason: cleanReason,
      now,
    });

    const sessionsRevoked = await revokeTargetSessionsTx(tx, target.id);

    await appendAudit(
      {
        category: 'admin',
        actorId: params.admin.id,
        actorName: params.admin.name,
        actorRole: params.admin.role,
        action: 'Admin Changed Password',
        target: `${target.name} (${maskEmail(target.email)})`,
        targetId: target.id,
        details: `Password updated (mode=${mode}, mustChangePassword=${mustChangePassword}). Actor: ${params.admin.name} (${params.admin.id}), Subject: ${target.name} (${target.id}). Sessions revoked: ${sessionsRevoked}. Reason: ${cleanReason}`,
        actedByAdminId: params.admin.id,
        actedByAdminName: params.admin.name,
      },
      tx
    );

    const noticeEmail =
      target.recoveryEmail && target.recoveryEmailVerified ? target.recoveryEmail : target.email;

    return {
      user: mapUserRow(updated),
      mode,
      ...(mode === 'temporary' ? { temporaryPassword: effectivePassword } : {}),
      mustChangePassword,
      noticeEmail,
      rawRevertToken,
      sessionsRevoked,
      changedAt: now,
      cleanReason,
    };
  });
}

export async function adminDeactivateUser(params: {
  admin: ServerUser;
  targetUserId: string;
  reason: unknown;
  now?: Date;
}): Promise<{
  user: ServerUser;
  noticeEmail: string;
  rawRevertToken: string;
  sessionsRevoked: number;
  impersonationsCleared: number;
  changedAt: Date;
  cleanReason: string;
}> {
  const cleanReason = validateAdminReason(params.reason);
  const now = params.now ?? new Date();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const target = await lockTargetForAdminMutation(tx, params.admin.id, params.targetUserId);
    if (target.status === 'deactivated') {
      throw new AdminAccountError(409, 'ALREADY_DEACTIVATED', 'Akun pengguna sudah dinonaktifkan.');
    }

    const [updated] = await tx
      .update(users)
      .set({
        status: 'deactivated',
        deactivatedAt: now,
        deactivatedBy: params.admin.id,
        updatedAt: now,
      })
      .where(eq(users.id, target.id))
      .returning();

    const { rawRevertToken } = await insertNoticeTx(tx, {
      targetUserId: target.id,
      actedByAdminId: params.admin.id,
      actedByAdminName: params.admin.name,
      changeKind: 'deactivate',
      previousStatus: target.status,
      reason: cleanReason,
      now,
    });

    const sessionsRevoked = await revokeTargetSessionsTx(tx, target.id);
    const impersonationsCleared = await clearTargetImpersonationsTx(tx, target.id, now);

    await appendAudit(
      {
        category: 'admin',
        actorId: params.admin.id,
        actorName: params.admin.name,
        actorRole: params.admin.role,
        action: 'Admin Deactivated User',
        target: `${target.name} (${maskEmail(target.email)})`,
        targetId: target.id,
        details: `Deactivated account. Actor: ${params.admin.name} (${params.admin.id}), Subject: ${target.name} (${target.id}). Sessions revoked: ${sessionsRevoked}, impersonations cleared: ${impersonationsCleared}. Reason: ${cleanReason}`,
        actedByAdminId: params.admin.id,
        actedByAdminName: params.admin.name,
      },
      tx
    );

    const noticeEmail =
      target.recoveryEmail && target.recoveryEmailVerified ? target.recoveryEmail : target.email;

    return {
      user: mapUserRow(updated),
      noticeEmail,
      rawRevertToken,
      sessionsRevoked,
      impersonationsCleared,
      changedAt: now,
      cleanReason,
    };
  });
}

export async function adminReactivateUser(params: {
  admin: ServerUser;
  targetUserId: string;
  reason: unknown;
  now?: Date;
}): Promise<{
  user: ServerUser;
  noticeEmail: string;
  changedAt: Date;
  cleanReason: string;
}> {
  const cleanReason = validateAdminReason(params.reason);
  const now = params.now ?? new Date();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const target = await lockTargetForAdminMutation(tx, params.admin.id, params.targetUserId);
    if (target.status === 'active') {
      throw new AdminAccountError(409, 'ALREADY_ACTIVE', 'Akun pengguna sudah berstatus aktif.');
    }

    const [updated] = await tx
      .update(users)
      .set({
        status: 'active',
        deactivatedAt: null,
        deactivatedBy: null,
        updatedAt: now,
      })
      .where(eq(users.id, target.id))
      .returning();

    await appendAudit(
      {
        category: 'admin',
        actorId: params.admin.id,
        actorName: params.admin.name,
        actorRole: params.admin.role,
        action: 'Admin Reactivated User',
        target: `${target.name} (${maskEmail(target.email)})`,
        targetId: target.id,
        details: `Reactivated account. Actor: ${params.admin.name} (${params.admin.id}), Subject: ${target.name} (${target.id}). Reason: ${cleanReason}`,
        actedByAdminId: params.admin.id,
        actedByAdminName: params.admin.name,
      },
      tx
    );

    const noticeEmail =
      target.recoveryEmail && target.recoveryEmailVerified ? target.recoveryEmail : target.email;

    return {
      user: mapUserRow(updated),
      noticeEmail,
      changedAt: now,
      cleanReason,
    };
  });
}

export async function adminResetRecoveryEmail(params: {
  admin: ServerUser;
  targetUserId: string;
  reason: unknown;
  now?: Date;
}): Promise<{
  user: ServerUser;
  noticeEmail: string;
  rawRevertToken: string;
  changedAt: Date;
  cleanReason: string;
}> {
  const cleanReason = validateAdminReason(params.reason);
  const now = params.now ?? new Date();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const target = await lockTargetForAdminMutation(tx, params.admin.id, params.targetUserId);

    const [updated] = await tx
      .update(users)
      .set({
        recoveryEmail: null,
        recoveryEmailVerified: false,
        updatedAt: now,
      })
      .where(eq(users.id, target.id))
      .returning();

    const { rawRevertToken } = await insertNoticeTx(tx, {
      targetUserId: target.id,
      actedByAdminId: params.admin.id,
      actedByAdminName: params.admin.name,
      changeKind: 'recovery_reset',
      previousRecoveryEmail: target.recoveryEmail,
      previousRecoveryEmailVerified: target.recoveryEmailVerified,
      reason: cleanReason,
      now,
    });

    await appendAudit(
      {
        category: 'admin',
        actorId: params.admin.id,
        actorName: params.admin.name,
        actorRole: params.admin.role,
        action: 'Admin Reset Recovery Email',
        target: `${target.name} (${maskEmail(target.email)})`,
        targetId: target.id,
        details: `Reset recovery email${target.recoveryEmail ? ` (previous: ${maskEmail(target.recoveryEmail)})` : ''}. Actor: ${params.admin.name} (${params.admin.id}), Subject: ${target.name} (${target.id}). Reason: ${cleanReason}`,
        actedByAdminId: params.admin.id,
        actedByAdminName: params.admin.name,
      },
      tx
    );

    return {
      user: mapUserRow(updated),
      noticeEmail: target.email,
      rawRevertToken,
      changedAt: now,
      cleanReason,
    };
  });
}

export async function recordImpersonatedCredentialNotice(params: {
  targetUserId: string;
  admin: ServerUser;
  changeKind: 'password' | 'recovery_email';
  previousPasswordHash?: string | null;
  previousPasswordHashAlgo?: string | null;
  previousRecoveryEmail?: string | null;
  previousRecoveryEmailVerified?: boolean | null;
  reason?: string | null;
  revokeTargetSessions?: boolean;
  now?: Date;
}): Promise<{ rawRevertToken: string; sessionsRevoked: number }> {
  const now = params.now ?? new Date();
  const db = getDb();

  return await db.transaction(async (tx) => {
    const { rawRevertToken } = await insertNoticeTx(tx, {
      targetUserId: params.targetUserId,
      actedByAdminId: params.admin.id,
      actedByAdminName: params.admin.name,
      changeKind: params.changeKind,
      previousPasswordHash: params.previousPasswordHash,
      previousPasswordHashAlgo: params.previousPasswordHashAlgo,
      previousRecoveryEmail: params.previousRecoveryEmail,
      previousRecoveryEmailVerified: params.previousRecoveryEmailVerified,
      reason: params.reason ?? null,
      now,
    });

    const sessionsRevoked = params.revokeTargetSessions
      ? await revokeTargetSessionsTx(tx, params.targetUserId)
      : 0;

    return { rawRevertToken, sessionsRevoked };
  });
}

export async function previewCredentialRevertToken(
  rawToken: string,
  now: Date = new Date()
): Promise<
  | {
      ok: true;
      changeKind: CredentialChangeKind;
      maskedEmail: string;
      createdAt: string;
      expiresAt: string;
    }
  | { ok: false; status: 404 | 410; code: string; error: string }
> {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const [rec] = await db
    .select()
    .from(credentialChangeNotices)
    .where(eq(credentialChangeNotices.revertTokenHash, tokenHash))
    .limit(1);

  if (!rec) {
    return {
      ok: false,
      status: 404,
      code: 'REVERT_TOKEN_INVALID',
      error: 'Tautan pemulihan tidak ditemukan atau tidak valid.',
    };
  }
  if (rec.usedAt) {
    return {
      ok: false,
      status: 410,
      code: 'REVERT_TOKEN_USED',
      error: 'Tautan pemulihan sudah pernah digunakan.',
    };
  }
  if (rec.expiresAt.getTime() <= now.getTime()) {
    return {
      ok: false,
      status: 410,
      code: 'REVERT_TOKEN_EXPIRED',
      error: 'Tautan pemulihan telah kedaluwarsa (batas 24 jam).',
    };
  }

  const [target] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, rec.targetUserId))
    .limit(1);

  if (!target) {
    return {
      ok: false,
      status: 404,
      code: 'TARGET_NOT_FOUND',
      error: 'Akun pengguna tidak ditemukan.',
    };
  }

  const displayEmail = rec.previousEmail || target.email;
  return {
    ok: true,
    changeKind: rec.changeKind as CredentialChangeKind,
    maskedEmail: maskEmail(displayEmail),
    createdAt: rec.createdAt.toISOString(),
    expiresAt: rec.expiresAt.toISOString(),
  };
}

export async function consumeCredentialRevertToken(
  rawToken: string,
  now: Date = new Date()
): Promise<
  | {
      ok: true;
      changeKind: CredentialChangeKind;
      maskedEmail: string;
      sessionsRevoked: number;
      impersonationsCleared: number;
    }
  | { ok: false; status: 404 | 409 | 410; code: string; error: string }
> {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);

  return await db.transaction(async (tx) => {
    const [rec] = await tx
      .select()
      .from(credentialChangeNotices)
      .where(eq(credentialChangeNotices.revertTokenHash, tokenHash))
      .for('update');

    if (!rec) {
      return {
        ok: false as const,
        status: 404 as const,
        code: 'REVERT_TOKEN_INVALID',
        error: 'Tautan pemulihan tidak ditemukan atau tidak valid.',
      };
    }

    if (rec.usedAt) {
      return {
        ok: false as const,
        status: 410 as const,
        code: 'REVERT_TOKEN_USED',
        error: 'Tautan pemulihan sudah pernah digunakan.',
      };
    }

    if (rec.expiresAt.getTime() <= now.getTime()) {
      return {
        ok: false as const,
        status: 410 as const,
        code: 'REVERT_TOKEN_EXPIRED',
        error: 'Tautan pemulihan telah kedaluwarsa (batas 24 jam).',
      };
    }

    const [target] = await tx
      .select()
      .from(users)
      .where(eq(users.id, rec.targetUserId))
      .for('update');

    if (!target) {
      return {
        ok: false as const,
        status: 404 as const,
        code: 'TARGET_NOT_FOUND',
        error: 'Akun pengguna tidak ditemukan.',
      };
    }

    const userUpdate: Partial<typeof users.$inferInsert> = {
      updatedAt: now,
    };

    if (rec.changeKind === 'email' && rec.previousEmail) {
      const prevEmailClean = rec.previousEmail.trim().toLowerCase();
      const [conflict] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(sql`lower(${users.email}) = ${prevEmailClean}`, ne(users.id, target.id)))
        .limit(1);
      if (conflict) {
        return {
          ok: false as const,
          status: 409 as const,
          code: 'REVERT_EMAIL_CONFLICT',
          error: 'Alamat email sebelumnya sudah digunakan oleh akun lain.',
        };
      }
      userUpdate.email = prevEmailClean;
      userUpdate.emailVerified = rec.previousEmailVerified ?? true;
    } else if (rec.changeKind === 'password') {
      userUpdate.passwordHash = rec.previousPasswordHash ?? null;
      userUpdate.passwordHashAlgo =
        rec.previousPasswordHashAlgo === 'bcrypt' ? 'bcrypt' : 'scrypt';
      userUpdate.mustChangePassword = rec.previousPasswordHash ? false : true;
    } else if (rec.changeKind === 'deactivate') {
      userUpdate.status = rec.previousStatus === 'deactivated' ? 'deactivated' : 'active';
      userUpdate.deactivatedAt = null;
      userUpdate.deactivatedBy = null;
    } else if (rec.changeKind === 'recovery_reset' || rec.changeKind === 'recovery_email') {
      userUpdate.recoveryEmail = rec.previousRecoveryEmail ?? null;
      userUpdate.recoveryEmailVerified = rec.previousRecoveryEmailVerified ?? false;
    }

    const [claimedNotice] = await tx
      .update(credentialChangeNotices)
      .set({ usedAt: now, updatedAt: now })
      .where(and(eq(credentialChangeNotices.id, rec.id), isNull(credentialChangeNotices.usedAt)))
      .returning({ id: credentialChangeNotices.id });

    if (!claimedNotice) {
      return {
        ok: false as const,
        status: 410 as const,
        code: 'REVERT_TOKEN_USED',
        error: 'Tautan pemulihan sudah pernah digunakan.',
      };
    }

    const [updatedUser] = await tx
      .update(users)
      .set(userUpdate)
      .where(eq(users.id, target.id))
      .returning();

    const sessionsRevoked = await revokeTargetSessionsTx(tx, target.id);
    const impersonationsCleared = await clearTargetImpersonationsTx(tx, target.id, now);

    const maskedEmail = maskEmail(updatedUser.email);

    await appendAudit(
      {
        category: 'auth',
        actorId: target.id,
        actorName: 'Credential Revert Token',
        actorRole: 'system',
        action: 'Reverted Admin Credential Change',
        target: `${target.name} (${maskedEmail})`,
        targetId: target.id,
        details: `Reverted ${rec.changeKind} change via 24h single-use revert token. Original admin: ${rec.actedByAdminName ?? 'Unknown'} (${rec.actedByAdminId ?? 'unknown'}). Revoked ${sessionsRevoked} session(s) and cleared ${impersonationsCleared} impersonation(s).`,
        actedByAdminId: rec.actedByAdminId ?? null,
        actedByAdminName: rec.actedByAdminName ?? null,
      },
      tx
    );

    return {
      ok: true as const,
      changeKind: rec.changeKind as CredentialChangeKind,
      maskedEmail,
      sessionsRevoked,
      impersonationsCleared,
    };
  });
}

export interface UserAdminAccessEntry {
  id: string;
  kind: 'impersonation' | 'credential_change';
  action: string;
  adminName: string;
  mode: 'view' | 'full' | null;
  reason: string | null;
  timestamp: string;
  revertedAt?: string | null;
}

function extractReasonFromAuditDetails(details: string): string | null {
  const match = details.match(/Reason:\s*(.+?)(?:\.\s*(?:Ticket:|TTL:)|$)/);
  if (match && match[1]) {
    return match[1].trim();
  }
  return null;
}

export async function listUserAdminAccessHistory(
  userId: string
): Promise<UserAdminAccessEntry[]> {
  const db = getDb();

  const [notices, logs] = await Promise.all([
    db
      .select({
        id: credentialChangeNotices.id,
        changeKind: credentialChangeNotices.changeKind,
        actedByAdminName: credentialChangeNotices.actedByAdminName,
        reason: credentialChangeNotices.reason,
        createdAt: credentialChangeNotices.createdAt,
        usedAt: credentialChangeNotices.usedAt,
      })
      .from(credentialChangeNotices)
      .where(eq(credentialChangeNotices.targetUserId, userId))
      .orderBy(desc(credentialChangeNotices.createdAt))
      .limit(100),
    db
      .select({
        id: auditLogs.id,
        category: auditLogs.category,
        actorName: auditLogs.actorName,
        action: auditLogs.action,
        details: auditLogs.details,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.targetId, userId),
          inArray(auditLogs.category, ['impersonation', 'admin'])
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(100),
  ]);

  const entries: UserAdminAccessEntry[] = [];

  for (const n of notices) {
    entries.push({
      id: n.id,
      kind: 'credential_change',
      action: n.changeKind,
      adminName: n.actedByAdminName ?? 'Administrator',
      mode: null,
      reason: n.reason ?? null,
      timestamp: n.createdAt.toISOString(),
      revertedAt: n.usedAt ? n.usedAt.toISOString() : null,
    });
  }

  for (const l of logs) {
    if (l.category === 'impersonation') {
      const mode: 'view' | 'full' | null =
        l.action === 'Started Full Impersonation' || l.action === 'Upgraded Impersonation to Full'
          ? 'full'
          : l.action === 'Started View Impersonation'
          ? 'view'
          : null;
      entries.push({
        id: l.id,
        kind: 'impersonation',
        action: l.action,
        adminName: l.actorName,
        mode,
        reason: extractReasonFromAuditDetails(l.details),
        timestamp: l.createdAt.toISOString(),
      });
    } else if (l.category === 'admin' && l.action === 'Admin Reactivated User') {
      entries.push({
        id: l.id,
        kind: 'credential_change',
        action: 'reactivate',
        adminName: l.actorName,
        mode: null,
        reason: extractReasonFromAuditDetails(l.details),
        timestamp: l.createdAt.toISOString(),
      });
    }
  }

  entries.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  return entries.slice(0, 100);
}
