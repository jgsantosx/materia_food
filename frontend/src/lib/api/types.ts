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

// --- Loja e catálogo (Fase 3) -------------------------------------------------

export interface StoreDetails {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  status: StoreStatus;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
}

/** Valores monetários chegam como string decimal ("29.90"); nunca converter para float. */
export type Money = string;

export interface Category {
  id: string;
  storeId: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  position: number;
  isActive: boolean;
  productsCount: number;
}

export interface ProductImage {
  id: string;
  url: string;
  thumbnailUrl: string;
  altText: string | null;
  position: number;
}

export interface Product {
  id: string;
  storeId: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: Money;
  promotionalPrice: Money | null;
  sku: string | null;
  isAvailable: boolean;
  inStock: boolean;
  isFeatured: boolean;
  isBestSeller: boolean;
  preparationTimeMinutes: number | null;
  trackStock: boolean;
  stockQuantity: number | null;
  position: number;
  images: ProductImage[];
  optionGroups: Array<{ id: string; name: string; minSelections: number; maxSelections: number; isActive: boolean }>;
}

export interface ProductOption {
  id: string;
  optionGroupId: string;
  name: string;
  description: string | null;
  additionalPrice: Money;
  maxQuantity: number;
  isAvailable: boolean;
  position: number;
}

export interface OptionGroup {
  id: string;
  name: string;
  description: string | null;
  minSelections: number;
  maxSelections: number;
  isRequired: boolean;
  isActive: boolean;
  isSatisfiable: boolean;
  position: number;
  productsCount: number;
  options: ProductOption[];
}

export interface PublicOption {
  id: string;
  name: string;
  description: string | null;
  additionalPrice: Money;
  maxQuantity: number;
  isAvailable: boolean;
}

export interface PublicOptionGroup {
  id: string;
  name: string;
  description: string | null;
  minSelections: number;
  maxSelections: number;
  isRequired: boolean;
  options: PublicOption[];
}

export interface PublicProduct {
  id: string;
  name: string;
  description: string | null;
  price: Money;
  promotionalPrice: Money | null;
  images: Array<{ url: string; thumbnailUrl: string; altText: string | null }>;
  isAvailable: boolean;
  isFeatured: boolean;
  isBestSeller: boolean;
  preparationTimeMinutes: number | null;
  optionGroups: PublicOptionGroup[];
}

export interface PublicCategory {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  products: PublicProduct[];
}

export interface PublicMenu {
  store: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    logoUrl: string | null;
    bannerUrl: string | null;
    phone: string | null;
    whatsappNumber: string | null;
    address: { street: string | null; number: string | null; complement: string | null; district: string | null; city: string | null; state: string | null };
    status: "ACTIVE" | "PAUSED";
    isAcceptingOrders: boolean;
    acceptsDelivery: boolean;
    acceptsPickup: boolean;
    minimumOrderAmount: Money;
    defaultPreparationMinutes: number;
  };
  categories: PublicCategory[];
}
