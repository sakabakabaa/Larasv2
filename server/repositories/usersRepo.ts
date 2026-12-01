import { eq, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { appMeta, users } from '../db/schema.ts';
import { ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN, getServerConfig } from '../config.ts';
import {
  generateSecureToken,
  hashPassword,
  PasswordHashAlgo,
  verifyPasswordWithUpgrade,
} from '../security.ts';
import { appendAudit } from './auditRepo.ts';

export type ServerUserRole = 'admin' | 'dosen' | 'mahasiswa';
export type ServerUserStatus = 'active' | 'deactivated';

export interface ServerUser {
  id: string;
  role: ServerUserRole;
  status: ServerUserStatus;
  deactivatedAt?: string;
  deactivatedBy?: string;
  lastLoginAt?: string;
  name: string;
  email: string;
  nim?: string;
  major?: string;
  year?: string;
  preferredName?: string | null;
  cohortYear?: number | null;
  avatarTint?: string | null;
  privacyNoticeVersion?: string | null;
  privacyNoticeAcceptedAt?: string | null;
  initials: string;
  avatarUrl?: string | null;
  avatarStoragePath?: string | null;
  language: 'id' | 'en' | 'de';
  passwordHash: string | null;
  passwordHashAlgo: PasswordHashAlgo;
  mustChangePassword: boolean;
  emailVerified: boolean;
  recoveryEmail?: string;
  recoveryEmailVerified: boolean;
  recoveryPromptDismissed: boolean;
  welcomeTourSeen: boolean;
  activatedBy?: string;
  activatedAt?: string;
  practiceSessionsCount: number;
  feedbackUptakeRate: number;
}

export function mapUserRow(row: typeof users.$inferSelect): ServerUser {
  return {
    id: row.id,
    role: row.role as ServerUserRole,
    status: (row.status as ServerUserStatus) || 'active',
    deactivatedAt: row.deactivatedAt ? row.deactivatedAt.toISOString() : undefined,
    deactivatedBy: row.deactivatedBy ?? undefined,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : undefined,
    name: row.name,
    email: row.email,
    nim: row.nim ?? undefined,
    major: row.major ?? undefined,
    year: row.year ?? undefined,
    preferredName: row.preferredName ?? null,
    cohortYear: row.cohortYear ?? null,
    avatarTint: row.avatarTint ?? null,
    privacyNoticeVersion: row.privacyNoticeVersion ?? null,
    privacyNoticeAcceptedAt: row.privacyNoticeAcceptedAt ? row.privacyNoticeAcceptedAt.toISOString() : null,
    initials: row.initials,
    avatarUrl: row.avatarUrl ?? null,
    avatarStoragePath: row.avatarStoragePath ?? null,
    language: row.language as 'id' | 'en' | 'de',
    passwordHash: row.passwordHash,
    passwordHashAlgo: row.passwordHashAlgo as PasswordHashAlgo,
    mustChangePassword: row.mustChangePassword,
    emailVerified: row.emailVerified,
    recoveryEmail: row.recoveryEmail ?? undefined,
    recoveryEmailVerified: row.recoveryEmailVerified,
    recoveryPromptDismissed: row.recoveryPromptDismissed,
    welcomeTourSeen: row.welcomeTourSeen,
    activatedBy: row.activatedBy ?? undefined,
    activatedAt: row.activatedAt ? row.activatedAt.toISOString() : undefined,
    practiceSessionsCount: row.practiceSessionsCount,
    feedbackUptakeRate: row.feedbackUptakeRate,
  };
}

export function sanitizeUser(user: ServerUser) {
  return {
    id: user.id,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt,
    name: user.name,
    email: user.email,
    nim: user.nim,
    major: user.major,
    year: user.year,
    preferredName: user.preferredName ?? null,
    cohortYear: user.cohortYear ?? null,
    avatarTint: user.avatarTint ?? null,
    privacyNoticeVersion: user.privacyNoticeVersion ?? null,
    privacyNoticeAcceptedAt: user.privacyNoticeAcceptedAt ?? null,
    initials: user.initials,
    avatarUrl: user.avatarUrl ?? null,
    language: user.language,
    mustChangePassword: user.mustChangePassword,
    emailVerified: user.emailVerified,
    recoveryEmail: user.recoveryEmail,
    recoveryEmailVerified: user.recoveryEmailVerified,
    recoveryPromptDismissed: user.recoveryPromptDismissed,
    welcomeTourSeen: user.welcomeTourSeen,
    activatedBy: user.activatedBy,
    activatedAt: user.activatedAt,
  };
}

export async function isWorkspaceClaimed(): Promise<boolean> {
  if (process.env.DEMO_LECTURER_PASSWORD?.trim()) return true;
  // The public first-run "claim the workspace" flow provisions an admin with a password chosen by
  // whoever calls it first. It exists for local demos only, so production treats the workspace as
  // claimed (login page, /api/auth/bootstrap returns 409) unless explicitly re-enabled.
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PUBLIC_BOOTSTRAP?.trim().toLowerCase() !== 'true') {
    return true;
  }
  const db = getDb();
  const [meta] = await db
    .select()
    .from(appMeta)
    .where(eq(appMeta.id, 'workspace_claimed'))
    .limit(1);
  if (meta?.value === 'true') return true;

  const [withHash] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.passwordHash} IS NOT NULL`)
    .limit(1);
  return Boolean(withHash);
}

export async function claimInitialWorkspacePassword(password: string): Promise<boolean> {
  const db = getDb();
  const hash = hashPassword(password);
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(appMeta)
      .where(eq(appMeta.id, 'workspace_claimed'))
      .for('update');
    if (existing?.value === 'true') return { claimed: false as const, createdAdmin: false };

    const [withHash] = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`${users.passwordHash} IS NOT NULL`)
      .limit(1);
    if (withHash) {
      await tx
        .insert(appMeta)
        .values({ id: 'workspace_claimed', value: 'true', createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: appMeta.id,
          set: { value: 'true', updatedAt: now },
        });
      return { claimed: false as const, createdAdmin: false };
    }

    await tx
      .update(users)
      .set({ passwordHash: hash, passwordHashAlgo: 'scrypt', updatedAt: now })
      .where(sql`${users.passwordHash} IS NULL`);

    const [existingAdmin] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);

    let createdAdmin = false;
    if (!existingAdmin) {
      await tx.insert(users).values({
        id: 'adm-platform',
        role: 'admin',
        status: 'active',
        name: 'Platform Administrator',
        email: 'admin@larasv2.test',
        initials: 'PA',
        language: 'id',
        passwordHash: hash,
        passwordHashAlgo: 'scrypt',
        mustChangePassword: false,
        emailVerified: true,
        recoveryPromptDismissed: true,
        welcomeTourSeen: true,
        createdAt: now,
        updatedAt: now,
      });
      createdAdmin = true;
    }

    await tx
      .insert(appMeta)
      .values({ id: 'workspace_claimed', value: 'true', createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: appMeta.id,
        set: { value: 'true', updatedAt: now },
      });

    await appendAudit(
      {
        category: 'auth',
        actorName: 'Workspace Setup',
        actorRole: createdAdmin ? 'admin' : 'dosen',
        action: 'Initial Workspace Claimed',
        target: createdAdmin ? 'admin@larasv2.test' : 'LARAS Academic Workspace Accounts',
        targetId: 'workspace_claimed',
        details: createdAdmin
          ? 'Configured initial scrypt-hashed password and provisioned initial admin account.'
          : 'Configured initial scrypt-hashed password for seeded workspace accounts.',
      },
      tx
    );

    return { claimed: true as const, createdAdmin };
  });

  return result.claimed;
}

export async function bootstrapAdminFromEnv(options?: {
  isProduction?: boolean;
}): Promise<{ created: boolean; reason: string; admin?: ServerUser }> {
  const cfg = getServerConfig();
  const email = cfg.adminBootstrapEmail;
  const password = cfg.adminBootstrapPassword;
  const isProd = options?.isProduction ?? cfg.isProduction;

  if (password !== null && password.length < ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN) {
    throw new Error(
      `ADMIN_BOOTSTRAP_PASSWORD must be at least ${ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN} characters.`
    );
  }

  const db = getDb();
  const now = new Date();

  const outcome = await db.transaction(async (tx) => {
    const [existingAdmin] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);

    if (existingAdmin) {
      return { created: false as const, reason: 'Admin account already exists.' };
    }

    if (!email || !password) {
      return {
        created: false as const,
        reason: 'ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD are not both configured.',
        missingAdmin: true as const,
      };
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('ADMIN_BOOTSTRAP_EMAIL must be a valid email address.');
    }

    const [existingByEmail] = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (existingByEmail) {
      return {
        created: false as const,
        reason: 'ADMIN_BOOTSTRAP_EMAIL matches an existing non-admin account.',
      };
    }

    const adminId = `adm-${generateSecureToken(8)}`;
    const [inserted] = await tx
      .insert(users)
      .values({
        id: adminId,
        role: 'admin',
        status: 'active',
        name: 'Platform Administrator',
        email,
        initials: 'PA',
        language: 'id',
        passwordHash: hashPassword(password),
        passwordHashAlgo: 'scrypt',
        mustChangePassword: true,
        emailVerified: true,
        recoveryPromptDismissed: true,
        welcomeTourSeen: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await appendAudit(
      {
        category: 'auth',
        actorId: inserted.id,
        actorName: inserted.name,
        actorRole: 'admin',
        action: 'Admin Bootstrapped',
        target: inserted.email,
        targetId: inserted.id,
        details: 'Provisioned initial admin account from ADMIN_BOOTSTRAP environment variables.',
      },
      tx
    );

    return {
      created: true as const,
      reason: 'Initial admin account created from ADMIN_BOOTSTRAP environment variables.',
      admin: mapUserRow(inserted),
    };
  });

  if (!outcome.created && 'missingAdmin' in outcome && outcome.missingAdmin && isProd) {
    console.warn(
      '[Bootstrap] No admin user exists. Set ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD (>= 12 chars) or run `npm run admin:create -- --email <email> --password <password>` to create an admin.'
    );
  }

  return {
    created: outcome.created,
    reason: outcome.reason,
    admin: 'admin' in outcome ? outcome.admin : undefined,
  };
}

export async function recordLastLogin(userId: string, now: Date = new Date()): Promise<void> {
  const db = getDb();
  await db
    .update(users)
    .set({ lastLoginAt: now, updatedAt: now })
    .where(eq(users.id, userId));
}

export async function findUserById(id: string): Promise<ServerUser | null> {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ? mapUserRow(row) : null;
}

export async function findUserByEmailOrNim(identifier: string): Promise<ServerUser | null> {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const db = getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${clean} OR lower(${users.nim}) = ${clean}`)
    .limit(1);
  return row ? mapUserRow(row) : null;
}

