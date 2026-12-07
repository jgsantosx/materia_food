import type { FulfillmentType, OrderStatus } from "@/generated/prisma/enums";
import type { PermissionKey } from "@/modules/access/permissions";

/**
 * Máquina de estados do pedido (docs/ARCHITECTURE.md §9) — tabela única,
 * consultada pelo service (validação) e pelo DTO (ações que o membro pode fazer).
 *
 * PENDING_PAYMENT → PLACED/CONFIRMED e PAYMENT_FAILED são do gateway (Fase 6).
 */

export const TERMINAL_STATUSES: ReadonlySet<OrderStatus> = new Set(["DELIVERED", "CANCELED", "REJECTED"]);

export const ACTIVE_STATUSES: readonly OrderStatus[] = [
  "PENDING_PAYMENT",
  "PAYMENT_FAILED",
  "PLACED",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
];

/** Destinos que a EQUIPE pode aplicar e a permissão exigida para cada um. */
const STAFF_TRANSITIONS: Partial<Record<OrderStatus, Partial<Record<OrderStatus, PermissionKey>>>> = {
  PENDING_PAYMENT: { CANCELED: "orders.cancel" },
  PAYMENT_FAILED: { CANCELED: "orders.cancel" },
  PLACED: { CONFIRMED: "orders.accept", REJECTED: "orders.accept", CANCELED: "orders.cancel" },
  CONFIRMED: { PREPARING: "orders.prepare", CANCELED: "orders.cancel" },
  PREPARING: { READY: "orders.prepare", CANCELED: "orders.cancel" },
  READY: { OUT_FOR_DELIVERY: "orders.dispatch", DELIVERED: "orders.dispatch", CANCELED: "orders.cancel" },
  // OUT_FOR_DELIVERY → READY: entrega não realizada, o pedido voltou à loja (Fase 5).
  OUT_FOR_DELIVERY: { DELIVERED: "orders.dispatch", READY: "orders.dispatch", CANCELED: "orders.cancel" },
};

/** O cliente só cancela antes de a loja aceitar. */
export const CUSTOMER_CANCELABLE: ReadonlySet<OrderStatus> = new Set(["PENDING_PAYMENT", "PLACED"]);

/** Destinos que sempre exigem motivo. */
export const REASON_REQUIRED: ReadonlySet<OrderStatus> = new Set(["REJECTED", "CANCELED"]);

/** Motivo obrigatório: recusa, cancelamento e entrega não realizada (volta à loja). */
export function requiresReason(from: OrderStatus, to: OrderStatus): boolean {
  return REASON_REQUIRED.has(to) || (from === "OUT_FOR_DELIVERY" && to === "READY");
}

/** Contexto da entrega, quando conhecido: despacho exige entregador atribuído (Fase 5). */
export interface TransitionContext {
  courierAssigned?: boolean;
}

export type TransitionCheck =
  | { ok: true; permission: PermissionKey }
  | { ok: false; message: string; code?: "COURIER_REQUIRED" };

export function checkStaffTransition(
  from: OrderStatus,
  to: OrderStatus,
  fulfillmentType: FulfillmentType,
  context: TransitionContext = {},
): TransitionCheck {
  const permission = STAFF_TRANSITIONS[from]?.[to];
  if (!permission) {
    return { ok: false, message: `Não é possível mudar o pedido de ${STATUS_LABELS[from]} para ${STATUS_LABELS[to]}.` };
  }
  if (from === "READY" && to === "OUT_FOR_DELIVERY" && fulfillmentType !== "DELIVERY") {
    return { ok: false, message: "Pedido para retirada não sai para entrega: marque como retirado." };
  }
  if (from === "READY" && to === "DELIVERED" && fulfillmentType !== "PICKUP") {
    return { ok: false, message: "Pedido de entrega precisa sair para entrega antes de ser concluído." };
  }
  if (from === "READY" && to === "OUT_FOR_DELIVERY" && context.courierAssigned === false) {
    return { ok: false, code: "COURIER_REQUIRED", message: "Atribua um entregador antes de despachar o pedido." };
  }
  return { ok: true, permission };
}

/** Próximos status que ESTE membro pode aplicar (para os botões do painel). */
export function allowedStaffTransitions(
  from: OrderStatus,
  fulfillmentType: FulfillmentType,
  permissions: ReadonlySet<PermissionKey>,
  context: TransitionContext = {},
): OrderStatus[] {
  const targets = Object.keys(STAFF_TRANSITIONS[from] ?? {}) as OrderStatus[];
  return targets.filter((to) => {
    const check = checkStaffTransition(from, to, fulfillmentType, context);
    return check.ok && permissions.has(check.permission);
  });
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "aguardando pagamento",
  PAYMENT_FAILED: "pagamento recusado",
  PLACED: "recebido",
  CONFIRMED: "aceito",
  PREPARING: "em preparo",
  READY: "pronto",
  OUT_FOR_DELIVERY: "saiu para entrega",
  DELIVERED: "concluído",
  CANCELED: "cancelado",
  REJECTED: "recusado",
};
