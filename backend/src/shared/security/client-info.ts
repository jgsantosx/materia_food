import { isIP } from "node:net";

import { getEnv } from "@/config/env";

/**
 * IP e user-agent do cliente, para rate limit, sessões e auditoria.
 *
 * O Next.js 16 não expõe o IP do socket nos Route Handlers; quando o cabeçalho
 * não vem, o próprio servidor do Next preenche X-Forwarded-For com o endereço do
 * socket. Atrás de N proxies confiáveis (TRUSTED_PROXY_HOPS), o IP do cliente é
 * o N-ésimo valor contado da direita: valores mais à esquerda podem ter sido
 * forjados pelo cliente. Por isso o backend NÃO deve ser exposto diretamente à
 * internet: só o proxy (Caddy) fala com ele.
 */

export interface ClientInfo {
  ipAddress: string | null;
  userAgent: string | null;
}

const USER_AGENT_MAX = 512;

export function clientIpFrom(headers: Headers, trustedHops: number): string | null {
  if (trustedHops <= 0) return null;
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((value) => normalizeIp(value.trim()))
    .filter((value): value is string => value !== null);
  if (chain.length === 0) return null;
  return chain[Math.max(0, chain.length - trustedHops)] ?? null;
}

export function getClientInfo(request: Request): ClientInfo {
  const userAgent = request.headers.get("user-agent")?.slice(0, USER_AGENT_MAX).trim() || null;
  return { ipAddress: clientIpFrom(request.headers, getEnv().TRUSTED_PROXY_HOPS), userAgent };
}

function normalizeIp(value: string): string | null {
  if (!value) return null;
  // IPv6 mapeado para IPv4 (::ffff:10.0.0.1) → 10.0.0.1
  const unmapped = value.startsWith("::ffff:") && isIP(value.slice(7)) === 4 ? value.slice(7) : value;
  return isIP(unmapped) ? unmapped : null;
}