/**
 * Looks up an account eligible for email-based password reset.
 * A recovery email is ONLY eligible after it has been verified via verification link.
 * A primary email is eligible only when verified.
 */
export async function findUserForVerifiedEmailReset(
  email: string
): Promise<{ user: ServerUser; deliveryEmail: string } | null> {
  const clean = email.trim().toLowerCase();
  if (!clean || !clean.includes('@')) return null;
  const db = getDb();

  const [row] = await db
    .select()
    .from(users)
    .where(
      sql`(lower(${users.recoveryEmail}) = ${clean} AND ${users.recoveryEmailVerified} = true)
       OR (lower(${users.email}) = ${clean} AND ${users.emailVerified} = true)`
    )
    .limit(1);

  if (!row) return null;
  const mapped = mapUserRow(row);
  const deliveryEmail =
    mapped.recoveryEmail &&
    mapped.recoveryEmailVerified &&
    mapped.recoveryEmail.toLowerCase() === clean
      ? mapped.recoveryEmail
      : mapped.email;
  return { user: mapped, deliveryEmail };
}

export async function findStudentByNim(nim: string): Promise<ServerUser | null> {
  const clean = nim.trim().toLowerCase();
  if (!clean) return null;
  const db = getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(sql`${users.role} = 'mahasiswa' AND lower(${users.nim}) = ${clean}`)
    .limit(1);
  return row ? mapUserRow(row) : null;
}

