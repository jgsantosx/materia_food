import type { Prisma } from "@/generated/prisma/client";
import type { ActorType, OrderStatus } from "@/generated/prisma/enums";
import { assertPermission, type StoreAccess } from "@/modules/access/access.service";
import { invalidateMenu } from "@/modules/catalog/catalog-shared";
import { releaseCoupon } from "@/modules/coupons/coupons.service";
import { cancelManualPayments, settleManualPayments } from "@/modules/payments/manual-payments";
import { buildPageMeta, toOrderBy, toSkipTake, type PageMeta } from "@/shared/http/pagination";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, NotFoundError, ValidationError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";
import { pseudonymize } from "@/shared/security/tokens";

import { trackingStoreInfo, trackingTokenHash } from "./checkout.service";
import { courierUserIdsFor, publishOrderEvent, type PendingOrderEvent } from "./order-events";
import { ACTIVE_STATUSES, checkStaffTransition, CUSTOMER_CANCELABLE, requiresReason, STATUS_LABELS, TERMINAL_STATUSES } from "./order-state";
import {
  buildOrderListItems,
  buildStaffOrderView,
  buildTrackingView,
  orderSelect,
  transitionContext,
  type OrderListItem,
  type OrderRow,
  type StaffOrderView,
  type TrackingView,
} from "./orders.dto";
import type { ChangeOrderStatusInput, ListOrdersQuery } from "./orders.schemas";
import { findPublicStore, loadOrderSettings, type PublicStoreRow } from "./public-store";

/**
 * Pedidos: consulta pela equipe, transições de status (máquina de estados) e
 * acompanhamento/cancelamento pelo cliente com o token do pedido.
 *
 * Toda transição, na MESMA transação: (1) valida a tabela de estados e a
 * permissão do membro; (2) `UPDATE … WHERE status = atual AND version = atual`
 * — quem chegar depois recebe 409 em vez de sobrescrever; (3) grava o
 * histórico (de, para, ator, usuário, motivo); (4) efeitos: pagamento
 * presencial, entrega e devolução de estoque no cancelamento.
 */

export const INVALID_STATUS_TRANSITION = "INVALID_STATUS_TRANSITION";
export const ORDER_VERSION_CONFLICT = "ORDER_VERSION_CONFLICT";
export const COURIER_REQUIRED = "COURIER_REQUIRED";

export const ORDER_RATE_LIMITS = {
  trackByIp: { name: "order-track:ip", limit: 120, windowSeconds: 15 * 60 },
  cancelByIp: { name: "order-cancel:ip", limit: 20, windowSeconds: 60 * 60 },
} as const;

// -----------------------------------------------------------------------------
// Equipe
// -----------------------------------------------------------------------------

/** Entregador vê só os pedidos atribuídos a ele. */
function visibilityFilter(access: StoreAccess): Prisma.OrderWhereInput {
  if (access.roleKey !== "DELIVERY") return {};
  return { delivery: { is: { courier: { is: { userId: access.userId } } } } };
}

export async function listOrders(access: StoreAccess, query: ListOrdersQuery): Promise<{ items: OrderListItem[]; meta: PageMeta }> {
  return withTenant(access.tenantId, async (db) => {
    const statusFilter: Prisma.OrderWhereInput =
      query.status === "active"
        ? { status: { in: [...ACTIVE_STATUSES] } }
        : query.status === "finished"
          ? { status: { in: [...TERMINAL_STATUSES] } }
          : query.status
            ? { status: { in: query.status } }
            : {};
    const number = query.q && /^#?\d{1,9}$/.test(query.q) ? Number(query.q.replace("#", "")) : null;
    const where: Prisma.OrderWhereInput = {
      storeId: access.storeId,
      ...visibilityFilter(access),
      ...statusFilter,
      ...(query.fulfillmentType ? { fulfillmentType: query.fulfillmentType } : {}),
      ...(query.from || query.to
        ? { createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lt: new Date(query.to) } : {}) } }
        : {}),
      ...(query.q ? (number !== null ? { number } : { customerName: { contains: query.q, mode: "insensitive" } }) : {}),
    };
    const total = await db.order.count({ where });
    const rows = await db.order.findMany({
      where,
      select: orderSelect,
      orderBy: [...toOrderBy(query.sort), { id: "desc" }],
      ...toSkipTake(query),
    });
    return { items: await buildOrderListItems(db, access.storeId, rows, access.permissions), meta: buildPageMeta(total, query) };
  });
}

async function findStaffOrder(db: TenantDb, access: StoreAccess, orderId: string): Promise<OrderRow> {
  const order = await db.order.findFirst({ where: { storeId: access.storeId, id: orderId, ...visibilityFilter(access) }, select: orderSelect });
  if (!order) throw new NotFoundError("Pedido não encontrado.");
  return order;
}

