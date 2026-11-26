import { eq, sql } from 'drizzle-orm';
import { ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN } from './config.ts';
import { getDb } from './db/client.ts';
import { sessions, users } from './db/schema.ts';
import { appendAudit } from './repositories/auditRepo.ts';
import { generateSecureToken, hashPassword } from './security.ts';

export interface CreateOrResetAdminOptions {
  email: string;
  password: string;
  name?: string;
  resetPassword?: boolean;
}

export interface CreateOrResetAdminResult {
  action: 'created' | 'reset';
  adminId: string;
  email: string;
}

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export async function createOrResetAdminAccount(
  options: CreateOrResetAdminOptions
): Promise<CreateOrResetAdminResult> {
  const cleanEmail = (options.email ?? '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('A valid --email address is required.');
  }

  const password = options.password ?? '';
  if (password.length < ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN) {
    throw new Error(
      `Password must be at least ${ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN} characters.`
    );
  }

  const cleanName = (options.name ?? '').trim() || 'Platform Administrator';
  const resetPassword = Boolean(options.resetPassword);
  const db = getDb();
  const now = new Date();
  const passwordHash = hashPassword(password);

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${cleanEmail}`)
      .for('update');

    if (resetPassword) {
      if (!existing) {
        throw new Error('No admin account found with that email.');
      }
      if (existing.role !== 'admin') {
        throw new Error('Refusing to reset password: target account is not an admin.');
      }

      await tx
        .update(users)
        .set({
          passwordHash,
          passwordHashAlgo: 'scrypt',
          mustChangePassword: true,
          status: 'active',
          deactivatedAt: null,
          deactivatedBy: null,
          updatedAt: now,
        })
        .where(eq(users.id, existing.id));

      await tx.delete(sessions).where(eq(sessions.userId, existing.id));

      await appendAudit(
        {
          category: 'auth',
          actorId: existing.id,
          actorName: existing.name,
          actorRole: 'admin',
          action: 'Admin Password Reset via CLI',
          target: existing.email,
          targetId: existing.id,
          details:
            'Reset admin password, required password change on next login, and revoked active sessions via break-glass CLI.',
        },
        tx
      );

      return {
        action: 'reset' as const,
        adminId: existing.id,
        email: existing.email,
      };
    }

    if (existing) {
      throw new Error(
        'An account with that email already exists. Pass --reset-password if resetting an existing admin.'
      );
    }

    const adminId = `adm-${generateSecureToken(8)}`;
    const [inserted] = await tx
      .insert(users)
      .values({
        id: adminId,
        role: 'admin',
        status: 'active',
        name: cleanName,
        email: cleanEmail,
        initials: deriveInitials(cleanName),
        language: 'id',
        passwordHash,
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
        action: 'Admin Created via CLI',
        target: inserted.email,
        targetId: inserted.id,
        details: 'Created admin account via break-glass CLI.',
      },
      tx
    );

    return {
      action: 'created' as const,
      adminId: inserted.id,
      email: inserted.email,
    };
  });
}
