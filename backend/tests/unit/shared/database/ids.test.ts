import { describe, expect, it } from "vitest";

import { uuidv7 } from "@/shared/database/ids";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuidv7", () => {
  it("formato RFC 9562: versão 7, variante 10xx, timestamp nos 48 bits iniciais", () => {
    const now = Date.UTC(2026, 11, 7, 12, 0, 0);
    const id = uuidv7(now + 10_000); // à frente de qualquer chamada anterior no processo
    expect(id).toMatch(UUID_V7);
    expect(Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(now + 10_000);
  });

  it("monotônico: muitos IDs no mesmo milissegundo saem em ordem e sem repetição", () => {
    const fixed = Date.now() + 60_000;
    const ids = Array.from({ length: 5_000 }, () => uuidv7(fixed));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
    for (const id of ids) expect(id).toMatch(UUID_V7);
  });

  it("relógio que volta não quebra a ordem", () => {
    const first = uuidv7(Date.now() + 120_000);
    const second = uuidv7(Date.now()); // "antes" do anterior
    expect(second > first).toBe(true);
  });
});
