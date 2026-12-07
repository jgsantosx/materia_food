import type { RouteResponseDoc } from "./openapi";

/** Respostas de erro recorrentes, para os arquivos *.openapi.ts dos módulos. */
export const errors = {
  validation: { 400: { description: "Dados inválidos (detalhes por campo em `error.details`)." } },
  unauthenticated: { 401: { description: "Sessão ausente, expirada ou inválida." } },
  forbidden: { 403: { description: "Sem permissão, empresa inativa (TENANT_INACTIVE) ou origem bloqueada (CSRF_REJECTED)." } },
  notFound: { 404: { description: "Não encontrado ou sem vínculo com o recurso." } },
  conflict: { 409: { description: "Conflito (ex.: SLUG_TAKEN, DOCUMENT_TAKEN, MEMBER_ALREADY_EXISTS)." } },
  businessRule: { 422: { description: "Regra de negócio violada (código específico em `error.code`)." } },
  rateLimited: { 429: { description: "Muitas tentativas. Ver o cabeçalho Retry-After." } },
  payloadTooLarge: { 413: { description: "Arquivo acima do limite (PAYLOAD_TOO_LARGE)." } },
  unsupportedMediaType: { 415: { description: "Envie multipart/form-data (UNSUPPORTED_MEDIA_TYPE)." } },
} satisfies Record<string, Record<number, RouteResponseDoc>>;

/** Erros comuns a rotas autenticadas. */
export const authenticatedErrors = { ...errors.unauthenticated, ...errors.forbidden };