export async function getOrder(access: StoreAccess, orderId: string): Promise<StaffOrderView> {
  return withTenant(access.tenantId, async (db) => buildStaffOrderView(db, await findStaffOrder(db, access, orderId), access.permissions));
}

interface TransitionActor {
  type: ActorType;
  userId: string | null;
}

/** Aplica a transição já validada. Devolve se o estoque foi devolvido (para invalidar o cardápio). */
async function applyTransition(db: TenantDb, order: OrderRow, to: OrderStatus, actor: TransitionActor, reason: string | null): Promise<boolean> {
  const now = new Date();
  const returnedToStore = order.status === "OUT_FOR_DELIVERY" && to === "READY";
  const stamp: Prisma.OrderUpdateManyMutationInput = returnedToStore ? {} : {
    CONFIRMED: { confirmedAt: now },
    READY: { readyAt: now },
    OUT_FOR_DELIVERY: { dispatchedAt: now },
    DELIVERED: { deliveredAt: now, paymentStatus: "PAID" },
    CANCELED: { canceledAt: now, cancellationReason: reason, paymentStatus: "CANCELED" },
    REJECTED: { canceledAt: now, cancellationReason: reason, paymentStatus: "CANCELED" },
  }[to as "CONFIRMED"] ?? {};

  const updated = await db.order.updateMany({
    where: { storeId: order.storeId, id: order.id, status: order.status, version: order.version },
    data: { status: to, version: { increment: 1 }, ...stamp },
  });
  if (updated.count === 0) {
    throw new AppError(409, ORDER_VERSION_CONFLICT, "O pedido foi alterado por outra pessoa. Atualize a tela e tente de novo.");
  }
  await db.orderStatusHistory.create({
    data: {
      tenantId: order.tenantId,
      storeId: order.storeId,
      orderId: order.id,
      fromStatus: order.status,
      toStatus: to,
      actorType: actor.type,
      actorUserId: actor.userId,
      reason,
      createdAt: now,
    },
  });

  const ref = { id: order.id, tenantId: order.tenantId, storeId: order.storeId };
  if (returnedToStore) {
    // Não entregue: a entrega fica FALHA (com o motivo) até ser reatribuída ou sair de novo.
    await db.delivery.updateMany({
      where: { storeId: order.storeId, orderId: order.id },
      data: { status: "FAILED", failedAt: now, failureReason: reason },
    });
  }
  if (to === "OUT_FOR_DELIVERY") {
    await db.delivery.updateMany({ where: { storeId: order.storeId, orderId: order.id }, data: { status: "PICKED_UP", pickedUpAt: now } });
  }
  if (to === "DELIVERED") {
    await settleManualPayments(db, ref, actor);
    await db.delivery.updateMany({ where: { storeId: order.storeId, orderId: order.id }, data: { status: "DELIVERED", deliveredAt: now } });
  }
  if (to === "CANCELED" || to === "REJECTED") {
    await cancelManualPayments(db, ref, actor);
    await releaseCoupon(db, order);
    await db.delivery.updateMany({
      where: { storeId: order.storeId, orderId: order.id, status: { notIn: ["DELIVERED", "CANCELED"] } },
      data: { status: "CANCELED" },
    });
    return restoreStock(db, order);
  }
  return false;
}

/** Devolve ao estoque as quantidades do pedido (só produtos que ainda controlam estoque). */
async function restoreStock(db: TenantDb, order: OrderRow): Promise<boolean> {
  const items = await db.orderItem.groupBy({ by: ["productId"], where: { storeId: order.storeId, orderId: order.id }, _sum: { quantity: true } });
  let restored = false;
  for (const item of items) {
    const quantity = item._sum.quantity ?? 0;
    if (quantity <= 0) continue;
    const count = await db.$executeRaw`
      UPDATE products SET stock_quantity = stock_quantity + ${quantity}, updated_at = now()
       WHERE store_id = ${order.storeId}::uuid AND id = ${item.productId}::uuid AND track_stock AND stock_quantity IS NOT NULL`;
    restored ||= count > 0;
  }
  return restored;
}

