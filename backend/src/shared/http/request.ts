import type { z } from "zod";

import { AppError, ErrorCode, ValidationError, zodIssuesToDetails, type ErrorDetail } from "@/shared/errors";

/**
 * Parsing e validação de entrada (body, query, params) com Zod.
 * Toda entrada externa passa por aqui antes de chegar aos services.
 */

export const DEFAULT_MAX_BODY_BYTES = 64 * 1024;

type Location = NonNullable<ErrorDetail["location"]>;

function validate<S extends z.ZodType>(schema: S, input: unknown, location: Location): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError("Dados inválidos.", zodIssuesToDetails(result.error, location));
  }
  return result.data;
}

/**
 * Lê o corpo JSON com limite de tamanho (verifica Content-Length e também o
 * fluxo real — o cabeçalho pode estar ausente ou mentir) e valida com o schema.
 */
export async function parseJsonBody<S extends z.ZodType>(
  request: Request,
  schema: S,
  options: { maxBytes?: number } = {},
): Promise<z.output<S>> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;

  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;|$)/i.test(contentType)) {
    throw new AppError(415, ErrorCode.UNSUPPORTED_MEDIA_TYPE, "O Content-Type deve ser application/json.");
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw payloadTooLarge(maxBytes);
  }

  const raw = await readBodyWithLimit(request, maxBytes);
  if (raw.trim() === "") {
    throw new AppError(400, ErrorCode.INVALID_JSON, "O corpo da requisição está vazio.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError(400, ErrorCode.INVALID_JSON, "O corpo da requisição não é um JSON válido.");
  }
  return validate(schema, parsed, "body");
}

/**
 * Valida a query string. Chaves repetidas (?status=A&status=B) viram arrays.
 */
export function parseQuery<S extends z.ZodType>(source: Request | URL | URLSearchParams, schema: S): z.output<S> {
  const params =
    source instanceof URLSearchParams ? source : source instanceof URL ? source.searchParams : new URL(source.url).searchParams;

  const query: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    query[key] = values.length > 1 ? values : (values[0] ?? "");
  }
  return validate(schema, query, "query");
}

/** Valida os parâmetros de rota (ex.: [storeId]). */
export function parseParams<S extends z.ZodType>(params: unknown, schema: S): z.output<S> {
  return validate(schema, params, "params");
}

function payloadTooLarge(maxBytes: number): AppError {
  return new AppError(413, ErrorCode.PAYLOAD_TOO_LARGE, `O corpo da requisição excede ${maxBytes} bytes.`);
}

async function readBodyWithLimit(request: Request, maxBytes: number): Promise<string> {
  if (!request.body) return "";
  const reader = (request.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw payloadTooLarge(maxBytes);
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}
