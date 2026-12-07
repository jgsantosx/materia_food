import { getPrisma } from "@/shared/database/prisma";
import type { PlatformDb } from "@/shared/database/tenant-context";
import type { ClientInfo } from "@/shared/security/client-info";
import { generateToken, hashToken } from "@/shared/security/tokens";

import {
  MAX_ACTIVE_SESSIONS_PER_USER,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  SESSION_TOUCH_INTERVAL_MS,
} from "./auth.config";
import type { AuthContext } from "./auth.types";

/**
 * Sessões opacas (docs/ARCHITECTURE.md D4): o cookie leva um token aleatório de
 * 256 bits; o banco guarda só o HMAC. Logout e revogação são imediatos, e o
 * usuário pode listar e encerrar as próprias sessões.
 */

const SESSION_HASH_PURPOSE = "session";

export interface IssuedSession {
  sessionId: string;
  token: string;
  expiresAt: Date;
}

function hashSessionToken(token: string): string {
  return hashToken(token, SESSION_HASH_PURPOSE);
}

function slidingExpiry(createdAt: Date, now: Date): Date {
  return new Date(Math.min(now.getTime() + SESSION_IDLE_TTL_MS, createdAt.getTime() + SESSION_ABSOLUTE_TTL_MS));
}

/** Cria uma sessão nova (sempre um token novo: impede fixação de sessão). */
export async function createSession(db: PlatformDb, userId: string, client: ClientInfo): Promise<IssuedSession> {
  const now = new Date();
  const token = generateToken();
  const session = await db.session.create({
    data: {
      userId,
      tokenHash: hashSessionToken(token),
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
      expiresAt: slidingExpiry(now, now),
      lastUsedAt: now,
    },
    select: { id: true, expiresAt: true },
  });

  const excess = await db.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: [{ lastUsedAt: "desc" }, { id: "desc" }],
    skip: MAX_ACTIVE_SESSIONS_PER_USER,
    select: { id: true },
  });
  if (excess.length > 0) {
    await db.session.updateMany({ where: { id: { in: excess.map(({ id }) => id) } }, data: { revokedAt: now } });
  }

  return { sessionId: session.id, token, expiresAt: session.expiresAt };
}

/** Resolve o token do cookie. Sessão revogada/expirada ou usuário inativo → null. */
export async function resolveSession(token: string): Promise<AuthContext | null> {
  const prisma = getPrisma();
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: {
      id: true,
      createdAt: true,
      lastUsedAt: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { id: true, email: true, name: true, status: true, deletedAt: true } },
    },
  });
  const now = new Date();
  if (
    !session ||
    session.revokedAt !== null ||
    session.expiresAt.getTime() <= now.getTime() ||
    session.user.status !== "ACTIVE" ||
    session.user.deletedAt !== null
  ) {
    return null;
  }

  if (now.getTime() - session.lastUsedAt.getTime() >= SESSION_TOUCH_INTERVAL_MS) {
    await prisma.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastUsedAt: now, expiresAt: slidingExpiry(session.createdAt, now) },
    });
  }

  return { sessionId: session.id, userId: session.user.id, email: session.user.email, name: session.user.name };
}

export async function revokeSession(db: PlatformDb, userId: string, sessionId: string): Promise<boolean> {
  const { count } = await db.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count > 0;
}

export async function revokeUserSessions(
  db: PlatformDb,
  userId: string,
  options: { exceptSessionId?: string } = {},
): Promise<number> {
  const { count } = await db.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(options.exceptSessionId ? { id: { not: options.exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date() },
  });
  return count;
}

export async function listActiveSessions(userId: string) {
  return getPrisma().session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: [{ lastUsedAt: "desc" }, { id: "desc" }],
    select: { id: true, ipAddress: true, userAgent: true, createdAt: true, lastUsedAt: true, expiresAt: true },
  });
}
