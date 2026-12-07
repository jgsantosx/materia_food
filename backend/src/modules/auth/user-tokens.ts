import type { UserTokenPurpose } from "@/generated/prisma/enums";
import type { PlatformDb } from "@/shared/database/tenant-context";
import { AppError } from "@/shared/errors";
import { generateToken, hashToken, isWellFormedToken } from "@/shared/security/tokens";

import { USER_TOKEN_TTL_MS } from "./auth.config";

/**
 * Tokens de uso único enviados por e-mail (cadastro, convite, recuperação).
 * O link leva o token no fragmento da URL (#token=...), que o navegador não
 * envia a servidores nem em Referer; o banco guarda só o HMAC.
 */

const TOKEN_HASH_PURPOSE = "user-token";

export const TOKEN_INVALID = "TOKEN_INVALID";

export function invalidTokenError(): AppError {
  return new AppError(400, TOKEN_INVALID, "Este link é inválido ou expirou. Solicite um novo.");
}

export function hashUserToken(token: string): string {
  return hashToken(token, TOKEN_HASH_PURPOSE);
}

/** Emite um token novo e invalida os anteriores ainda não usados do mesmo propósito. */
export async function issueUserToken(db: PlatformDb, userId: string, purpose: UserTokenPurpose): Promise<string> {
  const now = new Date();
  await db.userToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: now } });
  const token = generateToken();
  await db.userToken.create({
    data: {
      userId,
      purpose,
      tokenHash: hashUserToken(token),
      expiresAt: new Date(now.getTime() + USER_TOKEN_TTL_MS[purpose]),
    },
  });
  return token;
}

const userTokenSelect = {
  id: true,
  purpose: true,
  expiresAt: true,
  usedAt: true,
  user: { select: { id: true, email: true, name: true, status: true, deletedAt: true, emailVerifiedAt: true } },
} as const;

/** Busca um token válido (não usado, não expirado, de usuário ativo) ou lança TOKEN_INVALID. */
export async function findValidUserToken(db: PlatformDb, token: string) {
  if (!isWellFormedToken(token)) throw invalidTokenError();
  const record = await db.userToken.findUnique({ where: { tokenHash: hashUserToken(token) }, select: userTokenSelect });
  if (
    !record ||
    record.usedAt !== null ||
    record.expiresAt.getTime() <= Date.now() ||
    record.user.status !== "ACTIVE" ||
    record.user.deletedAt !== null
  ) {
    throw invalidTokenError();
  }
  return record;
}
