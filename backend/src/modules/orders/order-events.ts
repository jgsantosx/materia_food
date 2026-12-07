import { logger } from "@/lib/logger";
import { publishStoreEvent, type StoreEventType } from "@/shared/events/store-events";
import type { TenantDb } from "@/shared/database/tenant-context";

/**
 * Avisos de pedido para as telas da equipe (KDS, quadro, entregas) via SSE.
 * Publicados DEPOIS do commit: quem recebe o aviso e busca o pedido já
 * enxerga a mudança. Falha ao publicar nunca desfaz a operação.
 */

export interface OrderEventSource {
  id: string;
  storeId: string;
  number: number;
  status: string;
  version: number;
}

export interface PendingOrderEvent {
  type: StoreEventType;
  order: OrderEventSource;
  courierUserIds: string[];
}

/** Usuário do entregador atribuído ao pedido (para filtrar o SSE do papel DELIVERY). */
export async function courierUserIdsFor(db: TenantDb, storeId: string, orderId: string): Promise<string[]> {
  const delivery = await db.delivery.findFirst({ where: { storeId, orderId }, select: { courier: { select: { userId: true } } } });
  return delivery?.courier?.userId ? [delivery.courier.userId] : [];
}

export async function publishOrderEvent(event: PendingOrderEvent): Promise<void> {
  try {
    await publishStoreEvent({
      type: event.type,
      storeId: event.order.storeId,
      orderId: event.order.id,
      number: event.order.number,
      status: event.order.status,
      version: event.order.version,
      courierUserIds: event.courierUserIds,
    });
  } catch (error) {
    logger.warn("events.order_publish_failed", { type: event.type, error });
  }
}
