import type { Prisma } from "@/generated/prisma/client";
import type { ActorType, PaymentMethod } from "@/generated/prisma/enums";
import type { TenantDb } from "@/shared/database/tenant-context";

/**
 * Pagamento presencial (dinheiro, maquininha, Pix na entrega/retirada) —
 * primeira parte do módulo de pagamentos (Fase 4). O gateway online
 * (Mercado Pago, Fase 6) entra como outro provedor sem mudar o pedido.
 *
 * Ciclo de vida do registro `payments` (provider MANUAL):
 *  • criado PENDING junto com o pedido (valor = total calculado no servidor);
 *  • APPROVED quando a equipe conclui o pedido (entregue/retirado): no
 *    pagamento presencial, a entrega acontece contra o pagamento;
 *  • CANCELED quando o pedido é cancelado ou recusado.
 * Cada mudança grava um `payment_events` (histórico de transações) com a origem.
 * Nada aqui é acionado pelo navegador do cliente.
 */

export interface OrderRef {
  id: string;
  tenantId: string;
  storeId: string;
  paymentMethod: PaymentMethod;
  total: Prisma.Decimal;
}

export async function createManualPayment(db: TenantDb, order: OrderRef): Promise<void> {
  if (order.total.isZero()) return; // nada a cobrar (o CHECK exige valor positivo)
  const payment = await db.payment.create({
    data: {
      tenantId: order.tenantId,
      storeId: order.storeId,
      orderId: order.id,
      provider: "MANUAL",
      method: order.paymentMethod,
      status: "PENDING",
      amount: order.total,
      idempotencyKey: `order:${order.id}`,
    },
    select: { id: true },
  });
  await db.paymentEvent.create({
    data: {
      tenantId: order.tenantId,
      storeId: order.storeId,
      paymentId: payment.id,
      provider: "MANUAL",
      source: "API",
      type: "payment.created",
      toStatus: "PENDING",
    },
  });
}

async function moveManualPayments(
  db: TenantDb,
  order: Pick<OrderRef, "id" | "tenantId" | "storeId">,
  to: "APPROVED" | "CANCELED",
  actor: { type: ActorType; userId: string | null },
): Promise<void> {
  const pending = await db.payment.findMany({
    where: { storeId: order.storeId, orderId: order.id, provider: "MANUAL", status: "PENDING" },
    select: { id: true },
  });
  const now = new Date();
  for (const payment of pending) {
    await db.payment.updateMany({
      where: { storeId: order.storeId, id: payment.id, status: "PENDING" },
      data: { status: to, ...(to === "APPROVED" ? { approvedAt: now } : {}) },
    });
    await db.paymentEvent.create({
      data: {
        tenantId: order.tenantId,
        storeId: order.storeId,
        paymentId: payment.id,
        provider: "MANUAL",
        source: actor.type === "STAFF" ? "STAFF" : "SYSTEM",
        type: to === "APPROVED" ? "payment.collected_in_person" : "payment.canceled",
        fromStatus: "PENDING",
        toStatus: to,
        payload: actor.userId ? { actorUserId: actor.userId } : undefined,
      },
    });
  }
}

/** Pedido concluído (entregue/retirado): o pagamento presencial foi recebido. */
export function settleManualPayments(db: TenantDb, order: Pick<OrderRef, "id" | "tenantId" | "storeId">, actor: { type: ActorType; userId: string | null }) {
  return moveManualPayments(db, order, "APPROVED", actor);
}

/** Pedido cancelado/recusado: nada a receber. */
export function cancelManualPayments(db: TenantDb, order: Pick<OrderRef, "id" | "tenantId" | "storeId">, actor: { type: ActorType; userId: string | null }) {
  return moveManualPayments(db, order, "CANCELED", actor);
}
