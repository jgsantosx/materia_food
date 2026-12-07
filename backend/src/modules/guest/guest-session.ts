import { getEnv } from "@/config/env";
import { getPrisma } from "@/shared/database/prisma";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";
import { generateToken, hashToken, isWellFormedToken, pseudonymize } from "@/shared/security/tokens";

/**
 * Sessão de visitante (guest checkout): permite carrinho e pedido SEM conta.
 *
 *  • Token opaco de 256 bits num cookie próprio (`__Host-fc_guest` em HTTPS,
 *    `fc_guest` em http://localhost), HttpOnly, SameSite=Lax, Path=/, sem Domain.
 *    Independente do cookie de sessão da equipe.
 *  • O banco guarda só o HMAC do token (como nas sessões de usuário).
 *  • Criada sob demanda, na primeira alteração do carrinho: quem só olha o
 *    cardápio não gera registro.
 *  • Expira após 30 dias sem uso (renovação deslizante, gravada no máximo 1×/hora).
 *  • Tabela global (sem tenant): o carrinho e os pedidos ligados a ela ficam no
 *    tenant da loja, protegidos por RLS.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;
export const GUEST_SESSION_TTL_MS = 30 * DAY_MS;
const TOUCH_INTERVAL_MS = 60 * 60 * 1_000;
const TOKEN_PURPOSE = "guest";

export const GUEST_RATE_LIMITS = {
  /** Novas sessões de visitante por IP (o cookie é reaproveitado nas visitas seguintes). */
  createByIp: { name: "guest:create:ip", limit: 60, windowSeconds: 60 * 60 },
} as const;

export interface GuestSession {
  id: string;
  expiresAt: Date;
}

export interface GuestSessionResult {
  session: GuestSession;
  /** Set-Cookie a devolver (sessão nova ou renovada); null se nada mudou. */
  cookie: string | null;
}

function isSecure(): boolean {
  return getEnv().FRONTEND_URL.startsWith("https://");
}

export function guestCookieName(): string {
  return isSecure() ? "__Host-fc_guest" : "fc_guest";
}

function buildCookie(token: string): string {
  const attributes = [`${guestCookieName()}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${Math.floor(GUEST_SESSION_TTL_MS / 1_000)}`];
  if (isSecure()) attributes.push("Secure");
  return attributes.join("; ");
}

function readToken(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  const name = guestCookieName();
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1 || part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    return isWellFormedToken(value) ? value : null;
  }
  return null;
}

/** Sessão válida do visitante, se houver (renova a validade quando necessário). */
export async function findGuestSession(request: Request, now = new Date()): Promise<GuestSessionResult | null> {
  const token = readToken(request);
  if (!token) return null;
  const prisma = getPrisma();
  const row = await prisma.guestSession.findUnique({
    where: { tokenHash: hashToken(token, TOKEN_PURPOSE) },
    select: { id: true, expiresAt: true, lastSeenAt: true },
  });
  if (!row || row.expiresAt <= now) return null;
  if (now.getTime() - row.lastSeenAt.getTime() < TOUCH_INTERVAL_MS) {
    return { session: { id: row.id, expiresAt: row.expiresAt }, cookie: null };
  }
  const expiresAt = new Date(now.getTime() + GUEST_SESSION_TTL_MS);
  await prisma.guestSession.update({ where: { id: row.id }, data: { lastSeenAt: now, expiresAt } });
  return { session: { id: row.id, expiresAt }, cookie: buildCookie(token) };
}

/** Sessão do visitante, criando uma nova (com limite por IP) se ainda não existir. */
export async function ensureGuestSession(request: Request, client: ClientInfo, now = new Date()): Promise<GuestSessionResult> {
  const existing = await findGuestSession(request, now);
  if (existing) return existing;
  await enforceRateLimit(GUEST_RATE_LIMITS.createByIp, pseudonymize(client.ipAddress ?? "unknown", "ip"));
  const token = generateToken();
  const expiresAt = new Date(now.getTime() + GUEST_SESSION_TTL_MS);
  const row = await getPrisma().guestSession.create({
    data: { tokenHash: hashToken(token, TOKEN_PURPOSE), expiresAt, lastSeenAt: now },
    select: { id: true },
  });
  return { session: { id: row.id, expiresAt }, cookie: buildCookie(token) };
}

/** Acrescenta o Set-Cookie da sessão de visitante à resposta, quando houver. */
export function withGuestCookie(response: Response, cookie: string | null | undefined): Response {
  if (cookie) response.headers.append("set-cookie", cookie);
  return response;
}

/** Retenção: sessões de visitante expiradas são apagadas (carrinhos vão junto, por cascata). */
export async function purgeExpiredGuestSessions(now = new Date()): Promise<number> {
  const result = await getPrisma().guestSession.deleteMany({ where: { expiresAt: { lt: now } } });
  return result.count;
}
