import { AsyncLocalStorage } from 'node:async_hooks';
import type { ServerUser } from './repositories/usersRepo.ts';

export interface RequestActorContext {
  actorUser?: ServerUser;
  effectiveUser?: ServerUser;
  impersonationMode?: 'view' | 'full' | null;
  requestId?: string;
}

const actorStorage = new AsyncLocalStorage<RequestActorContext>();

export function runWithRequestActorContext<T>(ctx: RequestActorContext, fn: () => T): T {
  const prev = actorStorage.getStore();
  const merged: RequestActorContext = {
    requestId: ctx.requestId ?? prev?.requestId,
    actorUser: ctx.actorUser ?? prev?.actorUser,
    effectiveUser: ctx.effectiveUser ?? prev?.effectiveUser,
    impersonationMode: ctx.impersonationMode !== undefined ? ctx.impersonationMode : prev?.impersonationMode,
  };
  return actorStorage.run(merged, fn);
}

export function getRequestActorContext(): RequestActorContext | undefined {
  return actorStorage.getStore();
}

export interface AuditActorInfo {
  actorId: string | null;
  actorRole: string;
  actorName: string;
  actedByAdminId?: string | null;
  actedByAdminName?: string | null;
}

export function getAuditActor(req?: {
  authUser?: ServerUser;
  authActor?: ServerUser;
  impersonation?: { active: boolean; mode: 'view' | 'full' } | null;
}): AuditActorInfo {
  const ctx = getRequestActorContext();
  const effective = req?.authUser ?? ctx?.effectiveUser;
  const actor = req?.authActor ?? ctx?.actorUser;
  const isImpersonating =
    Boolean(req ? req.impersonation?.active : ctx?.impersonationMode) &&
    Boolean(actor && effective && actor.id !== effective.id);

  return {
    actorId: effective?.id ?? null,
    actorRole: effective?.role ?? 'system',
    actorName: effective?.name ?? 'System',
    ...(isImpersonating && actor
      ? { actedByAdminId: actor.id, actedByAdminName: actor.name }
      : {}),
  };
}

export function getActedByAdminStamp(explicit?: {
  actedByAdminId?: string | null;
  actedByAdminName?: string | null;
}): { actedByAdminId: string | null; actedByAdminName: string | null } {
  if (explicit && explicit.actedByAdminId !== undefined) {
    return {
      actedByAdminId: explicit.actedByAdminId ?? null,
      actedByAdminName: explicit.actedByAdminName ?? null,
    };
  }
  const ctx = getRequestActorContext();
  if (
    ctx?.actorUser &&
    ctx.effectiveUser &&
    ctx.impersonationMode &&
    ctx.actorUser.id !== ctx.effectiveUser.id
  ) {
    return {
      actedByAdminId: ctx.actorUser.id,
      actedByAdminName: ctx.actorUser.name,
    };
  }
  return { actedByAdminId: null, actedByAdminName: null };
}

export function getSubmissionAdminStampFields():
  | { lastActedByAdminId: string; lastActedByAdminName: string | null }
  | Record<string, never> {
  const stamp = getActedByAdminStamp();
  if (!stamp.actedByAdminId) return {};
  return {
    lastActedByAdminId: stamp.actedByAdminId,
    lastActedByAdminName: stamp.actedByAdminName,
  };
}
