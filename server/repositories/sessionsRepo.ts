import { and, eq, gt, lt, ne, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { isImpersonationEnabled } from '../config.ts';
import {
  emailVerificationTokens,
  idempotencyKeys,
  resetTokens,
  sessions,
  users,
} from '../db/schema.ts';
import { appendAudit } from './auditRepo.ts';
import { generateSecureToken, hashPassword, sha256Hex } from '../security.ts';
import { mapUserRow, ServerUser } from './usersRepo.ts';

export const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
export const SESSION_RENEW_INTERVAL_MS = 15 * 60 * 1000; // rotate & extend every 15m of activity
export const SESSION_ROTATION_GRACE_MS = 30 * 1000; // 30s overlap for parallel in-flight requests
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const EMAIL_VERIFY_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface SessionImpersonationState {
  targetUserId: string;
  mode: 'view' | 'full';
  reason: string;
  ticketRef: string | null;
  startedAt: Date;
  expiresAt: Date;
}

export interface ServerSession {
  id: string;
  token: string;
  userId: string;
  createdAt: Date;
  lastRenewedAt: Date;
  expiresAt: Date;
  impersonation?: SessionImpersonationState | null;
  stepUpVerifiedAt?: Date | null;
}

export interface ResolvedSessionImpersonation {
  active: true;
  mode: 'view' | 'full';
  reason: string;
  ticketRef: string | null;
  startedAt: Date;
  expiresAt: Date;
  targetUser: ServerUser;
}

export interface GetAndRenewSessionResult {
  session: ServerSession;
  /** Effective user (impersonated target during active impersonation, else real actor) */
  user: ServerUser;
  /** Real authenticated session owner (always the signed-in user / admin) */
  actor: ServerUser;
  rotated: boolean;
  matchedGraceToken: boolean;
  impersonation: ResolvedSessionImpersonation | null;
  impersonationExpired: boolean;
  impersonationEnded: boolean;
}

export interface ResetTokenRecord {
  id: string;
  token: string; // raw token returned once to caller; DB stores ONLY tokenHash
  userId: string;
  expiresAt: Date;
  oneTimeByLecturer: boolean;
  issuedBy?: string | null;
  used: boolean;
}

export interface EmailVerificationTokenRecord {
  id: string;
  token: string; // raw token returned once to caller; DB stores ONLY tokenHash
  userId: string;
  email: string;
  purpose: 'recovery_email' | 'primary_email';
  expiresAt: Date;
}

// ==========================================
// 1. SESSIONS (1-year sliding expiry + token rotation on renewal)
// ==========================================
export async function createSession(
  userId: string,
  options?: { now?: Date }
): Promise<ServerSession> {
  const db = getDb();
  const now = options?.now ?? new Date();
  const expiresAt = new Date(now.getTime() + ONE_YEAR_MS);
  const id = `sess-${generateSecureToken(12)}`;
  const rawToken = generateSecureToken(32);
  const tokenHash = sha256Hex(rawToken);

  await db.insert(sessions).values({
    id,
    userId,
    tokenHash,
    previousTokenHash: null,
    previousTokenGraceUntil: null,
    lastRenewedAt: now,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    token: rawToken,
    userId,
    createdAt: now,
    lastRenewedAt: now,
    expiresAt,
    impersonation: null,
    stepUpVerifiedAt: null,
  };
}

export async function clearSessionImpersonationColumns(
  sessionId: string,
  now: Date = new Date()
): Promise<{
  cleared: boolean;
  previousTargetUserId: string | null;
  previousMode: 'view' | 'full' | null;
  previousStartedAt: Date | null;
}> {
  const db = getDb();
  const [prev] = await db
    .select({
      impersonatingUserId: sessions.impersonatingUserId,
      impersonationMode: sessions.impersonationMode,
      impersonationStartedAt: sessions.impersonationStartedAt,
    })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), sql`${sessions.impersonatingUserId} IS NOT NULL`))
    .limit(1);

  if (!prev) {
    return {
      cleared: false,
      previousTargetUserId: null,
      previousMode: null,
      previousStartedAt: null,
    };
  }

  const updated = await db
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
    .where(and(eq(sessions.id, sessionId), sql`${sessions.impersonatingUserId} IS NOT NULL`))
    .returning({ id: sessions.id });

  return {
    cleared: updated.length > 0,
    previousTargetUserId: prev.impersonatingUserId,
    previousMode: (prev.impersonationMode as 'view' | 'full' | null) ?? null,
    previousStartedAt: prev.impersonationStartedAt ?? null,
  };
}

