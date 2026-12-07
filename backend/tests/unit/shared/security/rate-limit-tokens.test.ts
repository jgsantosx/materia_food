import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { resetEnvCache } from "@/config/env";
import { RateLimitError } from "@/shared/errors";
import { consumeRateLimit, enforceRateLimit, resetRateLimit, resetRateLimitStateForTests } from "@/shared/security/rate-limit";
import { generateToken, hashToken, isWellFormedToken, pseudonymize, safeEqual } from "@/shared/security/tokens";

beforeAll(() => {
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://u:p@localhost:5432/db",
    FRONTEND_URL: "http://localhost:3000",
    BACKEND_URL: "http://localhost:4000",
    AUTH_SECRET: "s".repeat(48),
  });
  delete process.env.REDIS_URL;
  resetEnvCache();
});

afterAll(() => {
  vi.useRealTimers();
});

describe("rate limit (memória, sem Redis)", () => {
  const rule = { name: "teste", limit: 3, windowSeconds: 60 };

  beforeEach(() => {
    resetRateLimitStateForTests();
    vi.useFakeTimers();
  });

  it("permite até o limite, depois bloqueia com Retry-After", async () => {
    const results = [];
    for (let attempt = 0; attempt < 4; attempt += 1) results.push(await consumeRateLimit(rule, "ana@exemplo.com"));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]).toMatchObject({ remaining: 0, retryAfterSeconds: 60 });
    await expect(enforceRateLimit(rule, "ana@exemplo.com")).rejects.toBeInstanceOf(RateLimitError);
  });

  it("contadores separados por identificador e por regra", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) await consumeRateLimit(rule, "a");
    expect((await consumeRateLimit(rule, "b")).allowed).toBe(true);
    expect((await consumeRateLimit({ ...rule, name: "outra" }, "a")).allowed).toBe(true);
  });

  it("janela fixa: libera após expirar; reset zera na hora", async () => {
    for (let attempt = 0; attempt < 4; attempt += 1) await consumeRateLimit(rule, "a");
    vi.advanceTimersByTime(60_001);
    expect((await consumeRateLimit(rule, "a")).count).toBe(1);

    await consumeRateLimit(rule, "a");
    await resetRateLimit(rule, "a");
    expect((await consumeRateLimit(rule, "a")).count).toBe(1);
  });
});

describe("tokens", () => {
  it("gera 256 bits em base64url, sempre diferentes", () => {
    const tokens = new Set(Array.from({ length: 100 }, generateToken));
    expect(tokens.size).toBe(100);
    for (const token of tokens) expect(isWellFormedToken(token)).toBe(true);
    expect(isWellFormedToken("curto")).toBe(false);
    expect(isWellFormedToken(`${"a".repeat(42)}=`)).toBe(false);
  });

  it("hash HMAC com separação por propósito; não revela o token", () => {
    const token = generateToken();
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token, "session")).not.toBe(hashToken(token, "SIGNUP"));
    expect(hashToken(token)).not.toContain(token);
  });

  it("o hash depende do AUTH_SECRET (trocar o segredo invalida tokens)", () => {
    const token = generateToken();
    const before = hashToken(token);
    process.env.AUTH_SECRET = "t".repeat(48);
    resetEnvCache();
    expect(hashToken(token)).not.toBe(before);
  });

  it("pseudonimiza identificadores e compara em tempo constante", () => {
    expect(pseudonymize("ana@exemplo.com", "x")).not.toContain("ana");
    expect(pseudonymize("ana@exemplo.com", "x")).toBe(pseudonymize("ana@exemplo.com", "x"));
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
