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
  /** Fuso IANA da loja (ex.: America/Sao_Paulo): horários do painel são mostrados nele. */
  timezone: string;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  email: string | null;
  address: { street: string | null; number: string | null; complement: string | null; district: string | null; city: string | null; state: string | null; postalCode: string | null };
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
    deliveryFeeMode: DeliveryFeeMode;
    acceptedPaymentMethods: PaymentMethod[];
    pickupInstructions: string | null;
    /** Por que não está recebendo pedidos agora (pausada, fechada no horário…). */
    closedMessage: string | null;
    schedule: StoreSchedule;
    openingHours: OpeningInterval[];
    theme: StoreTheme;
  };
  categories: PublicCategory[];
}

// --- Loja: horários e tema (Fase 5) ------------------------------------------

/** dayOfWeek: 0 = domingo. closesAt menor que opensAt = vira a madrugada; "24:00" = meia-noite. */
export interface OpeningInterval {
  dayOfWeek: number;
  opensAt: string;
  closesAt: string;
}

export interface StoreSchedule {
  configured: boolean;
  isOpenNow: boolean;
  closesAt: string | null;
  nextOpening: { dayOfWeek: number; opensAt: string; daysAhead: number } | null;
}

export interface OpeningHours {
  timezone: string;
  intervals: OpeningInterval[];
  schedule: StoreSchedule;
}

export type CornerStyle = "rounded" | "soft" | "square";

export interface StoreTheme {
  primaryColor: string | null;
  backgroundColor: string | null;
  cornerStyle: CornerStyle;
  primaryHoverColor: string | null;
  primaryForegroundColor: string | null;
  radius: string;
}

// --- Carrinho, checkout e pedidos (Fase 4) ------------------------------------

export type FulfillmentType = "DELIVERY" | "PICKUP";
export type PaymentMethod = "CASH" | "CARD_IN_PERSON" | "PIX_IN_PERSON" | "PIX_ONLINE" | "CREDIT_CARD_ONLINE";
export type DeliveryFeeMode = "NEIGHBORHOOD" | "DISTANCE";
export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAYMENT_FAILED"
  | "PLACED"
  | "CONFIRMED"
  | "PREPARING"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELED"
  | "REJECTED";

export interface LineIssue {
  code: string;
  message: string;
  groupId?: string;
  optionId?: string;
}

export interface CartItem {
  id: string;
  productId: string;
  productName: string;
  thumbnailUrl: string | null;
  quantity: number;
  notes: string | null;
  options: Array<{ optionId: string; groupName: string; name: string; quantity: number; unitPrice: Money | null }>;
  unitPrice: Money | null;
  totalPrice: Money | null;
  previousUnitPrice: Money | null;
  issues: LineIssue[];
}

export interface Cart {
  items: CartItem[];
  itemsCount: number;
  subtotal: Money;
  isValid: boolean;
}

export interface CheckoutIssue {
  code: string;
  message: string;
}

export interface CheckoutPreview {
  cart: Cart;
  fulfillmentType: FulfillmentType;
  subtotal: Money;
  discountTotal: Money;
  deliveryFee: Money;
  total: Money;
  minimumOrderAmount: Money;
  estimatedMinutes: number;
  deliveryZone: { name: string; estimatedMinMinutes: number; estimatedMaxMinutes: number } | null;
  canPlaceOrder: boolean;
  issues: CheckoutIssue[];
  coupon: { code: string; discount: Money } | null;
}

export interface OrderItem {
  productId: string;
  name: string;
  quantity: number;
  notes: string | null;
  unitPrice: Money;
  optionsTotal: Money;
  totalPrice: Money;
  options: Array<{ groupName: string; name: string; quantity: number; unitPrice: Money }>;
}

interface OrderAmounts {
  subtotal: Money;
  discountTotal: Money;
  deliveryFee: Money;
  total: Money;
  changeFor: Money | null;
}

export interface OrderTracking extends OrderAmounts {
  number: number;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  paymentMethod: PaymentMethod;
  paymentStatus: string;
  customerFirstName: string;
  items: OrderItem[];
  notes: string | null;
  estimatedMinutes: number | null;
  deliveryArea: { district: string; city: string } | null;
  canCancel: boolean;
  cancellationReason: string | null;
  couponCode: string | null;
  timeline: Array<{ status: OrderStatus; at: string }>;
  createdAt: string;
  store: {
    name: string;
    slug: string;
    phone: string | null;
    whatsappNumber: string | null;
    address: Record<string, string | null>;
    pickupInstructions: string | null;
  };
}

