import type { Prisma } from "@/generated/prisma/client";
import type { ActorType, FulfillmentType, OrderPaymentStatus, OrderStatus, PaymentMethod } from "@/generated/prisma/enums";
import type { PermissionKey } from "@/modules/access/permissions";
import type { TenantDb } from "@/shared/database/tenant-context";

import { allowedStaffTransitions, CUSTOMER_CANCELABLE, type TransitionContext } from "./order-state";

/**
 * Leitura de pedidos e montagem das respostas.
 *
 *  • Acompanhamento (público, por token): sem telefone, sem nome completo e
 *    sem endereço — só bairro/cidade da entrega. Quem tiver o link vê o
 *    andamento, nunca dados pessoais.
 *  • Equipe: telefone e endereço completo só para quem atende ou entrega
 *    (`customers.read` ou `orders.dispatch`); a cozinha vê o pedido sem contato.
 */

const money = (value: Prisma.Decimal | null) => (value === null ? null : value.toFixed(2));
const iso = (value: Date | null) => value?.toISOString() ?? null;

export const orderSelect = {
  id: true,
  tenantId: true,
  storeId: true,
  number: true,
  customerId: true,
  guestSessionId: true,
  status: true,
  fulfillmentType: true,
  paymentMethod: true,
  paymentStatus: true,
  customerName: true,
  customerPhone: true,
  notes: true,
  changeFor: true,
  subtotal: true,
  discountTotal: true,
  deliveryFee: true,
  total: true,
  couponId: true,
  couponCode: true,
  estimatedMinutes: true,
  version: true,
  placedAt: true,
  confirmedAt: true,
  readyAt: true,
  dispatchedAt: true,
  deliveredAt: true,
  canceledAt: true,
  cancellationReason: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

export interface OrderItemView {
  productId: string;
  name: string;
  quantity: number;
  notes: string | null;
  unitPrice: string;
  optionsTotal: string;
  totalPrice: string;
  options: Array<{ groupName: string; name: string; quantity: number; unitPrice: string }>;
}

/** Itens (com adicionais) de vários pedidos, em 2 consultas. */
export async function loadOrderItems(db: TenantDb, storeId: string, orderIds: readonly string[]): Promise<Map<string, OrderItemView[]>> {
  const result = new Map<string, OrderItemView[]>();
  if (orderIds.length === 0) return result;
  const items = await db.orderItem.findMany({
    where: { storeId, orderId: { in: [...orderIds] } },
    select: { id: true, orderId: true, productId: true, productName: true, quantity: true, notes: true, unitPrice: true, optionsTotal: true, totalPrice: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const options = items.length
    ? await db.orderItemOption.findMany({
        where: { storeId, orderItemId: { in: items.map((item) => item.id) } },
        select: { orderItemId: true, groupName: true, optionName: true, quantity: true, unitPrice: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    : [];
  for (const item of items) {
    const list = result.get(item.orderId) ?? [];
    list.push({
      productId: item.productId,
      name: item.productName,
      quantity: item.quantity,
      notes: item.notes,
      unitPrice: item.unitPrice.toFixed(2),
      optionsTotal: item.optionsTotal.toFixed(2),
      totalPrice: item.totalPrice.toFixed(2),
      options: options
        .filter((option) => option.orderItemId === item.id)
        .map((option) => ({ groupName: option.groupName, name: option.optionName, quantity: option.quantity, unitPrice: option.unitPrice.toFixed(2) })),
    });
    result.set(item.orderId, list);
  }
  return result;
}

/** Pedido de entrega: o despacho depende de haver entregador atribuído. */
export function transitionContext(order: Pick<OrderRow, "fulfillmentType">, courierId: string | null): TransitionContext {
  return order.fulfillmentType === "DELIVERY" ? { courierAssigned: courierId !== null } : {};
}

function amounts(order: OrderRow) {
  return {
    subtotal: order.subtotal.toFixed(2),
    discountTotal: order.discountTotal.toFixed(2),
    deliveryFee: order.deliveryFee.toFixed(2),
    total: order.total.toFixed(2),
    changeFor: money(order.changeFor),
  };
}

function timestamps(order: OrderRow) {
  return {
    createdAt: order.createdAt.toISOString(),
    placedAt: iso(order.placedAt),
    confirmedAt: iso(order.confirmedAt),
    readyAt: iso(order.readyAt),
    dispatchedAt: iso(order.dispatchedAt),
    deliveredAt: iso(order.deliveredAt),
    canceledAt: iso(order.canceledAt),
  };
}

// -----------------------------------------------------------------------------
// Acompanhamento (cliente)
// -----------------------------------------------------------------------------

export interface TrackingStoreInfo {
  name: string;
  slug: string;
  phone: string | null;
  whatsappNumber: string | null;
  address: { street: string | null; number: string | null; complement: string | null; district: string | null; city: string | null; state: string | null };
  pickupInstructions: string | null;
}

export async function buildTrackingView(db: TenantDb, order: OrderRow, store: TrackingStoreInfo) {
  const items = (await loadOrderItems(db, order.storeId, [order.id])).get(order.id) ?? [];
  const delivery =
    order.fulfillmentType === "DELIVERY"
      ? await db.delivery.findFirst({ where: { storeId: order.storeId, orderId: order.id }, select: { district: true, city: true } })
      : null;
  const history = await db.orderStatusHistory.findMany({
    where: { storeId: order.storeId, orderId: order.id },
    select: { toStatus: true, createdAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return {
    number: order.number,
    status: order.status,
    fulfillmentType: order.fulfillmentType,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    customerFirstName: order.customerName.split(/\s+/)[0] ?? "",
    items,
    ...amounts(order),
    couponCode: order.couponCode,
    notes: order.notes,
    estimatedMinutes: order.estimatedMinutes,
    deliveryArea: delivery ? { district: delivery.district, city: delivery.city } : null,
    canCancel: CUSTOMER_CANCELABLE.has(order.status),
    cancellationReason: order.cancellationReason,
    timeline: history.map((entry) => ({ status: entry.toStatus, at: entry.createdAt.toISOString() })),
    ...timestamps(order),
    store,
  };
}
export type TrackingView = Awaited<ReturnType<typeof buildTrackingView>>;

// -----------------------------------------------------------------------------
// Equipe
// -----------------------------------------------------------------------------

export function canSeeContact(permissions: ReadonlySet<PermissionKey>): boolean {
  return permissions.has("customers.read") || permissions.has("orders.dispatch");
}

export interface OrderListItem {
  id: string;
  number: number;
  status: OrderStatus;
  version: number;
  fulfillmentType: FulfillmentType;
  paymentMethod: PaymentMethod;
  paymentStatus: OrderPaymentStatus;
  customerName: string;
  district: string | null;
  total: string;
  discountTotal: string;
  couponCode: string | null;
  itemsCount: number;
  items: OrderItemView[];
  notes: string | null;
  estimatedMinutes: number | null;
  /** Entrega: situação e entregador (Fase 5). */
  delivery: { status: string; courierId: string | null; courierName: string | null; failureReason: string | null } | null;
  createdAt: string;
  confirmedAt: string | null;
  readyAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  allowedTransitions: OrderStatus[];
}

export async function buildOrderListItems(db: TenantDb, storeId: string, orders: readonly OrderRow[], permissions: ReadonlySet<PermissionKey>): Promise<OrderListItem[]> {
  const ids = orders.map((order) => order.id);
  const items = await loadOrderItems(db, storeId, ids);
  const deliveries = ids.length
    ? await db.delivery.findMany({
        where: { storeId, orderId: { in: ids } },
        select: { orderId: true, district: true, status: true, courierId: true, failureReason: true, courier: { select: { name: true } } },
      })
    : [];
  const byOrder = new Map(deliveries.map((delivery) => [delivery.orderId, delivery]));
  return orders.map((order) => {
    const orderItems = items.get(order.id) ?? [];
    const delivery = byOrder.get(order.id);
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      version: order.version,
      fulfillmentType: order.fulfillmentType,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      customerName: order.customerName,
      district: delivery?.district ?? null,
      total: order.total.toFixed(2),
      discountTotal: order.discountTotal.toFixed(2),
      couponCode: order.couponCode,
      itemsCount: orderItems.reduce((total, item) => total + item.quantity, 0),
      items: orderItems,
      notes: order.notes,
      estimatedMinutes: order.estimatedMinutes,
      delivery: delivery
        ? { status: delivery.status, courierId: delivery.courierId, courierName: delivery.courier?.name ?? null, failureReason: delivery.failureReason }
        : null,
      createdAt: order.createdAt.toISOString(),
      confirmedAt: iso(order.confirmedAt),
      readyAt: iso(order.readyAt),
      dispatchedAt: iso(order.dispatchedAt),
      deliveredAt: iso(order.deliveredAt),
      allowedTransitions: allowedStaffTransitions(order.status, order.fulfillmentType, permissions, transitionContext(order, delivery?.courierId ?? null)),
    };
  });
}

const ACTOR_LABELS: Record<ActorType, string> = { CUSTOMER: "Cliente", STAFF: "Equipe", SYSTEM: "Sistema", PAYMENT_PROVIDER: "Gateway de pagamento" };

export async function buildStaffOrderView(db: TenantDb, order: OrderRow, permissions: ReadonlySet<PermissionKey>) {
  const contact = canSeeContact(permissions);
  const items = (await loadOrderItems(db, order.storeId, [order.id])).get(order.id) ?? [];
  const delivery = await db.delivery.findFirst({
    where: { storeId: order.storeId, orderId: order.id },
    select: {
      status: true,
      street: true,
      number: true,
      complement: true,
      district: true,
      city: true,
      state: true,
      postalCode: true,
      reference: true,
      distanceKm: true,
      fee: true,
      deliveryZoneId: true,
      courierId: true,
      assignedAt: true,
      pickedUpAt: true,
      failedAt: true,
      failureReason: true,
      courier: { select: { name: true, phone: true } },
    },
  });
  const zone = delivery?.deliveryZoneId
    ? await db.deliveryZone.findFirst({ where: { storeId: order.storeId, id: delivery.deliveryZoneId }, select: { name: true } })
    : null;
  const history = await db.orderStatusHistory.findMany({
    where: { storeId: order.storeId, orderId: order.id },
    select: { fromStatus: true, toStatus: true, actorType: true, actorUserId: true, reason: true, createdAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const actorIds = [...new Set(history.map((entry) => entry.actorUserId).filter((id): id is string => id !== null))];
  const actors = actorIds.length ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : [];
  const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));
  const payments = permissions.has("payments.read")
    ? await db.payment.findMany({
        where: { storeId: order.storeId, orderId: order.id },
        select: { id: true, provider: true, method: true, status: true, amount: true, approvedAt: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      })
    : [];

  return {
    id: order.id,
    number: order.number,
    status: order.status,
    version: order.version,
    fulfillmentType: order.fulfillmentType,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    customer: { id: order.customerId, name: order.customerName, phone: contact ? order.customerPhone : null },
    items,
    ...amounts(order),
    couponCode: order.couponCode,
    notes: order.notes,
    estimatedMinutes: order.estimatedMinutes,
    delivery: delivery
      ? {
          status: delivery.status,
          courier: delivery.courierId && delivery.courier ? { id: delivery.courierId, name: delivery.courier.name, phone: contact ? delivery.courier.phone : null } : null,
          assignedAt: iso(delivery.assignedAt),
          pickedUpAt: iso(delivery.pickedUpAt),
          failedAt: iso(delivery.failedAt),
          failureReason: delivery.failureReason,
          zoneName: zone?.name ?? null,
          fee: delivery.fee.toFixed(2),
          distanceKm: delivery.distanceKm?.toString() ?? null,
          district: delivery.district,
          city: delivery.city,
          address: contact
            ? {
                street: delivery.street,
                number: delivery.number,
                complement: delivery.complement,
                district: delivery.district,
                city: delivery.city,
                state: delivery.state,
                postalCode: delivery.postalCode,
                reference: delivery.reference,
              }
            : null,
        }
      : null,
    payments: payments.map((payment) => ({
      id: payment.id,
      provider: payment.provider,
      method: payment.method,
      status: payment.status,
      amount: payment.amount.toFixed(2),
      approvedAt: iso(payment.approvedAt),
      createdAt: payment.createdAt.toISOString(),
    })),
    history: history.map((entry) => ({
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      actorType: entry.actorType,
      actorName: entry.actorUserId ? (actorNames.get(entry.actorUserId) ?? ACTOR_LABELS.STAFF) : ACTOR_LABELS[entry.actorType],
      reason: entry.reason,
      createdAt: entry.createdAt.toISOString(),
    })),
    allowedTransitions: allowedStaffTransitions(order.status, order.fulfillmentType, permissions, transitionContext(order, delivery?.courierId ?? null)),
    cancellationReason: order.cancellationReason,
    ...timestamps(order),
    updatedAt: order.updatedAt.toISOString(),
  };
}
export type StaffOrderView = Awaited<ReturnType<typeof buildStaffOrderView>>;
