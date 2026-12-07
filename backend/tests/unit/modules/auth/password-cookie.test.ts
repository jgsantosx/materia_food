import { beforeEach, describe, expect, it } from "vitest";

import { resetEnvCache } from "@/config/env";
import {
  hashPassword,
  hasUsablePassword,
  needsRehash,
  UNUSABLE_PASSWORD_HASH,
  verifyPassword,
} from "@/modules/auth/password";
import { buildClearedSessionCookie, buildSessionCookie, readSessionToken, sessionCookieName } from "@/modules/auth/session-cookie";
import { generateToken } from "@/shared/security/tokens";

function useEnv(frontendUrl: string) {
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://u:p@localhost:5432/db",
    FRONTEND_URL: frontendUrl,
    BACKEND_URL: "http://localhost:4000",
    AUTH_SECRET: "s".repeat(48),
  });
  resetEnvCache();
}

describe("senhas (Argon2id)", () => {
  it("gera hash Argon2id com os parâmetros atuais e verifica", async () => {
    const hash = await hashPassword("frase longa e segura");
    expect(hash.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(needsRehash(hash)).toBe(false);
    expect(await verifyPassword(hash, "frase longa e segura")).toBe(true);
    expect(await verifyPassword(hash, "frase longa e errada")).toBe(false);
  });

  it("conta sem senha definida ou hash corrompido nunca autentica", async () => {
    expect(hasUsablePassword(UNUSABLE_PASSWORD_HASH)).toBe(false);
    expect(await verifyPassword(UNUSABLE_PASSWORD_HASH, "qualquer")).toBe(false);
    expect(await verifyPassword("$argon2id$corrompido", "qualquer")).toBe(false);
  });

  it("marca hashes com parâmetros antigos para refazer no próximo login", () => {
    expect(needsRehash("$argon2id$v=19$m=4096,t=3,p=1$abc$def")).toBe(true);
  });
});

describe("cookie de sessão", () => {
  beforeEach(() => useEnv("http://localhost:3000"));

  it("desenvolvimento (http): HttpOnly + SameSite=Lax, sem Secure", () => {
    const token = generateToken();
    expect(sessionCookieName()).toBe("fc_session");
    expect(buildSessionCookie(token)).toBe(`fc_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
    expect(buildClearedSessionCookie()).toBe("fc_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  });

  it("produção (https): prefixo __Host- e Secure", () => {
    useEnv("https://app.foodcommerce.com.br");
    expect(buildSessionCookie(generateToken())).toMatch(/^__Host-fc_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  });

  it("lê só o cookie certo e ignora valores malformados", () => {
    const token = generateToken();
    const read = (cookie: string) => readSessionToken(new Request("http://localhost:4000", { headers: { cookie } }));
    expect(read(`outro=1; fc_session=${token}; tema=escuro`)).toBe(token);
    expect(read("fc_session=nao-e-token")).toBeNull();
    expect(read("x_fc_session=" + token)).toBeNull();
    expect(read("")).toBeNull();
  });
});
