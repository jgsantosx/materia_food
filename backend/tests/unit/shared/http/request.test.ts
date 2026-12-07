import { describe, expect, it } from "vitest";

import { AppError } from "@/shared/errors";
import { parseJsonBody, parseParams, parseQuery } from "@/shared/http/request";
import { z } from "@/shared/validators/zod";

const bodySchema = z.object({
  name: z.string().min(1),
  quantity: z.number().int().min(1),
});

function jsonRequest(body: string, headers: Record<string, string> = { "content-type": "application/json" }) {
  return new Request("http://localhost/api/v1/test", { method: "POST", body, headers });
}

async function captureError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error("esperava um AppError");
}

describe("parseJsonBody", () => {
  it("valida e devolve o corpo tipado", async () => {
    const data = await parseJsonBody(jsonRequest('{"name":"X-Burger","quantity":2}'), bodySchema);
    expect(data).toEqual({ name: "X-Burger", quantity: 2 });
  });

  it("aceita charset no Content-Type", async () => {
    const request = jsonRequest('{"name":"a","quantity":1}', { "content-type": "application/json; charset=utf-8" });
    await expect(parseJsonBody(request, bodySchema)).resolves.toBeTruthy();
  });

  it("remove campos desconhecidos (não repassa dados extras ao service)", async () => {
    const data = await parseJsonBody(jsonRequest('{"name":"a","quantity":1,"price":"0.01","tenantId":"x"}'), bodySchema);
    expect(data).toEqual({ name: "a", quantity: 1 });
  });

  it("responde 415 quando o Content-Type não é JSON", async () => {
    const error = await captureError(parseJsonBody(jsonRequest("{}", { "content-type": "text/plain" }), bodySchema));
    expect(error.status).toBe(415);
  });

  it("responde 400 INVALID_JSON para JSON malformado", async () => {
    const error = await captureError(parseJsonBody(jsonRequest("{name:"), bodySchema));
    expect(error.status).toBe(400);
    expect(error.code).toBe("INVALID_JSON");
  });

  it("responde 400 INVALID_JSON para corpo vazio", async () => {
    const error = await captureError(parseJsonBody(jsonRequest(""), bodySchema));
    expect(error.code).toBe("INVALID_JSON");
  });

  it("responde 413 quando o corpo excede o limite (mesmo sem Content-Length confiável)", async () => {
    const big = JSON.stringify({ name: "a".repeat(2_000), quantity: 1 });
    const error = await captureError(parseJsonBody(jsonRequest(big), bodySchema, { maxBytes: 1_000 }));
    expect(error.status).toBe(413);
  });

  it("responde 400 com detalhes por campo e localização", async () => {
    const error = await captureError(parseJsonBody(jsonRequest('{"name":"","quantity":0}'), bodySchema));
    expect(error.status).toBe(400);
    expect(error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ location: "body", path: "name" }),
        expect.objectContaining({ location: "body", path: "quantity" }),
      ]),
    );
  });
});

describe("parseQuery", () => {
  const querySchema = z.object({
    page: z.coerce.number().int().default(1),
    status: z.union([z.string(), z.array(z.string())]).optional(),
  });

  it("converte chaves repetidas em array", () => {
    const query = parseQuery(new URL("http://x/?status=A&status=B&page=2"), querySchema);
    expect(query).toEqual({ page: 2, status: ["A", "B"] });
  });

  it("indica a localização query nos erros", () => {
    try {
      parseQuery(new URLSearchParams("page=abc"), querySchema);
      expect.unreachable();
    } catch (error) {
      expect((error as AppError).details).toEqual([expect.objectContaining({ location: "query", path: "page" })]);
    }
  });
});

describe("parseParams", () => {
  it("valida parâmetros de rota", () => {
    const schema = z.object({ storeId: z.uuid() });
    expect(() => parseParams({ storeId: "nao-e-uuid" }, schema)).toThrow(AppError);
    const id = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
    expect(parseParams({ storeId: id }, schema)).toEqual({ storeId: id });
  });
});
