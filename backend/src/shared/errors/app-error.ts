/**
 * Erros de aplicação. Todo erro "esperado" é um AppError (ou subclasse) com
 * status HTTP, código estável (contrato com o frontend) e mensagem segura.
 * Erros inesperados são convertidos em INTERNAL_ERROR sem expor detalhes.
 */

export const ErrorCode = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  INVALID_JSON: "INVALID_JSON",
  UNSUPPORTED_MEDIA_TYPE: "UNSUPPORTED_MEDIA_TYPE",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  BUSINESS_RULE_VIOLATION: "BUSINESS_RULE_VIOLATION",
  RATE_LIMITED: "RATE_LIMITED",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ErrorDetail {
  /** Onde o problema ocorreu: body, query, params ou header. */
  location?: "body" | "query" | "params" | "header";
  /** Caminho do campo, ex.: "items.0.quantity". */
  path?: string;
  message: string;
  code?: string;
}

export interface AppErrorOptions {
  details?: ErrorDetail[] | Record<string, unknown>;
  headers?: Record<string, string>;
  cause?: unknown;
}

export class AppError extends Error {
  readonly status: number;
  /** Códigos genéricos (ErrorCode) ou de domínio, ex.: "PRODUCT_UNAVAILABLE". */
  readonly code: string;
  readonly details?: ErrorDetail[] | Record<string, unknown>;
  readonly headers?: Record<string, string>;

  constructor(status: number, code: string, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.headers = options.headers;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Dados inválidos.", details?: ErrorDetail[]) {
    super(400, ErrorCode.VALIDATION_ERROR, message, { details });
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Autenticação necessária.") {
    super(401, ErrorCode.UNAUTHENTICATED, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Você não tem permissão para executar esta ação.") {
    super(403, ErrorCode.FORBIDDEN, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso não encontrado.") {
    super(404, ErrorCode.NOT_FOUND, message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflito com o estado atual do recurso.", details?: Record<string, unknown>) {
    super(409, ErrorCode.CONFLICT, message, { details });
  }
}

/** Violação de regra de negócio (422). Use um código de domínio específico. */
export class BusinessRuleError extends AppError {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(422, code, message, { details });
  }
}

export class RateLimitError extends AppError {
  constructor(retryAfterSeconds: number, message = "Muitas requisições. Tente novamente em instantes.") {
    super(429, ErrorCode.RATE_LIMITED, message, {
      headers: { "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))) },
    });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Serviço temporariamente indisponível.", cause?: unknown) {
    super(503, ErrorCode.SERVICE_UNAVAILABLE, message, { cause });
  }
}
