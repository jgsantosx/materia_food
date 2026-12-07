import { Prisma } from "@/generated/prisma/client";
import type { DeliveryFeeMode } from "@/generated/prisma/enums";
import type { StoreAccess } from "@/modules/access/access.service";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, BusinessRuleError, NotFoundError, ValidationError } from "@/shared/errors";

import { normalizePlaceName, type ZoneCandidate } from "./delivery-fee";
import {
  DELIVERY_ZONES_PER_STORE,
  zoneRuleIssues,
  type CreateDeliveryZoneInput,
  type UpdateDeliveryZoneInput,
} from "./delivery-zones.schemas";

/**
 * Zonas de entrega da loja (taxa, pedido mínimo, frete grátis, prazo).
 * Antecipadas da Fase 5 porque o checkout precisa calcular a taxa no servidor;
 * entregadores e atribuição continuam na Fase 5.
 *
 *  • Bairros são guardados como digitados (para exibir) e comparados
 *    normalizados (sem acento/caixa). Um bairro só pode estar em UMA zona
 *    ativa da loja (na mesma cidade): a taxa nunca é ambígua.
 *  • Exclusão lógica: entregas antigas referenciam a zona.
 */

export const NEIGHBORHOOD_CONFLICT = "NEIGHBORHOOD_CONFLICT";
export const DELIVERY_ZONE_LIMIT = "DELIVERY_ZONE_LIMIT";

