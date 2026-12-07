import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";

import { resetEnvCache } from "@/config/env";
import { proxy } from "@/proxy";
import { createCorsPolicy, isOriginAllowed } from "@/shared/security/cors";

describe("createCorsPolicy", () => {
  const policy = createCorsPolicy("https://app.foodcommerce.com.br/painel", ["https://parceiro.com"]);

  it("autoriza a origem do frontend e as origens extras", () => {
    expect(isOriginAllowed("https://app.foodcommerce.com.br", policy)).toBe(true);
    expect(isOriginAllowed("https://parceiro.com", policy)).toBe(true);
  });

  it("recusa origens não listadas, variações e ausência de origem", () => {
    expect(isOriginAllowed("https://evil.com", policy)).toBe(false);
    expect(isOriginAllowed("http://app.foodcommerce.com.br", policy)).toBe(false);
    expect(isOriginAllowed("https://app.foodcommerce.com.br.evil.com", policy)).toBe(false);
    expect(isOriginAllowed(null, policy)).toBe(false);
  });
});

describe("proxy (borda da API)", () => {
  beforeAll(() => {
    Object.assign(process.env, {
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      FRONTEND_URL: "http://localhost:3000",
      BACKEND_URL: "http://localhost:4000",
      AUTH_SECRET: "x".repeat(40),
      CORS_ORIGINS: "https://parceiro.com",
    });
    resetEnvCache();
  });

  it("responde o preflight de origem autorizada com 204 e cabeçalhos CORS", () => {
    const response = proxy(
      new NextRequest("http://localhost:4000/api/v1/health", {
        method: "OPTIONS",
        headers: { origin: "https://parceiro.com", "access-control-request-method": "POST" },
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://parceiro.com");
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
    expect(response.headers.get("access-control-allow-headers")).toContain("Idempotency-Key");
  });

  it("recusa o preflight de origem não autorizada", () => {
    const response = proxy(
      new NextRequest("http://localhost:4000/api/v1/health", {
        method: "OPTIONS",
        headers: { origin: "https://evil.com" },
      }),
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("não adiciona CORS para origem desconhecida, mas aplica CSP e request-id", () => {
    const response = proxy(
      new NextRequest("http://localhost:4000/api/v1/health", { headers: { origin: "https://evil.com" } }),
    );
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(response.headers.get("vary")).toContain("Origin");
  });

  it("não aplica a CSP da API à página de documentação", () => {
    const response = proxy(new NextRequest("http://localhost:4000/api/v1/docs"));
    expect(response.headers.get("content-security-policy")).toBeNull();
  });
});
