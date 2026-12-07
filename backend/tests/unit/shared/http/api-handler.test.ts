import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { BusinessRuleError, ConflictError } from "@/shared/errors";
import { apiHandler } from "@/shared/http/api-handler";
import { created, ok, paginated } from "@/shared/http/api-response";
import type { ApiErrorBody } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { z } from "@/shared/validators/zod";

const noParams = { params: Promise.resolve({}) };

describe("apiHandler", () => {
  it("devolve o envelope de sucesso com request-id e no-store", async () => {
    const handler = apiHandler(() => ok({ hello: "mundo" }));
    const response = await handler(new NextRequest("http://localhost/api/v1/x"), noParams);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { hello: "mundo" } });
    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("propaga um x-request-id válido e substitui um inválido", async () => {
    const handler = apiHandler(() => ok(null));
    const valid = await handler(
      new NextRequest("http://localhost/x", { headers: { "x-request-id": "edge-req-12345" } }),
      noParams,
    );
    expect(valid.headers.get("x-request-id")).toBe("edge-req-12345");

    const injected = await handler(
      new NextRequest("http://localhost/x", { headers: { "x-request-id": "bad id \"><script>" } }),
      noParams,
    );
    expect(injected.headers.get("x-request-id")).not.toContain("bad");
  });

  it("entrega os params da rota já resolvidos", async () => {
    const handler = apiHandler<{ storeId: string }>((_request, { params }) => ok(params));
    const response = await handler(new NextRequest("http://localhost/x"), {
      params: Promise.resolve({ storeId: "abc" }),
    });
    expect(await response.json()).toEqual({ data: { storeId: "abc" } });
  });

  it("converte erros de negócio no envelope de erro com o mesmo request-id", async () => {
    const handler = apiHandler(() => {
      throw new BusinessRuleError("STORE_CLOSED", "A loja está fechada.", { opensAt: "18:00" });
    });
    const response = await handler(new NextRequest("http://localhost/x"), noParams);
    const body = (await response.json()) as ApiErrorBody;

    expect(response.status).toBe(422);
    expect(body.error).toEqual({
      code: "STORE_CLOSED",
      message: "A loja está fechada.",
      details: { opensAt: "18:00" },
      requestId: response.headers.get("x-request-id"),
    });
  });

  it("não vaza detalhes de erros inesperados", async () => {
    const handler = apiHandler(() => {
      throw new TypeError("Cannot read properties of undefined (reading 'passwordHash')");
    });
    const response = await handler(new NextRequest("http://localhost/x"), noParams);
    const body = (await response.json()) as ApiErrorBody;

    expect(response.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(body)).not.toContain("passwordHash");
  });

  it("integra a validação de body com resposta 400", async () => {
    const handler = apiHandler(async (request) => {
      const input = await parseJsonBody(request, z.object({ quantity: z.number().int().min(1) }));
      return created(input, "/api/v1/items/1");
    });

    const invalid = await handler(
      new NextRequest("http://localhost/x", {
        method: "POST",
        body: JSON.stringify({ quantity: 0 }),
        headers: { "content-type": "application/json" },
      }),
      noParams,
    );
    expect(invalid.status).toBe(400);

    const valid = await handler(
      new NextRequest("http://localhost/x", {
        method: "POST",
        body: JSON.stringify({ quantity: 2 }),
        headers: { "content-type": "application/json" },
      }),
      noParams,
    );
    expect(valid.status).toBe(201);
    expect(valid.headers.get("location")).toBe("/api/v1/items/1");
  });

  it("mantém cabeçalhos de erro (ex.: Retry-After) e Cache-Control definido pelo handler", async () => {
    const conflict = apiHandler(() => {
      throw new ConflictError();
    });
    expect((await conflict(new NextRequest("http://localhost/x"), noParams)).status).toBe(409);

    const cached = apiHandler(() => ok([], { headers: { "cache-control": "public, max-age=60" } }));
    const response = await cached(new NextRequest("http://localhost/x"), noParams);
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("serializa respostas paginadas com meta", async () => {
    const handler = apiHandler(() => paginated([{ id: 1 }], { page: 1, pageSize: 20, total: 1, totalPages: 1 }));
    const response = await handler(new NextRequest("http://localhost/x"), noParams);
    expect(await response.json()).toEqual({
      data: [{ id: 1 }],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
  });
});