export async function clearImpersonationsForTarget(
  targetUserId: string,
  now: Date = new Date()
): Promise<number> {
  const db = getDb();
  const cleared = await db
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

export async function getAndRenewSession(
  rawToken: string | undefined,
  options?: { now?: Date; renewIntervalMs?: number; rotate?: boolean; onDeactivated?: () => void }
): Promise<GetAndRenewSessionResult | null> {
  if (!rawToken) return null;
  const db = getDb();
  const now = options?.now ?? new Date();
  const renewIntervalMs = options?.renewIntervalMs ?? SESSION_RENEW_INTERVAL_MS;
  const incomingHash = sha256Hex(rawToken);

  const rows = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      or(
        eq(sessions.tokenHash, incomingHash),
        and(
          eq(sessions.previousTokenHash, incomingHash),
          gt(sessions.previousTokenGraceUntil, now)
        ),
        // Backward compatibility for pre-migration rows where id held the raw token
        and(sql`${sessions.tokenHash} IS NULL`, eq(sessions.id, rawToken))
      )
    )
    .limit(1);

  const match = rows[0];
  if (!match) return null;

  if (match.user.status === 'deactivated') {
    await db.delete(sessions).where(eq(sessions.id, match.session.id));
    options?.onDeactivated?.();
    return null;
  }

  if (match.session.expiresAt.getTime() <= now.getTime()) {
    await db.delete(sessions).where(eq(sessions.id, match.session.id));
    return null;
  }

  const matchedCurrentToken =
    match.session.tokenHash === incomingHash ||
    (match.session.tokenHash === null && match.session.id === rawToken);

  // Auto-upgrade any pre-deploy short-lived session (12h/7d/30d) to a 1-year sliding session.
  const hasShortLegacyExpiry = match.session.expiresAt.getTime() - now.getTime() < ONE_YEAR_MS / 2;

  const needsRenewal =
    options?.rotate !== false &&
    matchedCurrentToken &&
    (match.session.tokenHash === null ||
      hasShortLegacyExpiry ||
      now.getTime() - match.session.lastRenewedAt.getTime() >= renewIntervalMs);

  let resolvedSessionRow = match.session;
  let effectiveToken = rawToken;
  let rotated = false;

  if (needsRenewal) {
    // Sliding expiry + atomic token rotation on renewal
    const rotatedResult = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(sessions)
        .where(eq(sessions.id, match.session.id))
        .for('update');

      if (!locked || locked.expiresAt.getTime() <= now.getTime()) {
        return null;
      }

      const [currentUser] = await tx
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, locked.userId))
        .limit(1);
      if (!currentUser || currentUser.status === 'deactivated') {
        await tx.delete(sessions).where(eq(sessions.id, locked.id));
        options?.onDeactivated?.();
        return null;
      }

      const lockedHasShortLegacyExpiry =
        locked.expiresAt.getTime() - now.getTime() < ONE_YEAR_MS / 2;

      // Another concurrent request may have just rotated it; keep grace valid without double-rotating
      if (
        locked.tokenHash !== null &&
        !lockedHasShortLegacyExpiry &&
        now.getTime() - locked.lastRenewedAt.getTime() < renewIntervalMs
      ) {
        return { row: locked, token: rawToken, rotated: false };
      }

      const nextRawToken = generateSecureToken(32);
      const nextTokenHash = sha256Hex(nextRawToken);
      const nextExpiry = new Date(now.getTime() + ONE_YEAR_MS);
      const graceUntil = new Date(now.getTime() + SESSION_ROTATION_GRACE_MS);

      const [updatedRow] = await tx
        .update(sessions)
        .set({
          tokenHash: nextTokenHash,
          previousTokenHash: locked.tokenHash ?? incomingHash,
          previousTokenGraceUntil: graceUntil,
          lastRenewedAt: now,
          expiresAt: nextExpiry,
          updatedAt: now,
        })
        .where(eq(sessions.id, locked.id))
        .returning();

      return { row: updatedRow ?? locked, token: nextRawToken, rotated: true };
    });

    if (!rotatedResult) return null;
    resolvedSessionRow = rotatedResult.row;
    effectiveToken = rotatedResult.token;
    rotated = rotatedResult.rotated;
  }

  const actorUser = mapUserRow(match.user);
  let effectiveUser: ServerUser = actorUser;
  let resolvedImpersonation: ResolvedSessionImpersonation | null = null;
  let impersonationExpired = false;
  let impersonationEnded = false;

  if (resolvedSessionRow.impersonatingUserId) {
    if (!isImpersonationEnabled()) {
      await clearSessionImpersonationColumns(resolvedSessionRow.id, now);
    } else if (
      !resolvedSessionRow.impersonationExpiresAt ||
      resolvedSessionRow.impersonationExpiresAt.getTime() <= now.getTime()
    ) {
      const clearedInfo = await clearSessionImpersonationColumns(resolvedSessionRow.id, now);
      impersonationExpired = true;
      if (clearedInfo.cleared) {
        await appendAudit({
          category: 'impersonation',
          actorId: actorUser.id,
          actorName: actorUser.name,
          actorRole: actorUser.role,
          action: 'Impersonation Expired',
          target: clearedInfo.previousTargetUserId ?? 'unknown',
          targetId: clearedInfo.previousTargetUserId,
          details: `Automatic expiry of ${clearedInfo.previousMode ?? 'view'} impersonation session.`,
          actedByAdminId: null,
          actedByAdminName: null,
        });
      }
    } else {
      const [targetRow] = await db
        .select()
        .from(users)
        .where(eq(users.id, resolvedSessionRow.impersonatingUserId))
        .limit(1);

      const deactivatedDuringImpersonation =
        Boolean(targetRow) &&
        targetRow!.status === 'deactivated' &&
        Boolean(targetRow!.deactivatedAt) &&
        Boolean(resolvedSessionRow.impersonationStartedAt) &&
        targetRow!.deactivatedAt!.getTime() >
          resolvedSessionRow.impersonationStartedAt!.getTime();

      if (!targetRow || targetRow.role === 'admin' || deactivatedDuringImpersonation) {
        await clearSessionImpersonationColumns(resolvedSessionRow.id, now);
        impersonationEnded = true;
      } else {
        const targetUser = mapUserRow(targetRow);
        const mode = resolvedSessionRow.impersonationMode === 'full' ? 'full' : 'view';
        const startedAt = resolvedSessionRow.impersonationStartedAt ?? now;
        const expiresAt = resolvedSessionRow.impersonationExpiresAt;
        effectiveUser = targetUser;
        resolvedImpersonation = {
          active: true,
          mode,
          reason: resolvedSessionRow.impersonationReason ?? '',
          ticketRef: resolvedSessionRow.impersonationTicketRef ?? null,
          startedAt,
          expiresAt,
          targetUser,
        };
      }
    }
  }

  return {
    session: {
      id: resolvedSessionRow.id,
      token: effectiveToken,
      userId: resolvedSessionRow.userId,
      createdAt: resolvedSessionRow.createdAt,
      lastRenewedAt: resolvedSessionRow.lastRenewedAt,
      expiresAt: resolvedSessionRow.expiresAt,
      impersonation: resolvedImpersonation
        ? {
            targetUserId: resolvedImpersonation.targetUser.id,
            mode: resolvedImpersonation.mode,
            reason: resolvedImpersonation.reason,
            ticketRef: resolvedImpersonation.ticketRef,
            startedAt: resolvedImpersonation.startedAt,
            expiresAt: resolvedImpersonation.expiresAt,
          }
        : null,
      stepUpVerifiedAt: resolvedSessionRow.stepUpVerifiedAt ?? null,
    },
    user: effectiveUser,
    actor: actorUser,
    rotated,
    matchedGraceToken: !matchedCurrentToken,
    impersonation: resolvedImpersonation,
    impersonationExpired,
    impersonationEnded,
  };
}

