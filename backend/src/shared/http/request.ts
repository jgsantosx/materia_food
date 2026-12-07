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

  const raw = new TextDecoder("utf-8", { fatal: false }).decode(await readBodyWithLimit(request, maxBytes));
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

async function readBodyWithLimit(request: Request, maxBytes: number): Promise<Buffer> {
  if (!request.body) return Buffer.alloc(0);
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
  return Buffer.concat(chunks);
}

export interface FileUpload {
  /** Conteúdo do arquivo (campo `file`). */
  data: Buffer;
  /** Demais campos de texto do formulário. */
  fields: Record<string, string>;
}

/**
 * Lê um upload multipart/form-data com UM arquivo no campo `file`, com o mesmo
 * limite real de bytes do JSON (Content-Length e fluxo). O nome e o tipo
 * declarados pelo cliente são ignorados: quem decide o formato é o conteúdo.
 * CSRF: multipart é um tipo "simples" para o navegador, mas a verificação de
 * Origin/Sec-Fetch-Site da borda (src/proxy.ts) vale para qualquer POST/PUT.
 */
export async function parseFileUpload(request: Request, options: { maxFileBytes: number }): Promise<FileUpload> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;\s*boundary=/i.test(contentType)) {
    throw new AppError(415, ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Envie o arquivo como multipart/form-data (campo \"file\").");
  }
  // Margem para os cabeçalhos do multipart e campos de texto.
  const maxBytes = options.maxFileBytes + 64 * 1024;
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw fileTooLarge(options.maxFileBytes);
  }

  let raw: Buffer;
  try {
    raw = await readBodyWithLimit(request, maxBytes);
  } catch (error) {
    if (error instanceof AppError && error.status === 413) throw fileTooLarge(options.maxFileBytes);
    throw error;
  }

  let form: FormData;
  try {
    form = await new Response(new Uint8Array(raw), { headers: { "content-type": contentType } }).formData();
  } catch {
    throw new ValidationError("Formulário multipart inválido.", [{ location: "body", message: "não foi possível ler o formulário" }]);
  }

  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) {
    throw new ValidationError("Dados inválidos.", [{ location: "body", path: "file", message: "envie um arquivo no campo \"file\"" }]);
  }
  if (file.size > options.maxFileBytes) throw fileTooLarge(options.maxFileBytes);

  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (key !== "file" && typeof value === "string") fields[key] = value;
  }
  return { data: Buffer.from(await file.arrayBuffer()), fields };
}

/** Valida campos de texto de um formulário multipart. */
export function parseFormFields<S extends z.ZodType>(fields: Record<string, string>, schema: S): z.output<S> {
  return validate(schema, fields, "body");
}

function fileTooLarge(maxFileBytes: number): AppError {
  const megabytes = Math.floor(maxFileBytes / (1024 * 1024));
  return new AppError(413, ErrorCode.PAYLOAD_TOO_LARGE, `O arquivo excede o limite de ${megabytes} MB.`);
}
