import "server-only";

/**
 * Variáveis de ambiente do servidor do frontend, lidas em RUNTIME
 * (a mesma imagem Docker serve qualquer ambiente).
 */

export interface ServerEnv {
  BACKEND_INTERNAL_URL: string;
}

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const backendUrl = process.env.BACKEND_INTERNAL_URL;
  if (!backendUrl || !/^https?:\/\//.test(backendUrl)) {
    throw new Error("BACKEND_INTERNAL_URL ausente ou inválida (ex.: http://backend:4000).");
  }
  cached = { BACKEND_INTERNAL_URL: backendUrl.replace(/\/+$/, "") };
  return cached;
}
