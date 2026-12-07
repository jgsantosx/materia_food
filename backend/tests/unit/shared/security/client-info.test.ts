import { describe, expect, it } from "vitest";

import { clientIpFrom } from "@/shared/security/client-info";

const ip = (xff: string | null, hops = 1) => clientIpFrom(new Headers(xff === null ? {} : { "x-forwarded-for": xff }), hops);

describe("clientIpFrom", () => {
  it("usa o valor adicionado pelo proxy confiável (o mais à direita), não o forjado pelo cliente", () => {
    expect(ip("203.0.113.10")).toBe("203.0.113.10");
    expect(ip("1.1.1.1, 203.0.113.10")).toBe("203.0.113.10");
  });

  it("com dois proxies confiáveis (CDN + Caddy), pega o segundo da direita", () => {
    expect(ip("6.6.6.6, 203.0.113.10, 10.0.0.2", 2)).toBe("203.0.113.10");
  });

  it("normaliza IPv4 mapeado em IPv6 e aceita IPv6", () => {
    expect(ip("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(ip("2001:db8::1")).toBe("2001:db8::1");
  });

  it("descarta valores que não são IP e respeita TRUSTED_PROXY_HOPS=0", () => {
    expect(ip("<script>, nao-e-ip")).toBeNull();
    expect(ip(null)).toBeNull();
    expect(ip("203.0.113.10", 0)).toBeNull();
  });
});
