/**
 * CORS com lista explícita de origens (nunca "*" com credenciais).
 *
 * O caminho principal do navegador é a MESMA ORIGEM (a loja chama /api no próprio
 * domínio — docs/ARCHITECTURE.md D5). CORS só atende origens adicionais declaradas
 * em CORS_ORIGINS, além da origem de FRONTEND_URL.
 */

export interface CorsPolicy {
  allowedOrigins: ReadonlySet<string>;
}

export const CORS_ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
export const CORS_ALLOWED_HEADERS = "Content-Type, Idempotency-Key, X-Request-Id, X-CSRF-Token";
export const CORS_EXPOSED_HEADERS = "X-Request-Id, Retry-After, Location";
export const CORS_MAX_AGE_SECONDS = 600;

export function createCorsPolicy(frontendUrl: string, extraOrigins: readonly string[]): CorsPolicy {
  return { allowedOrigins: new Set([new URL(frontendUrl).origin, ...extraOrigins]) };
}

export function isOriginAllowed(origin: string | null, policy: CorsPolicy): origin is string {
  return origin !== null && policy.allowedOrigins.has(origin);
}

/** Cabeçalhos para respostas a uma origem autorizada (requisição comum). */
export function corsResponseHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Expose-Headers": CORS_EXPOSED_HEADERS,
  };
}

/** Cabeçalhos para o preflight (OPTIONS) de uma origem autorizada. */
export function corsPreflightHeaders(origin: string): Record<string, string> {
  return {
    ...corsResponseHeaders(origin),
    "Access-Control-Allow-Methods": CORS_ALLOWED_METHODS,
    "Access-Control-Allow-Headers": CORS_ALLOWED_HEADERS,
    "Access-Control-Max-Age": String(CORS_MAX_AGE_SECONDS),
  };
}
