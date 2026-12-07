import "server-only";

import { headers } from "next/headers";

import { apiRequest, type ApiResult } from "./client";
import type { Me } from "./types";

/**
 * Busca o usuário logado no SERVIDOR do frontend (Server Components), repassando
 * o cookie da requisição do navegador ao backend. A decisão de acesso continua
 * sendo do backend: aqui só se decide o que renderizar.
 */
export async function fetchMe(): Promise<ApiResult<Me>> {
  const cookie = (await headers()).get("cookie");
  if (!cookie) {
    return { ok: false, status: 401, error: { code: "UNAUTHENTICATED", message: "Entre para continuar.", requestId: "" } };
  }
  return apiRequest<Me>("/api/v1/me", { headers: { cookie } });
}

/** Chamada GET ao backend em nome do usuário logado (repassa o cookie). */
export async function fetchAsUser<T>(path: string): Promise<ApiResult<T>> {
  const cookie = (await headers()).get("cookie");
  if (!cookie) {
    return { ok: false, status: 401, error: { code: "UNAUTHENTICATED", message: "Entre para continuar.", requestId: "" } };
  }
  return apiRequest<T>(path, { headers: { cookie } });
}