export async function deleteSession(rawToken: string): Promise<void> {
  const db = getDb();
  const incomingHash = sha256Hex(rawToken);
  await db
    .delete(sessions)
    .where(
      or(
        eq(sessions.tokenHash, incomingHash),
        eq(sessions.previousTokenHash, incomingHash),
        eq(sessions.id, rawToken)
      )
    );
}

/** Signs the user out everywhere except the given session. */
export async function revokeOtherSessionsForUser(userId: string, keepSessionId: string | null): Promise<number> {
  const deleted = await getDb()
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), keepSessionId ? ne(sessions.id, keepSessionId) : undefined))
    .returning({ id: sessions.id });
  return deleted.length;
}

export async function revokeAllSessionsForUser(userId: string): Promise<number> {
  const db = getDb();
  const deleted = await db
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ id: sessions.id });
  return deleted.length;
}

// ==========================================
// 2. SINGLE-USE HASHED RESET TOKENS (30-min, atomic claim, 410 race, release on failure)
// ==========================================
export async function createResetToken(
  userId: string,
  options?: {
    oneTimeByLecturer?: boolean;
    issuedBy?: string;
    now?: Date;
    ttlMs?: number;
  }
): Promise<ResetTokenRecord> {
  const db = getDb();
  const now = options?.now ?? new Date();
  const ttlMs = options?.ttlMs ?? RESET_TOKEN_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttlMs);
  const id = `rst-${generateSecureToken(12)}`;
  const rawToken = generateSecureToken(24);
  const tokenHash = sha256Hex(rawToken);

  await db.insert(resetTokens).values({
    id,
    tokenHash,
    userId,
    expiresAt,
    oneTimeByLecturer: Boolean(options?.oneTimeByLecturer),
    issuedBy: options?.issuedBy ?? null,
    used: false,
    usedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    token: rawToken,
    userId,
    expiresAt,
    oneTimeByLecturer: Boolean(options?.oneTimeByLecturer),
    issuedBy: options?.issuedBy ?? null,
    used: false,
  };
}