const zoneSelect = {
  id: true,
  name: true,
  type: true,
  neighborhoods: true,
  city: true,
  maxDistanceKm: true,
  fee: true,
  minimumOrderAmount: true,
  freeDeliveryFrom: true,
  estimatedMinMinutes: true,
  estimatedMaxMinutes: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;
type ZoneRow = Prisma.DeliveryZoneGetPayload<{ select: typeof zoneSelect }>;

function zoneDto(row: ZoneRow) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    neighborhoods: row.neighborhoods,
    city: row.city,
    maxDistanceKm: row.maxDistanceKm?.toString() ?? null,
    fee: row.fee.toFixed(2),
    minimumOrderAmount: row.minimumOrderAmount?.toFixed(2) ?? null,
    freeDeliveryFrom: row.freeDeliveryFrom?.toFixed(2) ?? null,
    estimatedMinMinutes: row.estimatedMinMinutes,
    estimatedMaxMinutes: row.estimatedMaxMinutes,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
export type DeliveryZoneDto = ReturnType<typeof zoneDto>;

/** Zonas ativas usadas pelo modo de cobrança da loja (checkout). */
export async function activeZonesFor(db: TenantDb, storeId: string, mode: DeliveryFeeMode): Promise<ZoneCandidate[]> {
  return db.deliveryZone.findMany({
    where: { storeId, deletedAt: null, isActive: true, type: mode === "NEIGHBORHOOD" ? "NEIGHBORHOOD" : "RADIUS" },
    select: {
      id: true,
      name: true,
      type: true,
      neighborhoods: true,
      city: true,
      maxDistanceKm: true,
      fee: true,
      minimumOrderAmount: true,
      freeDeliveryFrom: true,
      estimatedMinMinutes: true,
      estimatedMaxMinutes: true,
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
}

/** Remove repetidos (comparando normalizado) mantendo a grafia da primeira ocorrência. */
function dedupeNeighborhoods(names: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const name of names) {
    const key = normalizePlaceName(name);
    if (!seen.has(key)) seen.set(key, name.replace(/\s+/g, " ").trim());
  }
  return [...seen.values()];
}

async function assertNoNeighborhoodConflict(
  db: TenantDb,
  storeId: string,
  zone: { id?: string; neighborhoods: readonly string[]; city: string | null },
): Promise<void> {
  const others = await db.deliveryZone.findMany({
    where: { storeId, deletedAt: null, isActive: true, type: "NEIGHBORHOOD", ...(zone.id ? { id: { not: zone.id } } : {}) },
    select: { name: true, neighborhoods: true, city: true },
  });
  const mine = new Set(zone.neighborhoods.map(normalizePlaceName));
  const city = zone.city ? normalizePlaceName(zone.city) : null;
  const conflicts: string[] = [];
  for (const other of others) {
    const otherCity = other.city ? normalizePlaceName(other.city) : null;
    if (city !== null && otherCity !== null && city !== otherCity) continue;
    for (const name of other.neighborhoods) {
      if (mine.has(normalizePlaceName(name))) conflicts.push(`${name} (${other.name})`);
    }
  }
  if (conflicts.length > 0) {
    throw new AppError(409, NEIGHBORHOOD_CONFLICT, `Bairro já atendido por outra zona ativa: ${conflicts.slice(0, 5).join(", ")}.`, {
      details: { conflicts },
    });
  }
}

export async function listDeliveryZones(access: StoreAccess): Promise<DeliveryZoneDto[]> {
  return withTenant(access.tenantId, async (db) => {
    const rows = await db.deliveryZone.findMany({
      where: { storeId: access.storeId, deletedAt: null },
      select: zoneSelect,
      orderBy: [{ type: "asc" }, { maxDistanceKm: "asc" }, { name: "asc" }],
    });
    return rows.map(zoneDto);
  });
}

async function findZone(db: TenantDb, storeId: string, zoneId: string): Promise<ZoneRow> {
  const row = await db.deliveryZone.findFirst({ where: { storeId, id: zoneId, deletedAt: null }, select: zoneSelect });
  if (!row) throw new NotFoundError("Zona de entrega não encontrada.");
  return row;
}

export async function getDeliveryZone(access: StoreAccess, zoneId: string): Promise<DeliveryZoneDto> {
  return withTenant(access.tenantId, async (db) => zoneDto(await findZone(db, access.storeId, zoneId)));
}

export async function createDeliveryZone(access: StoreAccess, input: CreateDeliveryZoneInput): Promise<DeliveryZoneDto> {
  return withTenant(access.tenantId, async (db) => {
    const count = await db.deliveryZone.count({ where: { storeId: access.storeId, deletedAt: null } });
    if (count >= DELIVERY_ZONES_PER_STORE) {
      throw new BusinessRuleError(DELIVERY_ZONE_LIMIT, `Limite de ${DELIVERY_ZONES_PER_STORE} zonas por loja.`);
    }
    const neighborhoods = input.type === "NEIGHBORHOOD" ? dedupeNeighborhoods(input.neighborhoods) : [];
    const city = input.type === "NEIGHBORHOOD" ? (input.city ?? null) : null;
    if (input.type === "NEIGHBORHOOD" && input.isActive) {
      await assertNoNeighborhoodConflict(db, access.storeId, { neighborhoods, city });
    }
    const row = await db.deliveryZone.create({
      data: {
        tenantId: access.tenantId,
        storeId: access.storeId,
        name: input.name,
        type: input.type,
        neighborhoods,
        city,
        maxDistanceKm: input.type === "RADIUS" ? input.maxDistanceKm : null,
        fee: input.fee,
        minimumOrderAmount: input.minimumOrderAmount ?? null,
        freeDeliveryFrom: input.freeDeliveryFrom ?? null,
        estimatedMinMinutes: input.estimatedMinMinutes,
        estimatedMaxMinutes: input.estimatedMaxMinutes,
        isActive: input.isActive,
      },
      select: zoneSelect,
    });
    return zoneDto(row);
  });
}

export async function updateDeliveryZone(access: StoreAccess, zoneId: string, input: UpdateDeliveryZoneInput): Promise<DeliveryZoneDto> {
  return withTenant(access.tenantId, async (db) => {
    const current = await findZone(db, access.storeId, zoneId);
    if (current.type === "NEIGHBORHOOD" && input.maxDistanceKm !== undefined) {
      throw new ValidationError("Dados inválidos.", [{ location: "body", path: "maxDistanceKm", message: "zona por bairro não tem raio" }]);
    }
    if (current.type === "RADIUS" && (input.neighborhoods !== undefined || input.city !== undefined)) {
      throw new ValidationError("Dados inválidos.", [{ location: "body", path: "neighborhoods", message: "zona por raio não tem bairros" }]);
    }
    const neighborhoods = input.neighborhoods ? dedupeNeighborhoods(input.neighborhoods) : current.neighborhoods;
    const state = {
      type: current.type,
      neighborhoods,
      maxDistanceKm: input.maxDistanceKm ?? current.maxDistanceKm?.toString() ?? null,
      estimatedMinMinutes: input.estimatedMinMinutes ?? current.estimatedMinMinutes,
      estimatedMaxMinutes: input.estimatedMaxMinutes ?? current.estimatedMaxMinutes,
    };
    const issues = zoneRuleIssues(state);
    if (issues.length > 0) {
      throw new ValidationError(
        "Dados inválidos.",
        issues.map((issue) => ({ location: "body" as const, ...issue })),
      );
    }
    const isActive = input.isActive ?? current.isActive;
    if (current.type === "NEIGHBORHOOD" && isActive) {
      await assertNoNeighborhoodConflict(db, access.storeId, { id: current.id, neighborhoods, city: input.city !== undefined ? input.city : current.city });
    }
    await db.deliveryZone.updateMany({
      where: { storeId: access.storeId, id: current.id, deletedAt: null },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.neighborhoods !== undefined ? { neighborhoods } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.maxDistanceKm !== undefined ? { maxDistanceKm: new Prisma.Decimal(input.maxDistanceKm) } : {}),
        ...(input.fee !== undefined ? { fee: input.fee } : {}),
        ...(input.minimumOrderAmount !== undefined ? { minimumOrderAmount: input.minimumOrderAmount } : {}),
        ...(input.freeDeliveryFrom !== undefined ? { freeDeliveryFrom: input.freeDeliveryFrom } : {}),
        ...(input.estimatedMinMinutes !== undefined ? { estimatedMinMinutes: input.estimatedMinMinutes } : {}),
        ...(input.estimatedMaxMinutes !== undefined ? { estimatedMaxMinutes: input.estimatedMaxMinutes } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    return zoneDto(await findZone(db, access.storeId, current.id));
  });
}

export async function deleteDeliveryZone(access: StoreAccess, zoneId: string): Promise<void> {
  await withTenant(access.tenantId, async (db) => {
    const result = await db.deliveryZone.updateMany({
      where: { storeId: access.storeId, id: zoneId, deletedAt: null },
      data: { deletedAt: new Date(), isActive: false },
    });
    if (result.count === 0) throw new NotFoundError("Zona de entrega não encontrada.");
  });
}
