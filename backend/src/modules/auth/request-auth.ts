import { AppError, ErrorCode } from "@/shared/errors";

import type { AuthContext } from "./auth.types";
import { resolveSession } from "./session.service";
import { buildClearedSessionCookie, readSessionToken } from "./session-cookie";

/**
 * Autenticação da requisição a partir do cookie de sessão.
 * Cookie presente mas inválido/expirado → 401 que também apaga o cookie.
 */

export async function optionalSession(request: Request): Promise<AuthContext | null> {
  const token = readSessionToken(request);
  return token ? resolveSession(token) : null;
}

export async function requireSession(request: Request): Promise<AuthContext> {
  const token = readSessionToken(request);
  if (!token) {
    throw new AppError(401, ErrorCode.UNAUTHENTICATED, "Autenticação necessária.");
  }
  const auth = await resolveSession(token);
  if (!auth) {
    throw new AppError(401, ErrorCode.UNAUTHENTICATED, "Sua sessão expirou. Entre novamente.", {
      headers: { "Set-Cookie": buildClearedSessionCookie() },
    });
  }
  return auth;
}