export interface PlacedOrder {
  order: OrderTracking;
  trackingToken: string;
  replayed: boolean;
}

export interface OrderListItem {
  id: string;
  number: number;
  version: number;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  paymentMethod: PaymentMethod;
  paymentStatus: string;
  customerName: string;
  district: string | null;
  total: Money;
  discountTotal: Money;
  couponCode: string | null;
  itemsCount: number;
  items: OrderItem[];
  notes: string | null;
  estimatedMinutes: number | null;
  delivery: { status: DeliveryStatus; courierId: string | null; courierName: string | null; failureReason: string | null } | null;
  createdAt: string;
  confirmedAt: string | null;
  readyAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  allowedTransitions: OrderStatus[];
}

export type DeliveryStatus = "PENDING" | "ASSIGNED" | "PICKED_UP" | "DELIVERED" | "FAILED" | "CANCELED";

export interface StaffOrder extends OrderAmounts {
  id: string;
  number: number;
  version: number;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  paymentMethod: PaymentMethod;
  paymentStatus: string;
  customer: { id: string; name: string; phone: string | null };
  items: OrderItem[];
  notes: string | null;
  estimatedMinutes: number | null;
  couponCode: string | null;
  delivery: {
    status: DeliveryStatus;
    courier: { id: string; name: string; phone: string | null } | null;
    assignedAt: string | null;
    pickedUpAt: string | null;
    failedAt: string | null;
    failureReason: string | null;
    zoneName: string | null;
    fee: Money;
    distanceKm: string | null;
    district: string;
    city: string;
    address: Record<string, string | null> | null;
  } | null;
  payments: Array<{ id: string; provider: string; method: string; status: string; amount: Money; approvedAt: string | null; createdAt: string }>;
  history: Array<{ fromStatus: OrderStatus | null; toStatus: OrderStatus; actorType: string; actorName: string; reason: string | null; createdAt: string }>;
  allowedTransitions: OrderStatus[];
  cancellationReason: string | null;
  createdAt: string;
}

export interface StoreSettings {
  isOrderingEnabled: boolean;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  deliveryFeeMode: DeliveryFeeMode;
  minimumOrderAmount: Money;
  defaultPreparationMinutes: number;
  autoAcceptOrders: boolean;
  acceptedPaymentMethods: PaymentMethod[];
  pickupInstructions: string | null;
  warnings: string[];
}

export interface DeliveryZone {
  id: string;
  name: string;
  type: "NEIGHBORHOOD" | "RADIUS";
  neighborhoods: string[];
  city: string | null;
  maxDistanceKm: string | null;
  fee: Money;
  minimumOrderAmount: Money | null;
  freeDeliveryFrom: Money | null;
  estimatedMinMinutes: number;
  estimatedMaxMinutes: number;
  isActive: boolean;
}

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string | null;
  ordersCount: number;
  totalSpent: Money;
  lastOrderAt: string | null;
  anonymizedAt: string | null;
  createdAt: string;
}

export interface CustomerDetail extends CustomerSummary {
  addresses: Array<{ id: string; street: string; number: string; complement: string | null; district: string; city: string; state: string; postalCode: string | null; reference: string | null; lastUsedAt: string }>;
  recentOrders: Array<{ id: string; number: number; status: OrderStatus; total: Money; fulfillmentType: FulfillmentType; createdAt: string }>;
}

// --- Cupons e entregadores (Fase 5) ----------------------------------------------

export type CouponState = "ACTIVE" | "SCHEDULED" | "EXPIRED" | "EXHAUSTED" | "INACTIVE";

export interface Coupon {
  id: string;
  code: string;
  description: string | null;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  discountValue: string;
  maxDiscountAmount: Money | null;
  minimumOrderAmount: Money | null;
  scope: "ORDER" | "ITEMS";
  productIds: string[];
  categoryIds: string[];
  startsAt: string | null;
  expiresAt: string | null;
  usageLimit: number | null;
  usageLimitPerCustomer: number | null;
  usageCount: number;
  isActive: boolean;
  state: CouponState;
  createdAt: string;
  updatedAt: string;
}

export interface Courier {
  id: string;
  name: string;
  phone: string;
  vehicleType: string | null;
  userId: string | null;
  userName: string | null;
  isActive: boolean;
  activeDeliveries: number;
  createdAt: string;
}

export interface CourierCandidate {
  userId: string;
  name: string;
}
