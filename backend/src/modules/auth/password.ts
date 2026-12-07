import { randomBytes } from "node:crypto";

import { hash, verify } from "@node-rs/argon2";

/**
 * Hash de senha com Argon2id (recomendação OWASP: m=19 MiB, t=2, p=1).
 * `@node-rs/argon2` usa binários pré-compilados (glibc e musl/Alpine), sem node-gyp.
 */

const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const; // algoritmo padrão: Argon2id
const CURRENT_PARAMS_PREFIX = "$argon2id$v=19$m=19456,t=2,p=1$";

/** Valor de password_hash de contas que ainda não definiram senha (cadastro/convite pendente). */
export const UNUSABLE_PASSWORD_HASH = "!";

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export function hasUsablePassword(storedHash: string): boolean {
  return storedHash.startsWith("$argon2");
}

export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  if (!hasUsablePassword(storedHash)) return false;
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}

/** O hash foi gerado com parâmetros antigos e deve ser refeito no próximo login. */
export function needsRehash(storedHash: string): boolean {
  return !storedHash.startsWith(CURRENT_PARAMS_PREFIX);
}

let decoyHash: Promise<string> | undefined;

/**
 * Executa uma verificação Argon2 descartável. Usada quando o e-mail não existe,
 * para que o tempo de resposta do login não revele quais contas existem.
 */
export async function burnPasswordVerification(password: string): Promise<void> {
  decoyHash ??= hashPassword(randomBytes(18).toString("base64url"));
  await verify(await decoyHash, password).catch(() => false);
}
