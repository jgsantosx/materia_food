/** Contrato do envelope da API (backend/src/shared/http/api-response.ts). */

export interface ApiSuccess<T> {
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
}

export interface ApiErrorBody {
  error: ApiErrorPayload;
}

export type DependencyStatus = "up" | "down" | "disabled";

export interface ReadinessReport {
  status: "ok" | "degraded" | "unavailable";
  checks: {
    database: { status: DependencyStatus; latencyMs?: number };
    redis: { status: DependencyStatus; latencyMs?: number };
  };
  timestamp: string;
}
