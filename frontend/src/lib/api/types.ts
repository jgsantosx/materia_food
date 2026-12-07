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

// --- Contas e acesso (Fase 2) -------------------------------------------------

export interface ValidationDetail {
  location?: string;
  path: string;
  message: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
}

export type StoreStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "DISABLED";
export type TenantStatus = "ACTIVE" | "SUSPENDED" | "CANCELED";

export interface StoreSummary {
  id: string;
  name: string;
  slug: string;
  status: StoreStatus;
}

export interface MembershipSummary {
  id: string;
  role: { key: string; name: string };
  permissions: string[];
  tenant: { id: string; name: string; status: TenantStatus };
  restrictedToStoreId: string | null;
  stores: StoreSummary[];
}

export interface Me {
  user: User;
  platform: { membershipId: string; role: { key: string; name: string }; permissions: string[] } | null;
  memberships: MembershipSummary[];
}

export type UserTokenPurpose = "SIGNUP" | "INVITATION" | "PASSWORD_RESET";

export interface TokenInfo {
  purpose: UserTokenPurpose;
  email: string;
  name: string;
  expiresAt: string;
}
