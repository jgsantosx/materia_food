import { describe, expect, it } from "vitest";
import { z } from "zod";

import { Prisma } from "@/generated/prisma/client";
import {
  AppError,
  BusinessRuleError,
  ErrorCode,
  NotFoundError,
  RateLimitError,
  toAppError,
} from "@/shared/errors";

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError("prisma failure", { code, clientVersion: "7.10.1", meta });
}

describe("toAppError", () => {
  it("devolve AppError sem alteração", () => {
    const error = new BusinessRuleError("PRODUCT_UNAVAILABLE", "Produto indisponível.");
    expect(toAppError(error)).toBe(error);
    expect(error.status).toBe(422);
    expect(error.code).toBe("PRODUCT_UNAVAILABLE");
  });

  it("converte ZodError em 400 VALIDATION_ERROR com detalhes por campo", () => {
    const result = z.object({ quantity: z.number().int().min(1) }).safeParse({ quantity: 0 });
    const error = toAppError(result.error);
    expect(error.status).toBe(400);
    expect(error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(error.details).toEqual([expect.objectContaining({ path: "quantity", code: "too_small" })]);
  });

  it("converte violação de unicidade (P2002) em 409 com os campos", () => {
    const error = toAppError(prismaError("P2002", { target: ["store_id", "code"] }));
    expect(error.status).toBe(409);
    expect(error.details).toEqual({ fields: ["store_id", "code"] });
  });

  it("lê os campos da constraint no formato de driver adapter do Prisma 7", () => {
    const error = toAppError(
      prismaError("P2002", {
        driverAdapterError: { cause: { kind: "UniqueConstraintViolation", constraint: { fields: ["slug"] } } },
      }),
    );
    expect(error.details).toEqual({ fields: ["slug"] });
  });

  it("lê o índice da constraint quando o adapter não informa os campos", () => {
    const error = toAppError(
      prismaError("P2002", {
        driverAdapterError: { cause: { kind: "UniqueConstraintViolation", constraint: { index: "stores_slug_key" } } },
      }),
    );
    expect(error.details).toEqual({ constraint: "stores_slug_key" });
  });

  it("converte violação de CHECK repassada pelo adapter (P2039 / 23514) em 422", () => {
    const error = toAppError(
      prismaError("P2039", {
        driverAdapterError: { cause: { originalCode: "23514", code: "23514", detail: "Failing row contains (+5521...)" } },
      }),
    );
    expect(error.status).toBe(422);
    expect(error.code).toBe(ErrorCode.BUSINESS_RULE_VIOLATION);
    expect(JSON.stringify(error.details ?? {})).not.toContain("5521");
  });

  it("converte deadlock/serialização em 409 e statement timeout em 503", () => {
    const withState = (state: string) => prismaError("P2039", { driverAdapterError: { cause: { originalCode: state } } });
    expect(toAppError(withState("40P01")).status).toBe(409);
    expect(toAppError(withState("40001")).status).toBe(409);
    expect(toAppError(withState("57014")).status).toBe(503);
  });

  it("converte registro inexistente (P2025) em 404", () => {
    expect(toAppError(prismaError("P2025"))).toBeInstanceOf(NotFoundError);
  });

  it("converte erro de conexão em 503", () => {
    expect(toAppError(prismaError("P1001")).status).toBe(503);
  });

  it("converte erro desconhecido em 500 sem expor a mensagem original", () => {
    const error = toAppError(new Error("senha do banco: xyz"));
    expect(error.status).toBe(500);
    expect(error.code).toBe(ErrorCode.INTERNAL_ERROR);
    expect(error.message).not.toContain("xyz");
    expect(error.cause).toBeInstanceOf(Error);
  });

  it("inclui Retry-After em RateLimitError", () => {
    const error = new RateLimitError(12.3);
    expect(error.status).toBe(429);
    expect(error.headers).toEqual({ "Retry-After": "13" });
  });

  it("preserva o nome da subclasse", () => {
    expect(new NotFoundError().name).toBe("NotFoundError");
    expect(new AppError(418, "TEAPOT", "x").name).toBe("AppError");
  });
});
