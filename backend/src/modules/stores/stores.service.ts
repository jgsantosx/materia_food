import { Prisma } from "@/generated/prisma/client";
import type { StoreStatus } from "@/generated/prisma/enums";
import type { PlatformAccess, StoreAccess, TenantAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { getPrisma } from "@/shared/database/prisma";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, BusinessRuleError, getUniqueViolation, NotFoundError } from "@/shared/errors";
import { buildPageMeta, toSkipTake, type PaginationQuery } from "@/shared/http/pagination";
import type { ClientInfo } from "@/shared/security/client-info";

import { storeDto, storeSelect, type StoreDto } from "./stores.dto";
import type { CreateStoreInput, UpdateStoreInput } from "./stores.schemas";

/**
 * Lojas (unidades) de um tenant.
 *
 * `stores` é um diretório sem RLS (resolve slug/domínio → tenant), por isso
 * TODA consulta daqui filtra explicitamente por tenantId (camada 2), e as
 * gravações acontecem em withTenant para que a auditoria e as tabelas filhas
 * (store_settings) fiquem sob RLS.
 */

export const SLUG_TAKEN = "SLUG_TAKEN";
export const CUSTOM_DOMAIN_TAKEN = "CUSTOM_DOMAIN_TAKEN";
export const STORE_DISABLED = "STORE_DISABLED";

/** Traduz violações de unicidade de `stores` em conflitos de domínio. */
export function rethrowStoreConflict(error: unknown): never {
  const violation = getUniqueViolation(error);
  if (violation?.constraint === "stores_slug_key" || violation?.fields?.includes("slug")) {
    throw new AppError(409, SLUG_TAKEN, "Este endereço de loja já está em uso. Escolha outro.", {
      details: [{ location: "body", path: "slug", message: "endereço em uso", code: SLUG_TAKEN }],
    });
  }
  if (violation?.constraint === "stores_custom_domain_key" || violation?.fields?.includes("custom_domain")) {
    throw new AppError(409, CUSTOM_DOMAIN_TAKEN, "Este domínio já está vinculado a outra loja.", {
      details: [{ location: "body", path: "customDomain", message: "domínio em uso", code: CUSTOM_DOMAIN_TAKEN }],
    });
  }
  throw error;
}

/** Cria a loja (em rascunho) e suas configurações padrão, dentro da transação do tenant. */
export async function createStoreRecords(db: TenantDb, tenantId: string, input: CreateStoreInput) {
  const store = await db.store.create({
    data: { tenantId, name: input.name, slug: input.slug, status: "DRAFT" },
    select: storeSelect,
  });
  await db.storeSettings.create({ data: { tenantId, storeId: store.id } });
  return store;
}

export async function createStore(
  access: TenantAccess,
  input: CreateStoreInput,
  client: ClientInfo,
): Promise<StoreDto> {
  try {
    return await withTenant(access.tenantId, async (db) => {
      const store = await createStoreRecords(db, access.tenantId, input);
      await auditTenant(db, access.tenantId, {
        actorUserId: access.userId,
        action: AuditAction.STORE_CREATED,
        entityType: "store",
        entityId: store.id,
        metadata: { slug: store.slug },
        ipAddress: client.ipAddress,
      });
      return storeDto(store);
    });
  } catch (error) {
    rethrowStoreConflict(error);
  }
}

/** Lojas visíveis para o membro: todas da empresa, ou só a unidade à qual está restrito. */
export async function listTenantStores(access: TenantAccess, query: PaginationQuery) {
  const where: Prisma.StoreWhereInput = {
    tenantId: access.tenantId,
    deletedAt: null,
    ...(access.restrictedStoreId ? { id: access.restrictedStoreId } : {}),
  };
  const prisma = getPrisma();
  const [total, rows] = await Promise.all([
    prisma.store.count({ where }),
    prisma.store.findMany({ where, select: storeSelect, orderBy: [{ name: "asc" }, { id: "asc" }], ...toSkipTake(query) }),
  ]);
  return { items: rows.map(storeDto), meta: buildPageMeta(total, query) };
}

