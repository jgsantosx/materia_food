import { z } from "@/shared/validators/zod";

/**
 * Geração da especificação OpenAPI 3.1 a partir dos mesmos schemas Zod usados
 * na validação — a documentação não diverge do código.
 *
 * Cada módulo exporta um `RouteDoc[]` (ex.: modules/health/health.openapi.ts),
 * agregado em src/config/openapi.ts.
 */

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

type ZodObjectSchema = z.ZodObject<z.ZodRawShape>;

export interface RouteResponseDoc {
  description: string;
  /** Corpo completo da resposta (use dataEnvelope/pageEnvelope para sucesso). */
  schema?: z.ZodType;
  /** Resposta binária (ex.: "image/webp") em vez de JSON. */
  binary?: string;
  /** Cabeçalhos relevantes da resposta (nome → descrição). */
  headers?: Record<string, string>;
}

export interface RouteDoc {
  method: HttpMethod;
  /** Caminho no formato OpenAPI: /api/v1/stores/{storeId}/products */
  path: string;
  operationId: string;
  summary: string;
  description?: string;
  tags: string[];
  /** "session": exige o cookie de sessão (documentado como securityScheme). */
  security?: "session";
  request?: {
    params?: ZodObjectSchema;
    query?: ZodObjectSchema;
    headers?: ZodObjectSchema;
    body?: z.ZodType;
    /** Upload multipart/form-data: campo binário "file" + campos de texto deste schema. */
    upload?: { fields?: ZodObjectSchema; description?: string };
  };
  responses: Record<number, RouteResponseDoc>;
}

export interface OpenApiInfo {
  title: string;
  version: string;
  description?: string;
  serverUrl: string;
  /** Nome do cookie de sessão (fc_session em http, __Host-fc_session em https). */
  sessionCookieName?: string;
  tags?: Array<{ name: string; description: string }>;
}

export const errorBodySchema = z
  .object({
    error: z.object({
      code: z.string().meta({ example: "VALIDATION_ERROR" }),
      message: z.string(),
      details: z.unknown().optional(),
      requestId: z.string(),
    }),
  })
  .meta({ id: "ErrorResponse" });

export function dataEnvelope<T extends z.ZodType>(schema: T) {
  return z.object({ data: schema });
}

export function pageEnvelope<T extends z.ZodType>(item: T) {
  return z.object({
    data: z.array(item),
    meta: z.object({
      page: z.number().int(),
      pageSize: z.number().int(),
      total: z.number().int(),
      totalPages: z.number().int(),
    }),
  });
}

type JsonSchema = Record<string, unknown>;

function toJsonSchema(schema: z.ZodType, io: "input" | "output"): JsonSchema {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", io, unrepresentable: "any" }) as JsonSchema;
  delete json.$schema;
  return json;
}

function toParameters(schema: ZodObjectSchema | undefined, location: "path" | "query" | "header") {
  if (!schema) return [];
  const json = toJsonSchema(schema, "input") as { properties?: Record<string, JsonSchema>; required?: string[] };
  const required = new Set(json.required ?? []);
  return Object.entries(json.properties ?? {}).map(([name, property]) => {
    const { description, ...rest } = property;
    return {
      name,
      in: location,
      required: location === "path" || required.has(name),
      ...(typeof description === "string" ? { description } : {}),
      schema: rest,
    };
  });
}

function toResponse(status: number, response: RouteResponseDoc) {
  if (status >= 400) {
    return {
      description: response.description,
      content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
    };
  }
  const headers = response.headers
    ? {
        headers: Object.fromEntries(
          Object.entries(response.headers).map(([name, description]) => [name, { description, schema: { type: "string" } }]),
        ),
      }
    : {};
  if (response.binary) {
    return {
      description: response.description,
      ...headers,
      content: { [response.binary]: { schema: { type: "string", format: "binary" } } },
    };
  }
  if (!response.schema) return { description: response.description, ...headers };
  return {
    description: response.description,
    ...headers,
    content: { "application/json": { schema: toJsonSchema(response.schema, "output") } },
  };
}

function toUploadBody(upload: NonNullable<NonNullable<RouteDoc["request"]>["upload"]>) {
  const fields = upload.fields
    ? (toJsonSchema(upload.fields, "input") as { properties?: Record<string, JsonSchema> }).properties ?? {}
    : {};
  return {
    required: true,
    ...(upload.description ? { description: upload.description } : {}),
    content: {
      "multipart/form-data": {
        schema: {
          type: "object",
          required: ["file"],
          properties: { file: { type: "string", format: "binary" }, ...fields },
        },
      },
    },
  };
}

export function buildOpenApiDocument(info: OpenApiInfo, routes: readonly RouteDoc[]) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const route of routes) {
    const parameters = [
      ...toParameters(route.request?.params, "path"),
      ...toParameters(route.request?.query, "query"),
      ...toParameters(route.request?.headers, "header"),
    ];
    const operation: Record<string, unknown> = {
      operationId: route.operationId,
      summary: route.summary,
      ...(route.description ? { description: route.description } : {}),
      tags: route.tags,
      ...(route.security === "session" ? { security: [{ sessionCookie: [] }] } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(route.request?.body
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: toJsonSchema(route.request.body, "input") } },
            },
          }
        : {}),
      ...(route.request?.upload ? { requestBody: toUploadBody(route.request.upload) } : {}),
      responses: Object.fromEntries(
        Object.entries(route.responses).map(([status, response]) => [status, toResponse(Number(status), response)]),
      ),
    };

    const pathItem = (paths[route.path] ??= {});
    if (pathItem[route.method]) {
      throw new Error(`OpenAPI: rota duplicada ${route.method.toUpperCase()} ${route.path}`);
    }
    pathItem[route.method] = operation;
  }

  const errorSchema = toJsonSchema(errorBodySchema, "output");
  delete errorSchema.id;

  return {
    openapi: "3.1.0",
    info: {
      title: info.title,
      version: info.version,
      ...(info.description ? { description: info.description } : {}),
    },
    servers: [{ url: info.serverUrl }],
    ...(info.tags?.length ? { tags: info.tags } : {}),
    paths,
    components: {
      schemas: { ErrorResponse: errorSchema },
      securitySchemes: {
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: info.sessionCookieName ?? "fc_session",
          description:
            "Cookie HttpOnly definido por POST /api/v1/auth/login ou /auth/password/set. Requisições que alteram estado também passam pela verificação de origem (CSRF).",
        },
      },
    },
  };
}
