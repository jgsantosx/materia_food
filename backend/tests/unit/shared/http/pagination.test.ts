import { describe, expect, it } from "vitest";

import {
  buildPageMeta,
  MAX_PAGE_SIZE,
  paginationQuerySchema,
  sortQuerySchema,
  toOrderBy,
  toSkipTake,
} from "@/shared/http/pagination";

describe("paginationQuerySchema", () => {
  it("aplica padrões e converte strings da query", () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(paginationQuerySchema.parse({ page: "3", pageSize: "50" })).toEqual({ page: 3, pageSize: 50 });
  });

  it("rejeita pageSize acima do máximo e página inválida", () => {
    expect(paginationQuerySchema.safeParse({ pageSize: String(MAX_PAGE_SIZE + 1) }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ page: "1.5" }).success).toBe(false);
  });
});

describe("helpers de paginação", () => {
  it("calcula skip/take", () => {
    expect(toSkipTake({ page: 3, pageSize: 20 })).toEqual({ skip: 40, take: 20 });
  });

  it("monta o meta da página", () => {
    expect(buildPageMeta(41, { page: 1, pageSize: 20 })).toEqual({ page: 1, pageSize: 20, total: 41, totalPages: 3 });
    expect(buildPageMeta(0, { page: 1, pageSize: 20 }).totalPages).toBe(0);
  });
});

describe("sortQuerySchema", () => {
  const schema = sortQuerySchema(["createdAt", "name", "price"], "-createdAt");

  it("usa a ordenação padrão", () => {
    expect(schema.parse(undefined)).toEqual([{ field: "createdAt", direction: "desc" }]);
  });

  it("interpreta múltiplos campos e direção", () => {
    const fields = schema.parse("name,-price,name");
    expect(fields).toEqual([
      { field: "name", direction: "asc" },
      { field: "price", direction: "desc" },
    ]);
    expect(toOrderBy(fields)).toEqual([{ name: "asc" }, { price: "desc" }]);
  });

  it("rejeita campos fora da whitelist", () => {
    expect(schema.safeParse("passwordHash").success).toBe(false);
  });
});
