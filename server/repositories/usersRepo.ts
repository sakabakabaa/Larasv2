import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { appMeta, users } from '../db/schema.ts';
import { hashPassword, PasswordHashAlgo, verifyPasswordWithUpgrade } from '../security.ts';
import { appendAudit } from './auditRepo.ts';

export type ServerUserRole = 'dosen' | 'mahasiswa';

export interface ServerUser {
  id: string;
  role: ServerUserRole;
  name: string;
  email: string;
  nim?: string;
  major?: string;
  year?: string;
  initials: string;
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
    name: row.name,
    email: row.email,
    nim: row.nim ?? undefined,
    major: row.major ?? undefined,
    year: row.year ?? undefined,
    initials: row.initials,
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
    name: user.name,
    email: user.email,
    nim: user.nim,
    major: user.major,
    year: user.year,
    initials: user.initials,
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

  const claimed = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(appMeta)
      .where(eq(appMeta.id, 'workspace_claimed'))
      .for('update');
    if (existing?.value === 'true') return false;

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
      return false;
    }

    const updatedRows = await tx
      .update(users)
      .set({ passwordHash: hash, passwordHashAlgo: 'scrypt', updatedAt: now })
      .where(sql`${users.passwordHash} IS NULL`)
      .returning({ id: users.id });

    if (updatedRows.length === 0) {
      return false;
    }

    await tx
      .insert(appMeta)
      .values({ id: 'workspace_claimed', value: 'true', createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: appMeta.id,
        set: { value: 'true', updatedAt: now },
      });
    return true;
  });

  if (claimed) {
    await appendAudit({
      category: 'auth',
      actorName: 'Workspace Setup',
      actorRole: 'dosen',
      action: 'Initial Workspace Claimed',
      target: 'LARAS Academic Workspace Accounts',
      targetId: 'workspace_claimed',
      details: 'Configured initial scrypt-hashed password for seeded faculty and student accounts.',
    });
  }
  return claimed;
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
  }
): Promise<{ user: ServerUser; recoveryEmailChanged: boolean } | null> {
  const db = getDb();
  const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!existing) return null;

  const updateSet: Partial<typeof users.$inferInsert> = {
    updatedAt: new Date(),
  };
  let recoveryEmailChanged = false;

  if (typeof patch.name === 'string' && patch.name.trim()) {
    updateSet.name = patch.name.trim();
  }
  if (patch.language === 'id' || patch.language === 'en' || patch.language === 'de') {
    updateSet.language = patch.language;
  }
  if (patch.recoveryEmail !== undefined) {
    const nextEmail = patch.recoveryEmail ? patch.recoveryEmail.trim().toLowerCase() : null;
    const prevEmail = existing.recoveryEmail ? existing.recoveryEmail.trim().toLowerCase() : null;
    if (nextEmail !== prevEmail) {
      updateSet.recoveryEmail = nextEmail;
      // Changing recovery email always resets verification until confirmed by link
      updateSet.recoveryEmailVerified = false;
      recoveryEmailChanged = Boolean(nextEmail);
    }
  }
  if (typeof patch.recoveryPromptDismissed === 'boolean') {
    updateSet.recoveryPromptDismissed = patch.recoveryPromptDismissed;
  }
  if (typeof patch.welcomeTourSeen === 'boolean') {
    updateSet.welcomeTourSeen = patch.welcomeTourSeen;
  }

  const [row] = await db
    .update(users)
    .set(updateSet)
    .where(eq(users.id, userId))
    .returning();
  return row ? { user: mapUserRow(row), recoveryEmailChanged } : null;
}
