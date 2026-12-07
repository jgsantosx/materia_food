import type { AppError } from "@/shared/errors";

import { REQUEST_ID_HEADER } from "./request-id";
import type { PageMeta } from "./pagination";

/**
 * Envelope padrão de resposta da API.
 *   sucesso: { data, meta? }
 *   erro:    { error: { code, message, details?, requestId } }
 *
 * Valores Decimal do Prisma são serializados como string ("29.90") pelo próprio
 * toJSON do decimal.js; datas como ISO-8601 UTC.
 */

export interface ApiSuccessBody<T> {
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

interface SuccessInit {
  status?: number;
  headers?: Record<string, string>;
  meta?: Record<string, unknown>;
}

export function ok<T>(data: T, init: SuccessInit = {}): Response {
  const body: ApiSuccessBody<T> = init.meta ? { data, meta: init.meta } : { data };
  return Response.json(body, { status: init.status ?? 200, headers: init.headers });
}

export function created<T>(data: T, location?: string): Response {
  return ok(data, { status: 201, headers: location ? { Location: location } : undefined });
}

export function noContent(headers?: Record<string, string>): Response {
  return new Response(null, { status: 204, headers });
}

export function accepted(message: string): Response {
  return ok({ message }, { status: 202 });
}

export function paginated<T>(items: T[], meta: PageMeta): Response {
  return ok(items, { meta: { ...meta } });
}

export function errorResponse(error: AppError, requestId: string): Response {
  const body: ApiErrorBody = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
      requestId,
    },
  };
  return Response.json(body, {
    status: error.status,
    headers: { ...error.headers, [REQUEST_ID_HEADER]: requestId },
  });
}
