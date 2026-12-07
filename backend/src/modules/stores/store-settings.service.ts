import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { changedFields } from "@/modules/catalog/catalog-shared";
import { getPrisma } from "@/shared/database/prisma";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { BusinessRuleError, NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";

import { parseStoredTheme, resolveTheme, type ResolvedStoreTheme, type StoreThemeInput } from "./store-theme";
import type { UpdateStoreSettingsInput } from "./stores.schemas";

/**
 * Configurações de pedidos da loja (Fase 4): modalidades, pedido mínimo,
 * aceite automático, formas de pagamento presenciais, modo da taxa de entrega.
 * Tema (aqui) e horários (store-schedule.service.ts) entram na Fase 5.
 */

export const FULFILLMENT_REQUIRED = "FULFILLMENT_REQUIRED";

const settingsSelect = {
  isOrderingEnabled: true,
  acceptsDelivery: true,
  acceptsPickup: true,
  deliveryFeeMode: true,
  minimumOrderAmount: true,
  defaultPreparationMinutes: true,
  autoAcceptOrders: true,
  acceptedPaymentMethods: true,
  pickupInstructions: true,
} as const;

async function view(db: TenantDb, access: StoreAccess) {
  const settings = await db.storeSettings.findFirst({ where: { storeId: access.storeId }, select: settingsSelect });
  if (!settings) throw new NotFoundError("Loja não encontrada.");
  const warnings: string[] = [];
  if (settings.acceptsDelivery) {
    const zones = await db.deliveryZone.count({
      where: { storeId: access.storeId, deletedAt: null, isActive: true, type: settings.deliveryFeeMode === "NEIGHBORHOOD" ? "NEIGHBORHOOD" : "RADIUS" },
    });
    if (zones === 0) {
      warnings.push(
        settings.deliveryFeeMode === "NEIGHBORHOOD"
          ? "Nenhuma zona de entrega por bairro ativa: os clientes não conseguirão pedir entrega."
          : "Nenhuma zona de entrega por raio ativa: os clientes não conseguirão pedir entrega.",
      );
    }
    if (settings.deliveryFeeMode === "DISTANCE") {
      const store = await getPrisma().store.findFirst({ where: { id: access.storeId }, select: { latitude: true, longitude: true } });
      if (!store?.latitude || !store.longitude) warnings.push("Cobrança por distância exige as coordenadas da loja (edite os dados da loja).");
    }
  }
  return {
    ...settings,
    minimumOrderAmount: settings.minimumOrderAmount.toFixed(2),
    warnings,
  };
}
export type StoreSettingsDto = Awaited<ReturnType<typeof view>>;

export async function getStoreSettings(access: StoreAccess): Promise<StoreSettingsDto> {
  return withTenant(access.tenantId, (db) => view(db, access));
}

export async function updateStoreSettings(access: StoreAccess, input: UpdateStoreSettingsInput, client: ClientInfo): Promise<StoreSettingsDto> {
  return withTenant(access.tenantId, async (db) => {
    const current = await db.storeSettings.findFirst({ where: { storeId: access.storeId }, select: { acceptsDelivery: true, acceptsPickup: true } });
    if (!current) throw new NotFoundError("Loja não encontrada.");
    if (!(input.acceptsDelivery ?? current.acceptsDelivery) && !(input.acceptsPickup ?? current.acceptsPickup)) {
      throw new BusinessRuleError(FULFILLMENT_REQUIRED, "A loja precisa oferecer entrega, retirada ou ambas.");
    }
    await db.storeSettings.updateMany({ where: { storeId: access.storeId }, data: input });
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.STORE_UPDATED,
      entityType: "store",
      entityId: access.storeId,
      metadata: { settings: changedFields(input) },
      ipAddress: client.ipAddress,
    });
    return view(db, access);
  });
}

// -----------------------------------------------------------------------------
// Tema da loja virtual (Fase 5)
// -----------------------------------------------------------------------------

export async function getStoreTheme(access: StoreAccess): Promise<ResolvedStoreTheme> {
  return withTenant(access.tenantId, async (db) => {
    const settings = await db.storeSettings.findFirst({ where: { storeId: access.storeId }, select: { theme: true } });
    if (!settings) throw new NotFoundError("Loja não encontrada.");
    return resolveTheme(parseStoredTheme(settings.theme));
  });
}

export async function updateStoreTheme(access: StoreAccess, input: StoreThemeInput, client: ClientInfo): Promise<ResolvedStoreTheme> {
  return withTenant(access.tenantId, async (db) => {
    const updated = await db.storeSettings.updateMany({ where: { storeId: access.storeId }, data: { theme: { ...input } } });
    if (updated.count === 0) throw new NotFoundError("Loja não encontrada.");
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.STORE_UPDATED,
      entityType: "store",
      entityId: access.storeId,
      metadata: { theme: changedFields(input) },
      ipAddress: client.ipAddress,
    });
    return resolveTheme(input);
  });
}