export async function changeOrderStatus(access: StoreAccess, orderId: string, input: ChangeOrderStatusInput, client: ClientInfo): Promise<StaffOrderView> {
  void client;
  const { view, stockRestored, event } = await withTenant(access.tenantId, async (db) => {
    const order = await findStaffOrder(db, access, orderId);
    if (input.expectedVersion !== undefined && input.expectedVersion !== order.version) {
      throw new AppError(409, ORDER_VERSION_CONFLICT, "O pedido foi alterado por outra pessoa. Atualize a tela e tente de novo.", {
        details: { currentStatus: order.status, currentVersion: order.version },
      });
    }
    const delivery =
      order.fulfillmentType === "DELIVERY"
        ? await db.delivery.findFirst({ where: { storeId: order.storeId, orderId: order.id }, select: { courierId: true } })
        : null;
    const rejectTransition = (failed: { code?: string; message: string }) =>
      new AppError(409, failed.code ?? INVALID_STATUS_TRANSITION, failed.message, { details: { currentStatus: order.status, requestedStatus: input.status } });
    // 1) A transição existe? 2) ESTE membro pode aplicá-la? 3) Só então as regras que
    // dependem da entrega — quem não pode despachar recebe 403, não "atribua um entregador".
    const check = checkStaffTransition(order.status, input.status, order.fulfillmentType);
    if (!check.ok) throw rejectTransition(check);
    assertPermission(access, check.permission);
    const ready = checkStaffTransition(order.status, input.status, order.fulfillmentType, transitionContext(order, delivery?.courierId ?? null));
    if (!ready.ok) throw rejectTransition(ready);
    if (requiresReason(order.status, input.status) && !input.reason) {
      throw new ValidationError("Informe o motivo.", [{ location: "body", path: "reason", message: "informe o motivo" }]);
    }
    const stockRestored = await applyTransition(db, order, input.status, { type: "STAFF", userId: access.userId }, input.reason ?? null);
    const fresh = await findStaffOrder(db, access, orderId);
    const event: PendingOrderEvent = { type: "order.updated", order: fresh, courierUserIds: await courierUserIdsFor(db, access.storeId, orderId) };
    return { view: await buildStaffOrderView(db, fresh, access.permissions), stockRestored, event };
  });
  if (stockRestored) await invalidateMenu(access.storeId);
  await publishOrderEvent(event);
  return view;
}

// -----------------------------------------------------------------------------
// Cliente (token de acompanhamento)
// -----------------------------------------------------------------------------

/**
 * Pedido a partir do token, DENTRO da loja do slug: o tenant vem da loja
 * resolvida no servidor e a busca pelo hash roda com RLS. Token de outra loja
 * ou inválido → 404, sem revelar nada.
 */
async function findByToken(slug: string, token: string): Promise<{ orderId: string; store: PublicStoreRow } | null> {
  const store = await findPublicStore(slug);
  const order = await withTenant(store.tenantId, (db) =>
    db.order.findFirst({ where: { storeId: store.id, trackingTokenHash: trackingTokenHash(token) }, select: { id: true } }),
  );
  return order ? { orderId: order.id, store } : null;
}

const NOT_FOUND = () => new NotFoundError("Pedido não encontrado.");

export async function trackOrder(slug: string, token: string, client: ClientInfo): Promise<TrackingView> {
  await enforceRateLimit(ORDER_RATE_LIMITS.trackByIp, pseudonymize(client.ipAddress ?? "unknown", "ip"));
  const found = await findByToken(slug, token);
  if (!found) throw NOT_FOUND();
  return withTenant(found.store.tenantId, async (db) => {
    const order = await db.order.findFirst({ where: { storeId: found.store.id, id: found.orderId }, select: orderSelect });
    if (!order) throw NOT_FOUND();
    const settings = await loadOrderSettings(db, found.store.id);
    return buildTrackingView(db, order, trackingStoreInfo(found.store, settings.pickupInstructions));
  });
}

export async function cancelOrderByCustomer(slug: string, token: string, reason: string | null, client: ClientInfo): Promise<TrackingView> {
  await enforceRateLimit(ORDER_RATE_LIMITS.cancelByIp, pseudonymize(client.ipAddress ?? "unknown", "ip"));
  const found = await findByToken(slug, token);
  if (!found) throw NOT_FOUND();
  const { view, stockRestored, event } = await withTenant(found.store.tenantId, async (db) => {
    const order = await db.order.findFirst({ where: { storeId: found.store.id, id: found.orderId }, select: orderSelect });
    if (!order) throw NOT_FOUND();
    if (!CUSTOMER_CANCELABLE.has(order.status)) {
      throw new AppError(
        409,
        INVALID_STATUS_TRANSITION,
        `O pedido já está ${STATUS_LABELS[order.status]} e não pode mais ser cancelado por aqui. Fale com a loja.`,
        { details: { currentStatus: order.status } },
      );
    }
    const stockRestored = await applyTransition(db, order, "CANCELED", { type: "CUSTOMER", userId: null }, reason ?? "Cancelado pelo cliente");
    const settings = await loadOrderSettings(db, found.store.id);
    const fresh = await db.order.findFirst({ where: { storeId: found.store.id, id: order.id }, select: orderSelect });
    if (!fresh) throw NOT_FOUND();
    const event: PendingOrderEvent = { type: "order.updated", order: fresh, courierUserIds: await courierUserIdsFor(db, found.store.id, order.id) };
    return { view: await buildTrackingView(db, fresh, trackingStoreInfo(found.store, settings.pickupInstructions)), stockRestored, event };
  });
  if (stockRestored) await invalidateMenu(found.store.id);
  await publishOrderEvent(event);
  return view;
}