export interface ClaimedResetToken {
  id: string;
  userId: string;
  oneTimeByLecturer: boolean;
  issuedBy: string | null;
}

/**
 * Atomically claims a single-use reset token with SELECT ... FOR UPDATE.
 * Two simultaneous claims with the same token guarantee:
 *  - exactly one caller receives { ok: true, claimed }
 *  - the second caller receives { ok: false, status: 410 }
 */
export async function claimResetTokenAtomic(
  rawToken: string,
  now: Date = new Date()
): Promise<
  | { ok: true; claimed: ClaimedResetToken }
  | { ok: false; status: 404 | 410; error: string }
> {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);

  return await db.transaction(async (tx) => {
    const [rec] = await tx
      .select()
      .from(resetTokens)
      .where(eq(resetTokens.tokenHash, tokenHash))
      .for('update');

    if (!rec) {
      return {
        ok: false as const,
        status: 404 as const,
        error: 'Reset link is invalid.',
      };
    }

    if (rec.used || rec.expiresAt.getTime() <= now.getTime()) {
      return {
        ok: false as const,
        status: 410 as const,
        error: 'Reset link has already been used or has expired (30-minute limit).',
      };
    }

    await tx
      .update(resetTokens)
      .set({ used: true, usedAt: now, updatedAt: now })
      .where(and(eq(resetTokens.id, rec.id), eq(resetTokens.used, false)));

    return {
      ok: true as const,
      claimed: {
        id: rec.id,
        userId: rec.userId,
        oneTimeByLecturer: rec.oneTimeByLecturer,
        issuedBy: rec.issuedBy,
      },
    };
  });
}

