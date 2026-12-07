import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/redis", () => ({ getRedis: () => null }));

const { cacheBumpVersion, cacheDelete, cacheGetJson, cacheSetJson, cacheVersion, resetMemoryCacheForTests } = await import(
  "@/shared/cache/cache"
);

describe("cache em memória (sem Redis)", () => {
  beforeEach(() => resetMemoryCacheForTests());

  it("guarda e expira JSON", async () => {
    vi.useFakeTimers();
    try {
      await cacheSetJson("k", { a: 1 }, 30);
      expect(await cacheGetJson("k")).toEqual({ a: 1 });
      vi.advanceTimersByTime(31_000);
      expect(await cacheGetJson("k")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("limita o TTL em memória a 60 s", async () => {
    vi.useFakeTimers();
    try {
      await cacheSetJson("k", 1, 3600);
      vi.advanceTimersByTime(61_000);
      expect(await cacheGetJson("k")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("invalidação por versão: o valor lido antes de uma escrita fica numa chave abandonada", async () => {
    const before = await cacheVersion("ver");
    expect(before).toBe(0);
    await cacheBumpVersion("ver"); // escrita concorrente terminou durante a leitura
    await cacheSetJson(`menu:${before}`, "velho", 60); // leitor atrasado grava na versão antiga
    const now = await cacheVersion("ver");
    expect(now).toBe(1);
    expect(await cacheGetJson(`menu:${now}`)).toBeNull();
  });

  it("apaga chaves", async () => {
    await cacheSetJson("a", 1, 10);
    await cacheDelete("a");
    expect(await cacheGetJson("a")).toBeNull();
  });
});
