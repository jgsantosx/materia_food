import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { getEnv } from "@/config/env";

/**
 * Tokens opacos (sessão, links de e-mail, rastreamento de pedido).
 *
 *  • 256 bits aleatórios em base64url (43 caracteres): impossível de adivinhar.
 *  • O banco guarda só HMAC-SHA256(AUTH_SECRET, token). Quem obtiver uma cópia
 *    do banco não consegue usar os hashes como tokens nem fabricar um par
 *    token↔hash válido sem o segredo (que fica só no ambiente).
 *  • Trocar AUTH_SECRET invalida todas as sessões e links pendentes.
 */

const TOKEN_BYTES = 32;
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function isWellFormedToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

/** HMAC-SHA256 em hex (64 caracteres), com separação de domínio por propósito. */
export function hashToken(token: string, purpose = "token"): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(`${purpose}:${token}`).digest("hex");
}

/** Pseudônimo estável de um identificador (e-mail, IP) para chaves de rate limit. */
export function pseudonymize(value: string, purpose: string): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(`${purpose}:${value}`).digest("base64url").slice(0, 32);
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
