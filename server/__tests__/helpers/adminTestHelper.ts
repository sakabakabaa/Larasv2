import { getDb } from '../../db/client.ts';
import { users } from '../../db/schema.ts';
import { createSession } from '../../repositories/sessionsRepo.ts';
import type { ServerUserRole } from '../../repositories/usersRepo.ts';
import { hashPassword } from '../../security.ts';

export async function createTestUserWithSession(params: {
  id: string;
  role: ServerUserRole;
  name: string;
  email: string;
  nim?: string;
  initials?: string;
  password?: string;
  status?: 'active' | 'deactivated';
  mustChangePassword?: boolean;
}) {
  const db = getDb();
  const now = new Date();
  await db.insert(users).values({
    id: params.id,
    role: params.role,
    status: params.status ?? 'active',
    name: params.name,
    email: params.email,
    nim: params.nim ?? null,
    initials: params.initials ?? params.name.slice(0, 2).toUpperCase(),
    passwordHash: params.password ? hashPassword(params.password) : null,
    passwordHashAlgo: 'scrypt',
    mustChangePassword: params.mustChangePassword ?? false,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });

  const session = await createSession(params.id);
  return { id: params.id, token: session.token, sessionId: session.id };
}

export async function createTestAdminSession(
  id = 'test-admin',
  email = 'test-admin@example.test',
  name = 'Test Platform Admin'
) {
  return createTestUserWithSession({
    id,
    role: 'admin',
    name,
    email,
    initials: 'PA',
    password: 'AdminTestPassword123!',
  });
}
