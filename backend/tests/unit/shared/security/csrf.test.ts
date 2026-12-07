import { describe, expect, it } from "vitest";

import { isCsrfSafe } from "@/shared/security/csrf";

const trusted = new Set(["http://localhost:3000"]);
const check = (method: string, headers: Record<string, string>) =>
  isCsrfSafe({ method, headers: new Headers({ host: "api.foodcommerce.com.br", ...headers }) }, trusted);

describe("isCsrfSafe", () => {
  it("métodos seguros sempre passam", () => {
    expect(check("GET", { origin: "https://evil.com", "sec-fetch-site": "cross-site" })).toBe(true);
    expect(check("OPTIONS", { origin: "https://evil.com" })).toBe(true);
  });

  it("aceita requisições da própria origem e de origens confiáveis", () => {
    expect(check("POST", { "sec-fetch-site": "same-origin" })).toBe(true);
    expect(check("POST", { "sec-fetch-site": "none" })).toBe(true);
    expect(check("POST", { origin: "http://localhost:3000", "sec-fetch-site": "same-site" })).toBe(true);
  });

  it("bloqueia origem não confiável, mesmo de subdomínio irmão (same-site)", () => {
    expect(check("POST", { origin: "https://evil.com", "sec-fetch-site": "cross-site" })).toBe(false);
    expect(check("DELETE", { origin: "https://loja.foodcommerce.com.br", "sec-fetch-site": "same-site" })).toBe(false);
    expect(check("PATCH", { origin: "https://evil.com" })).toBe(false);
  });

  it("navegador antigo sem Sec-Fetch-Site: compara o host da Origin com o da requisição", () => {
    expect(check("POST", { origin: "https://api.foodcommerce.com.br" })).toBe(true);
    expect(check("POST", { origin: "https://api.foodcommerce.com.br.evil.com" })).toBe(false);
    expect(check("POST", { origin: "https://pedidos.loja.com.br", "x-forwarded-host": "pedidos.loja.com.br" })).toBe(true);
  });

  it('bloqueia Origin "null" (iframes sandbox, redirecionamentos)', () => {
    expect(check("POST", { origin: "null" })).toBe(false);
  });

  it("permite clientes não-navegador (sem Origin e sem Sec-Fetch-Site)", () => {
    expect(check("POST", {})).toBe(true);
  });
});