export async function findUsersForTicketLink(params: {
  userId?: string;
  nim?: string;
  email?: string;
}): Promise<ServerUser[]> {
  const db = getDb();
  const clauses = [];
  if (params.userId?.trim()) {
    clauses.push(eq(users.id, params.userId.trim()));
  }
  if (params.nim?.trim()) {
    const cleanNim = params.nim.trim().toLowerCase();
    clauses.push(sql`lower(${users.nim}) = ${cleanNim}`);
  }
  if (params.email?.trim()) {
    const cleanEmail = params.email.trim().toLowerCase();
    clauses.push(sql`lower(${users.email}) = ${cleanEmail}`);
  }
  if (clauses.length === 0) return [];
  const rows = await db
    .select()
    .from(users)
    .where(or(...clauses))
    .limit(10);
  return rows.map(mapUserRow);
}

export async function listAllUsers(): Promise<ServerUser[]> {
  const db = getDb();
  const rows = await db.select().from(users);
  return rows.map(mapUserRow);
}

export async function listUsersByRole(role: ServerUserRole): Promise<ServerUser[]> {
  const db = getDb();
  const rows = await db.select().from(users).where(eq(users.role, role));
  return rows.map(mapUserRow);
}

/**
 * Verifies scrypt OR legacy bcrypt password hash.
 * On a successful bcrypt login, transparently re-hashes with scrypt and saves.
 */
