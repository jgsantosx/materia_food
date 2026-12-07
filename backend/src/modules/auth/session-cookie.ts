import { getEnv } from "@/config/env";
import { isWellFormedToken } from "@/shared/security/tokens";

import { SESSION_ABSOLUTE_TTL_MS } from "./auth.config";

/**
 * Cookie de sessão: HttpOnly (inacessível a JavaScript), SameSite=Lax (não vai
 * em requisições cross-site que alteram estado), Path=/ e sem Domain (vale só
 * para o host exato — inclusive domínios personalizados das lojas).
 *
 * Em HTTPS usa o prefixo __Host- (o navegador exige Secure, Path=/ e ausência de
 * Domain). Em http://localhost (desenvolvimento) o prefixo e o Secure são omitidos.
 */

function isSecure(): boolean {
  return getEnv().FRONTEND_URL.startsWith("https://");
}

export function sessionCookieName(): string {
  return isSecure() ? "__Host-fc_session" : "fc_session";
}

function serialize(value: string, maxAgeSeconds: number): string {
  const attributes = [`${sessionCookieName()}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  if (isSecure()) attributes.push("Secure");
  return attributes.join("; ");
}

export function buildSessionCookie(token: string): string {
  return serialize(token, Math.floor(SESSION_ABSOLUTE_TTL_MS / 1_000));
}

export function buildClearedSessionCookie(): string {
  return serialize("", 0);
}

/** Lê o token do cookie; valores malformados são ignorados sem consultar o banco. */
export function readSessionToken(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  const name = sessionCookieName();
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1 || part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    return isWellFormedToken(value) ? value : null;
  }
  return null;
}