export async function getStore(access: StoreAccess): Promise<StoreDto> {
  const store = await getPrisma().store.findFirst({
    where: { id: access.storeId, tenantId: access.tenantId, deletedAt: null },
    select: storeSelect,
  });
  if (!store) throw new NotFoundError("Loja não encontrada.");
  return storeDto(store);
}

function toUpdateData(input: UpdateStoreInput): Prisma.StoreUncheckedUpdateInput {
  const { address, latitude, longitude, ...rest } = input;
  const data: Prisma.StoreUncheckedUpdateInput = { ...rest };
  if (address) {
    if ("street" in address) data.addressStreet = address.street;
    if ("number" in address) data.addressNumber = address.number;
    if ("complement" in address) data.addressComplement = address.complement;
    if ("district" in address) data.addressDistrict = address.district;
    if ("city" in address) data.addressCity = address.city;
    if ("state" in address) data.addressState = address.state;
    if ("postalCode" in address) data.addressPostalCode = address.postalCode;
  }
  if (latitude !== undefined) data.latitude = latitude === null ? null : new Prisma.Decimal(latitude);
  if (longitude !== undefined) data.longitude = longitude === null ? null : new Prisma.Decimal(longitude);
  return data;
}

export async function updateStore(
  access: StoreAccess,
  input: UpdateStoreInput,
  client: ClientInfo,
): Promise<StoreDto> {
  try {
    return await withTenant(access.tenantId, async (db) => {
      const current = await db.store.findFirst({
        where: { id: access.storeId, tenantId: access.tenantId, deletedAt: null },
        select: { status: true },
      });
      if (!current) throw new NotFoundError("Loja não encontrada.");
      if (input.status && current.status === "DISABLED") {
        throw new BusinessRuleError(
          STORE_DISABLED,
          "Esta loja foi desativada pela plataforma e não pode ter o status alterado. Fale com o suporte.",
        );
      }

      const store = await db.store.update({
        where: { tenantId_id: { tenantId: access.tenantId, id: access.storeId } },
        data: toUpdateData(input),
        select: storeSelect,
      });

      await auditTenant(db, access.tenantId, {
        actorUserId: access.userId,
        action: AuditAction.STORE_UPDATED,
        entityType: "store",
        entityId: store.id,
        metadata: { fields: Object.keys(input) },
        ipAddress: client.ipAddress,
      });
      if (input.status && input.status !== current.status) {
        await auditStatusChange(db, access.tenantId, access.userId, store.id, current.status, input.status, client);
      }
      return storeDto(store);
    });
  } catch (error) {
    rethrowStoreConflict(error);
  }
}

async function auditStatusChange(
  db: TenantDb,
  tenantId: string,
  actorUserId: string,
  storeId: string,
  from: StoreStatus,
  to: StoreStatus,
  client: ClientInfo,
  by: "tenant" | "platform" = "tenant",
) {
  await auditTenant(db, tenantId, {
    actorUserId,
    action: AuditAction.STORE_STATUS_CHANGED,
    entityType: "store",
    entityId: storeId,
    metadata: { from, to, by },
    ipAddress: client.ipAddress,
  });
}

/** Plataforma: altera o status de qualquer loja (inclusive DISABLED). */
export async function platformSetStoreStatus(
  platform: PlatformAccess,
  storeId: string,
  status: StoreStatus,
  client: ClientInfo,
): Promise<StoreDto> {
  const target = await getPrisma().store.findFirst({
    where: { id: storeId, deletedAt: null },
    select: { tenantId: true, status: true },
  });
  if (!target) throw new NotFoundError("Loja não encontrada.");

  return withTenant(target.tenantId, async (db) => {
    const store = await db.store.update({
      where: { tenantId_id: { tenantId: target.tenantId, id: storeId } },
      data: { status },
      select: storeSelect,
    });
    if (target.status !== status) {
      await auditStatusChange(db, target.tenantId, platform.userId, storeId, target.status, status, client, "platform");
    }
    return storeDto(store);
  });
}
