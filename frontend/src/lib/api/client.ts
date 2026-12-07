import "server-only";

import { getServerEnv } from "@/config/env";

import type { ApiErrorBody, ApiErrorPayload, ApiSuccess } from "./types";

/**
 * Cliente HTTP da API para o SERVIDOR do frontend (Server Components, Route Handlers).
 * Chama o backend pela rede interna (BACKEND_INTERNAL_URL). No navegador, as
 * chamadas vão para /api/* na mesma origem (src/proxy.ts / reverse proxy).
 *
 * O frontend não contém regra de negócio: tudo que é calculado/validado vem da API.
 */

/**
 * `ok: true` quando a resposta veio no envelope de sucesso `{ data }` — mesmo que o
 * status não seja 2xx (ex.: readiness responde 503 com o relatório em `data`).
 */
export type ApiResult<T> =
  | { ok: true; status: number; data: T; meta?: Record<string, unknown> }
  | { ok: false; status: number; error: ApiErrorPayload };

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  timeoutMs?: number;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  const { body, timeoutMs = 5_000, headers, ...init } = options;
  const url = new URL(path, getServerEnv().BACKEND_INTERNAL_URL);

  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      ...init,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return {
      ok: false,
      status: 503,
      error: { code: "SERVICE_UNAVAILABLE", message: "Não foi possível conectar à API.", requestId: "" },
    };
  }

  const payload = (await response.json().catch(() => null)) as ApiSuccess<T> | ApiErrorBody | null;

  if (payload && "data" in payload) {
    return { ok: true, status: response.status, data: payload.data, meta: payload.meta };
  }
  if (payload && "error" in payload) {
    return { ok: false, status: response.status, error: payload.error };
  }
  return {
    ok: false,
    status: response.status,
    error: { code: "INVALID_RESPONSE", message: "Resposta inesperada da API.", requestId: "" },
  };
}
