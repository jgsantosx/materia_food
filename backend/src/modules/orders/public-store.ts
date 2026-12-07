import type { DeliveryFeeMode, PaymentMethod, StoreStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { closedMessage, type StoreSchedule } from "@/modules/stores/opening-hours";
import { getPrisma } from "@/shared/database/prisma";
import type { TenantDb } from "@/shared/database/tenant-context";
import { NotFoundError } from "@/shared/errors";

/**
 * Loja pública (carrinho, checkout): resolvida pelo slug NO SERVIDOR, só
 * ACTIVE/PAUSED de empresa ativa — o mesmo critério do cardápio público.
 * Nenhum tenantId vem do cliente: ele é derivado da loja encontrada.
 */

export interface PublicStoreRow {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  status: StoreStatus;
  timezone: string;
  phone: string | null;
  whatsappNumber: string | null;
  addressStreet: string | null;
  addressNumber: string | null;
  addressComplement: string | null;
  addressDistrict: string | null;
  addressCity: string | null;
  addressState: string | null;
  latitude: Prisma.Decimal | null;
  longitude: Prisma.Decimal | null;
}

export async function findPublicStore(slug: string): Promise<PublicStoreRow> {
  const store = await getPrisma().store.findFirst({
    where: { slug, deletedAt: null, status: { in: ["ACTIVE", "PAUSED"] }, tenant: { status: "ACTIVE", deletedAt: null } },
    select: {
      id: true,
      tenantId: true,
      slug: true,
      name: true,
      status: true,
      timezone: true,
      phone: true,
      whatsappNumber: true,
      addressStreet: true,
      addressNumber: true,
      addressComplement: true,
      addressDistrict: true,
      addressCity: true,
      addressState: true,
      latitude: true,
      longitude: true,
    },
  });
  if (!store) throw new NotFoundError("Loja não encontrada.");
  return store;
}

/** Formas de pagamento presenciais (Fase 4). Pix/cartão online chegam com o gateway (Fase 6). */
export const IN_PERSON_PAYMENT_METHODS = ["CASH", "CARD_IN_PERSON", "PIX_IN_PERSON"] as const satisfies readonly PaymentMethod[];
export type InPersonPaymentMethod = (typeof IN_PERSON_PAYMENT_METHODS)[number];

export interface OrderSettings {
  isOrderingEnabled: boolean;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  deliveryFeeMode: DeliveryFeeMode;
  minimumOrderAmount: Prisma.Decimal;
  defaultPreparationMinutes: number;
  autoAcceptOrders: boolean;
  acceptedPaymentMethods: PaymentMethod[];
  pickupInstructions: string | null;
}

export async function loadOrderSettings(db: TenantDb, storeId: string): Promise<OrderSettings> {
  const settings = await db.storeSettings.findFirst({
    where: { storeId },
    select: {
      isOrderingEnabled: true,
      acceptsDelivery: true,
      acceptsPickup: true,
      deliveryFeeMode: true,
      minimumOrderAmount: true,
      defaultPreparationMinutes: true,
      autoAcceptOrders: true,
      acceptedPaymentMethods: true,
      pickupInstructions: true,
    },
  });
  if (!settings) throw new NotFoundError("Loja não encontrada.");
  return settings;
}

/**
 * Loja aceitando pedidos agora: ativa, com pedidos liberados pelo lojista e
 * dentro do horário de funcionamento (sem horários cadastrados = sem restrição).
 */
export function isAcceptingOrders(
  store: Pick<PublicStoreRow, "status">,
  settings: Pick<OrderSettings, "isOrderingEnabled">,
  schedule: Pick<StoreSchedule, "isOpenNow">,
): boolean {
  return store.status === "ACTIVE" && settings.isOrderingEnabled && schedule.isOpenNow;
}

/** Por que a loja não aceita pedidos agora (mensagem para o cliente). */
export function notAcceptingMessage(
  store: Pick<PublicStoreRow, "status">,
  settings: Pick<OrderSettings, "isOrderingEnabled">,
  schedule: StoreSchedule,
): string {
  if (store.status === "ACTIVE" && settings.isOrderingEnabled && !schedule.isOpenNow) return closedMessage(schedule);
  return "A loja não está aceitando pedidos agora.";
}
