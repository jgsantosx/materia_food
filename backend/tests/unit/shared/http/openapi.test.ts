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

describe("cobertura da documentação", () => {
  it("toda rota implementada em src/app/api/v1 está no OpenAPI (e vice-versa)", async () => {
    const { readdir, readFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const { openApiRoutes } = await import("@/config/openapi");

    const apiRoot = path.resolve("src/app/api/v1");
    const internal = new Set(["/api/v1/docs", "/api/v1/openapi.json"]);
    const implemented = new Set<string>();
    for (const file of await readdir(apiRoot, { recursive: true })) {
      if (!file.endsWith("route.ts")) continue;
      const routePath = `/api/v1/${path.dirname(file)}`
        .replace(/\/\.$/, "")
        .replace(/\[\.\.\.(\w+)\]/g, "{$1}")
        .replace(/\[(\w+)\]/g, "{$1}");
      if (internal.has(routePath)) continue;
      const source = await readFile(path.join(apiRoot, file), "utf8");
      for (const [, method] of source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)) {
        implemented.add(`${method?.toLowerCase()} ${routePath}`);
      }
    }
    const documented = new Set(openApiRoutes.map((route) => `${route.method} ${route.path}`));
    expect([...implemented].filter((route) => !documented.has(route)).sort()).toEqual([]);
    expect([...documented].filter((route) => !implemented.has(route)).sort()).toEqual([]);
  });

  it("documenta upload multipart e resposta binária", () => {
    const route: RouteDoc = {
      method: "post",
      path: "/upload",
      operationId: "upload",
      summary: "Upload",
      tags: ["T"],
      request: { upload: { fields: z.object({ altText: z.string().optional() }) } },
      responses: { 200: { description: "Imagem", binary: "image/webp", headers: { ETag: "versão" } } },
    };
    const operation = buildOpenApiDocument(info, [route]).paths["/upload"]?.post as {
      requestBody: { content: Record<string, { schema: { required: string[]; properties: Record<string, unknown> } }> };
      responses: Record<string, { content: Record<string, unknown>; headers: Record<string, unknown> }>;
    };
    const multipart = operation.requestBody.content["multipart/form-data"];
    expect(multipart?.schema.required).toEqual(["file"]);
    expect(Object.keys(multipart?.schema.properties ?? {})).toEqual(["file", "altText"]);
    expect(Object.keys(operation.responses["200"]?.content ?? {})).toEqual(["image/webp"]);
    expect(operation.responses["200"]?.headers.ETag).toBeDefined();
  });
});