export async function verifyUserCredentials(
  identifier: string,
  password: string
): Promise<ServerUser | null> {
  const user = await findUserByEmailOrNim(identifier);
  if (!user || !user.passwordHash) return null;

  const check = verifyPasswordWithUpgrade(password, user.passwordHash, user.passwordHashAlgo);
  if (!check.valid) return null;

  if (check.needsRehash) {
    const upgradedHash = hashPassword(password);
    const db = getDb();
    await db
      .update(users)
      .set({
        passwordHash: upgradedHash,
        passwordHashAlgo: 'scrypt',
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));
    user.passwordHash = upgradedHash;
    user.passwordHashAlgo = 'scrypt';
  }

  return user;
}

export async function updateUserPassword(
  userId: string,
  newPassword: string,
  mustChangePassword = false
): Promise<ServerUser | null> {
  const db = getDb();
  const [row] = await db
    .update(users)
    .set({
      passwordHash: hashPassword(newPassword),
      passwordHashAlgo: 'scrypt',
      mustChangePassword,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  return row ? mapUserRow(row) : null;
}

export async function setMustChangePassword(userId: string, required: boolean): Promise<void> {
  const db = getDb();
  await db
    .update(users)
    .set({ mustChangePassword: required, updatedAt: new Date() })
    .where(eq(users.id, userId));
}

export async function setPendingRecoveryEmail(
  userId: string,
  recoveryEmail: string
): Promise<ServerUser | null> {
  const db = getDb();
  const clean = recoveryEmail.trim().toLowerCase();
  const [row] = await db
    .update(users)
    .set({
      recoveryEmail: clean,
      recoveryEmailVerified: false,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  return row ? mapUserRow(row) : null;
}

export async function updateUserSettings(
  userId: string,
  patch: {
    name?: string;
    language?: 'id' | 'en' | 'de';
    recoveryEmail?: string | null;
    recoveryPromptDismissed?: boolean;
    welcomeTourSeen?: boolean;
    preferredName?: string | null;
    avatarTint?: string | null;
    privacyNoticeVersion?: string;
  }
): Promise<{ user: ServerUser; recoveryEmailChanged: boolean; changedFields: string[] } | null> {
  const db = getDb();
  const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!existing) return null;

  const updateSet: Partial<typeof users.$inferInsert> = {
    updatedAt: new Date(),
  };
  let recoveryEmailChanged = false;
  const changedFields: string[] = [];

  if (typeof patch.name === 'string' && patch.name.trim() && patch.name.trim() !== existing.name) {
    updateSet.name = patch.name.trim();
    changedFields.push('name');
  }
  if (
    (patch.language === 'id' || patch.language === 'en' || patch.language === 'de') &&
    patch.language !== existing.language
  ) {
    updateSet.language = patch.language;
    changedFields.push('language');
  }
  if (patch.recoveryEmail !== undefined) {
    const nextEmail = patch.recoveryEmail ? patch.recoveryEmail.trim().toLowerCase() : null;
    const prevEmail = existing.recoveryEmail ? existing.recoveryEmail.trim().toLowerCase() : null;
    if (nextEmail !== prevEmail) {
      updateSet.recoveryEmail = nextEmail;
      // Changing recovery email always resets verification until confirmed by link
      updateSet.recoveryEmailVerified = false;
      recoveryEmailChanged = Boolean(nextEmail);
      changedFields.push('recoveryEmail');
    }
  }
  if (
    typeof patch.recoveryPromptDismissed === 'boolean' &&
    patch.recoveryPromptDismissed !== existing.recoveryPromptDismissed
  ) {
    updateSet.recoveryPromptDismissed = patch.recoveryPromptDismissed;
    changedFields.push('recoveryPromptDismissed');
  }
  if (
    typeof patch.welcomeTourSeen === 'boolean' &&
    patch.welcomeTourSeen !== existing.welcomeTourSeen
  ) {
    updateSet.welcomeTourSeen = patch.welcomeTourSeen;
    changedFields.push('welcomeTourSeen');
  }
  if (patch.preferredName !== undefined) {
    const cleanPref = patch.preferredName ? patch.preferredName.trim().slice(0, 60) : null;
    if (cleanPref !== (existing.preferredName ?? null)) {
      updateSet.preferredName = cleanPref;
      changedFields.push('preferredName');
    }
  }
  if (patch.avatarTint !== undefined) {
    const cleanTint = patch.avatarTint ? patch.avatarTint.trim().slice(0, 24) : null;
    if (cleanTint !== (existing.avatarTint ?? null)) {
      updateSet.avatarTint = cleanTint;
      changedFields.push('avatarTint');
    }
  }
  if (typeof patch.privacyNoticeVersion === 'string' && patch.privacyNoticeVersion.trim()) {
    updateSet.privacyNoticeVersion = patch.privacyNoticeVersion.trim().slice(0, 32);
    updateSet.privacyNoticeAcceptedAt = new Date();
    changedFields.push('privacyNoticeAcceptedAt');
  }

  const [row] = await db
    .update(users)
    .set(updateSet)
    .where(eq(users.id, userId))
    .returning();
  return row ? { user: mapUserRow(row), recoveryEmailChanged, changedFields } : null;
}

export async function updateUserAvatar(
  userId: string,
  avatarUrl: string | null,
  avatarStoragePath: string | null
): Promise<ServerUser | null> {
  const db = getDb();
  const [row] = await db
    .update(users)
    .set({
      avatarUrl,
      avatarStoragePath,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  return row ? mapUserRow(row) : null;
}
