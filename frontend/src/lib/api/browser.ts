import type { ApiErrorBody, ApiErrorPayload, ApiSuccess, ValidationDetail } from "./types";

/**
 * Cliente da API para o NAVEGADOR. Sempre na mesma origem (/api/v1/...): o cookie
 * de sessão é first-party, a proteção CSRF reconhece a origem e o rate limit vê o
 * IP real do usuário. Nenhuma regra de negócio aqui — só transporte.
 */

export type BrowserApiResult<T> =
  | { ok: true; status: number; data: T; meta?: Record<string, unknown> }
  | { ok: false; status: number; error: ApiErrorPayload };

export async function apiFetch<T>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData; headers?: Record<string, string> } = {},
): Promise<BrowserApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: init.method ?? "GET",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
      // FormData: o navegador define o Content-Type multipart com o boundary.
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  } catch {
    return { ok: false, status: 0, error: { code: "NETWORK_ERROR", message: "Sem conexão. Verifique sua internet e tente novamente.", requestId: "" } };
  }

  if (response.status === 204) return { ok: true, status: 204, data: undefined as T };
  const payload = (await response.json().catch(() => null)) as ApiSuccess<T> | ApiErrorBody | null;
  if (payload && "data" in payload) return { ok: true, status: response.status, data: payload.data, meta: payload.meta };
  if (payload && "error" in payload) return { ok: false, status: response.status, error: payload.error };
  return { ok: false, status: response.status, error: { code: "INVALID_RESPONSE", message: "Resposta inesperada do servidor.", requestId: "" } };
}

/** Erros de validação da API indexados pelo caminho do campo ("email", "store.slug"). */
export function fieldErrors(error: ApiErrorPayload): Record<string, string> {
  if (error.code !== "VALIDATION_ERROR" || !Array.isArray(error.details)) return {};
  const result: Record<string, string> = {};
  for (const detail of error.details as ValidationDetail[]) {
    if (detail.path && !result[detail.path]) result[detail.path] = detail.message;
  }
  return result;
}

/** Só aceita destinos internos (evita open redirect via ?next=). */
export function safeNextPath(value: string | null | undefined, fallback = "/painel"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
