import { describe, expect, it } from "vitest";

import { healthRoutes } from "@/modules/health/health.openapi";
import { buildOpenApiDocument, dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { paginationQuerySchema } from "@/shared/http/pagination";
import { z } from "@/shared/validators/zod";

const info = { title: "API", version: "1.0.0", serverUrl: "http://localhost:4000" };

describe("buildOpenApiDocument", () => {
  it("gera OpenAPI 3.1 com as rotas de health", () => {
    const document = buildOpenApiDocument(info, healthRoutes);
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths)).toEqual(["/api/v1/health", "/api/v1/health/ready"]);
    expect(document.components.schemas.ErrorResponse).toBeDefined();
  });

  it("converte params, query e body Zod em parâmetros e requestBody", () => {
    const route: RouteDoc = {
      method: "post",
      path: "/api/v1/stores/{storeId}/items",
      operationId: "createItem",
      summary: "Cria item",
      tags: ["Itens"],
      request: {
        params: z.object({ storeId: z.uuid() }),
        query: paginationQuerySchema,
        body: z.object({ name: z.string(), price: z.string() }),
      },
      responses: {
        201: { description: "Criado", schema: dataEnvelope(z.object({ id: z.uuid() })) },
        404: { description: "Loja não encontrada" },
      },
    };
    const operation = buildOpenApiDocument(info, [route]).paths["/api/v1/stores/{storeId}/items"]?.post as {
      parameters: Array<{ name: string; in: string; required: boolean }>;
      requestBody: unknown;
      responses: Record<string, { content?: Record<string, { schema: unknown }> }>;
    };

    expect(operation.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "storeId", in: "path", required: true }),
        expect.objectContaining({ name: "page", in: "query", required: false }),
        expect.objectContaining({ name: "pageSize", in: "query", required: false }),
      ]),
    );
    expect(operation.requestBody).toBeDefined();
    expect(operation.responses["404"]?.content?.["application/json"]?.schema).toEqual({
      $ref: "#/components/schemas/ErrorResponse",
    });
  });

  it("recusa rotas duplicadas", () => {
    expect(() => buildOpenApiDocument(info, [...healthRoutes, ...healthRoutes])).toThrow(/duplicada/);
  });
});