export async function releaseResetToken(tokenRecordId: string): Promise<void> {
  const db = getDb();
  await db
    .update(resetTokens)
    .set({ used: false, usedAt: null, updatedAt: new Date() })
    .where(eq(resetTokens.id, tokenRecordId));
}

async function defaultApplyPasswordResetAndRevokeSessions(
  userId: string,
  newPassword: string,
  now: Date
): Promise<ServerUser | null> {
  const db = getDb();
  const newHash = hashPassword(newPassword);

  return await db.transaction(async (tx) => {
    const [userRow] = await tx
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .for('update');
    if (!userRow) return null;

    const [updatedUser] = await tx
      .update(users)
      .set({
        passwordHash: newHash,
        passwordHashAlgo: 'scrypt',
        mustChangePassword: false,
        updatedAt: now,
      })
      .where(eq(users.id, userRow.id))
      .returning();

    // Password reset ALWAYS revokes all active sessions for the account
    await tx.delete(sessions).where(eq(sessions.userId, userRow.id));

    return mapUserRow(updatedUser);
  });
}

/**
 * Full atomic reset flow:
 *  1. Claim token atomically (concurrent second caller gets 410 Gone; expired gets 410 Gone).
 *  2. Update password (scrypt) and revoke all existing sessions.
 *  3. If the password update fails for any reason, release the claimed token so the user can retry.
 */
export async function consumeResetTokenAndSetPassword(
  rawToken: string,
  newPassword: string,
  options?: {
    now?: Date;
    applyPasswordUpdate?: (userId: string, newPassword: string, now: Date) => Promise<ServerUser | null>;
  }
): Promise<
  | { ok: true; user: ServerUser; oneTimeByLecturer: boolean; issuedBy?: string | null }
  | { ok: false; status: number; error: string }
> {
  const now = options?.now ?? new Date();
  const claim = await claimResetTokenAtomic(rawToken, now);
  if (!claim.ok) {
    return claim;
  }

  const updater = options?.applyPasswordUpdate ?? defaultApplyPasswordResetAndRevokeSessions;
  try {
    const updatedUser = await updater(claim.claimed.userId, newPassword, now);
    if (!updatedUser) {
      await releaseResetToken(claim.claimed.id);
      return { ok: false as const, status: 404, error: 'Account not found.' };
    }

    return {
      ok: true as const,
      user: updatedUser,
      oneTimeByLecturer: claim.claimed.oneTimeByLecturer,
      issuedBy: claim.claimed.issuedBy,
    };
  } catch (err) {
    // Release token if password update throws so a transient failure doesn't burn the link
    await releaseResetToken(claim.claimed.id);
    throw err;
  }
}

// ==========================================
// 3. SINGLE-USE HASHED EMAIL VERIFICATION TOKENS
// ==========================================
export async function createEmailVerificationToken(
  userId: string,
  email: string,
  purpose: 'recovery_email' | 'primary_email',
  options?: { now?: Date; ttlMs?: number }
): Promise<EmailVerificationTokenRecord> {
  const db = getDb();
  const now = options?.now ?? new Date();
  const ttlMs = options?.ttlMs ?? EMAIL_VERIFY_TOKEN_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttlMs);
  const id = `evf-${generateSecureToken(12)}`;
  const rawToken = generateSecureToken(24);
  const tokenHash = sha256Hex(rawToken);
  const cleanEmail = email.trim().toLowerCase();

  await db.insert(emailVerificationTokens).values({
    id,
    tokenHash,
    userId,
    email: cleanEmail,
    purpose,
    expiresAt,
    used: false,
    usedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    token: rawToken,
    userId,
    email: cleanEmail,
    purpose,
    expiresAt,
  };
}

