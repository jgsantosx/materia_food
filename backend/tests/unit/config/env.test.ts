import { describe, expect, it } from "vitest";

import { EnvValidationError, parseEnv } from "@/config/env";

const validEnv = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://food_app:secret@localhost:5432/food_commerce",
  FRONTEND_URL: "https://app.foodcommerce.com.br",
  BACKEND_URL: "https://api.foodcommerce.com.br",
  AUTH_SECRET: "a".repeat(64),
};

describe("parseEnv", () => {
  it("aceita uma configuração válida e aplica padrões", () => {
    const env = parseEnv(validEnv);
    expect(env.DATABASE_POOL_MAX).toBe(10);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.API_DOCS_ENABLED).toBe(false);
    expect(env.REDIS_URL).toBeUndefined();
    expect(env.CORS_ORIGINS).toEqual([]);
  });

  it("falha listando todas as variáveis obrigatórias ausentes", () => {
    try {
      parseEnv({});
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const issues = (error as EnvValidationError).issues.join("\n");
      for (const key of ["DATABASE_URL", "FRONTEND_URL", "BACKEND_URL", "AUTH_SECRET"]) {
        expect(issues).toContain(key);
      }
    }
  });

  it("nunca inclui valores (possíveis segredos) nas mensagens de erro", () => {
    const secret = "super-secret-password-value";
    try {
      parseEnv({ ...validEnv, DATABASE_URL: `mysql://user:${secret}@host/db`, AUTH_SECRET: "curto" });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
      expect((error as Error).message).not.toContain("curto");
    }
  });

  it("rejeita AUTH_SECRET com menos de 32 caracteres", () => {
    expect(() => parseEnv({ ...validEnv, AUTH_SECRET: "x".repeat(31) })).toThrow(/AUTH_SECRET/);
  });

  it("exige URL postgresql:// em DATABASE_URL", () => {
    expect(() => parseEnv({ ...validEnv, DATABASE_URL: "mysql://u:p@h/db" })).toThrow(/DATABASE_URL/);
  });

  it("trata REDIS_URL vazio como não configurado", () => {
    expect(parseEnv({ ...validEnv, REDIS_URL: "" }).REDIS_URL).toBeUndefined();
    expect(parseEnv({ ...validEnv, REDIS_URL: "redis://:pw@redis:6379/0" }).REDIS_URL).toBe("redis://:pw@redis:6379/0");
  });

  it("normaliza CORS_ORIGINS para origens e rejeita entradas inválidas", () => {
    const env = parseEnv({ ...validEnv, CORS_ORIGINS: " https://a.com , http://localhost:3000 ,," });
    expect(env.CORS_ORIGINS).toEqual(["https://a.com", "http://localhost:3000"]);

    expect(() => parseEnv({ ...validEnv, CORS_ORIGINS: "https://a.com/path" })).toThrow(/CORS_ORIGINS/);
    expect(() => parseEnv({ ...validEnv, CORS_ORIGINS: "not-a-url" })).toThrow(/CORS_ORIGINS/);
  });

  it("interpreta API_DOCS_ENABLED como booleano", () => {
    expect(parseEnv({ ...validEnv, API_DOCS_ENABLED: "true" }).API_DOCS_ENABLED).toBe(true);
    expect(parseEnv({ ...validEnv, API_DOCS_ENABLED: "false" }).API_DOCS_ENABLED).toBe(false);
    expect(() => parseEnv({ ...validEnv, API_DOCS_ENABLED: "talvez" })).toThrow(/API_DOCS_ENABLED/);
  });

  it("TRUSTED_PROXY_HOPS: padrão 1, limitado a 0–5", () => {
    expect(parseEnv(validEnv).TRUSTED_PROXY_HOPS).toBe(1);
    expect(parseEnv({ ...validEnv, TRUSTED_PROXY_HOPS: "2" }).TRUSTED_PROXY_HOPS).toBe(2);
    expect(() => parseEnv({ ...validEnv, TRUSTED_PROXY_HOPS: "9" })).toThrow(/TRUSTED_PROXY_HOPS/);
  });

  it("SMTP opcional, mas MAIL_FROM é obrigatório quando SMTP_URL está definido", () => {
    expect(parseEnv({ ...validEnv, SMTP_URL: "" }).SMTP_URL).toBeUndefined();
    expect(() => parseEnv({ ...validEnv, SMTP_URL: "smtp://mailpit:1025" })).toThrow(/MAIL_FROM/);
    expect(() => parseEnv({ ...validEnv, SMTP_URL: "http://mailpit:1025", MAIL_FROM: "a@b.com" })).toThrow(/SMTP_URL/);
    const env = parseEnv({ ...validEnv, SMTP_URL: "smtps://u:p@smtp.exemplo.com:465", MAIL_FROM: "Food Commerce <nao-responda@exemplo.com>" });
    expect(env.MAIL_FROM).toBe("Food Commerce <nao-responda@exemplo.com>");
    expect(() => parseEnv({ ...validEnv, SMTP_URL: "smtp://h:25", MAIL_FROM: "sem-arroba" })).toThrow(/MAIL_FROM/);
  });

  it("retorna um objeto imutável", () => {
    const env = parseEnv(validEnv);
    expect(Object.isFrozen(env)).toBe(true);
  });
});