export async function consumeEmailVerificationToken(
  rawToken: string,
  now: Date = new Date()
): Promise<
  | { ok: true; user: ServerUser; email: string; purpose: 'recovery_email' | 'primary_email' }
  | { ok: false; status: 404 | 410; error: string }
> {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);

  return await db.transaction(async (tx) => {
    const [rec] = await tx
      .select()
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.tokenHash, tokenHash))
      .for('update');

    if (!rec) {
      return { ok: false as const, status: 404 as const, error: 'Verification link is invalid.' };
    }

    if (rec.used || rec.expiresAt.getTime() <= now.getTime()) {
      return {
        ok: false as const,
        status: 410 as const,
        error: 'Verification link has already been used or has expired.',
      };
    }

    const [userRow] = await tx
      .select()
      .from(users)
      .where(eq(users.id, rec.userId))
      .for('update');

    if (!userRow) {
      return { ok: false as const, status: 404 as const, error: 'Account not found.' };
    }

    const expectedEmail =
      rec.purpose === 'recovery_email'
        ? userRow.recoveryEmail?.trim().toLowerCase()
        : userRow.email.trim().toLowerCase();

    if (expectedEmail !== rec.email.trim().toLowerCase()) {
      return {
        ok: false as const,
        status: 410 as const,
        error: 'This verification link no longer matches your current email address.',
      };
    }

    await tx
      .update(emailVerificationTokens)
      .set({ used: true, usedAt: now, updatedAt: now })
      .where(eq(emailVerificationTokens.id, rec.id));

    const [updatedUser] = await tx
      .update(users)
      .set(
        rec.purpose === 'recovery_email'
          ? { recoveryEmailVerified: true, updatedAt: now }
          : { emailVerified: true, updatedAt: now }
      )
      .where(eq(users.id, userRow.id))
      .returning();

    return {
      ok: true as const,
      user: mapUserRow(updatedUser),
      email: rec.email,
      purpose: rec.purpose as 'recovery_email' | 'primary_email',
    };
  });
}

// ==========================================
// 4. IDEMPOTENCY KEY STORE
// ==========================================
export async function findIdempotencyResult(
  actorScope: string,
  requestId: string,
  method: string,
  path: string,
  requestHash: string
): Promise<{ statusCode: number; responseBody: unknown; requestHash: string } | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.actorScope, actorScope), eq(idempotencyKeys.requestId, requestId), eq(idempotencyKeys.method, method), eq(idempotencyKeys.path, path)))
    .limit(1);

  if (!row) return null;
  return {
    statusCode: row.statusCode,
    responseBody: row.responseBody,
    requestHash: row.requestHash,
  };
}

export async function saveIdempotencyResult(params: {
  actorScope: string;
  requestId: string;
  method: string;
  path: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
}): Promise<void> {
  const db = getDb();
  const now = new Date();
  await db
    .insert(idempotencyKeys)
    .values({
      id: `${params.actorScope}:${params.requestId}:${params.method}:${params.path}`,
      actorScope: params.actorScope,
      requestId: params.requestId,
      method: params.method,
      path: params.path,
      requestHash: params.requestHash,
      statusCode: params.statusCode,
      responseBody: params.responseBody ?? {},
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

// ==========================================
// 5. RETENTION
// ==========================================
/** Long enough that a phone coming back online after weeks still gets its original answer replayed. */
const IDEMPOTENCY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Deletes rows nothing can use any more: expired sessions and links, and old replay records. */
export async function purgeExpiredAuthRows(now: Date = new Date()): Promise<void> {
  const db = getDb();
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(resetTokens).where(lt(resetTokens.expiresAt, now));
  await db.delete(emailVerificationTokens).where(lt(emailVerificationTokens.expiresAt, now));
  await db.delete(idempotencyKeys).where(lt(idempotencyKeys.createdAt, new Date(now.getTime() - IDEMPOTENCY_RETENTION_MS)));
}
