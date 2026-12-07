import type { Prisma } from "@/generated/prisma/client";
import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { isGroupSatisfiable } from "@/modules/catalog/availability";
import {
  actorOf,
  applyOrder,
  assertBelowLimit,
  assertSameSet,
  CATALOG_LIMITS,
  changedFields,
  invalidateMenu,
  money,
} from "@/modules/catalog/catalog-shared";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { NotFoundError, ValidationError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";

import {
  selectionIssues,
  type CreateOptionGroupInput,
  type CreateOptionInput,
  type UpdateOptionGroupInput,
  type UpdateOptionInput,
} from "./option-groups.schemas";

/**
 * Grupos de adicionais e suas opções, por loja. Um grupo é cadastrado uma vez e
 * vinculado a vários produtos (PUT /products/{id}/option-groups). Exclusão é
 * lógica: opções e grupos excluídos continuam referenciados por pedidos antigos
 * (o pedido guarda snapshot de nome e preço), mas somem do painel e do cardápio.
 */

const groupSelect = {
  id: true,
  storeId: true,
  name: true,
  description: true,
  minSelections: true,
  maxSelections: true,
  isActive: true,
  position: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.OptionGroupSelect;

type GroupRow = Prisma.OptionGroupGetPayload<{ select: typeof groupSelect }>;

const optionSelect = {
  id: true,
  optionGroupId: true,
  name: true,
  description: true,
  additionalPrice: true,
  maxQuantity: true,
  isAvailable: true,
  position: true,
} as const satisfies Prisma.ProductOptionSelect;

type OptionRow = Prisma.ProductOptionGetPayload<{ select: typeof optionSelect }>;

function optionDto(row: OptionRow) {
  return {
    id: row.id,
    optionGroupId: row.optionGroupId,
    name: row.name,
    description: row.description,
    additionalPrice: money(row.additionalPrice),
    maxQuantity: row.maxQuantity,
    isAvailable: row.isAvailable,
    position: row.position,
  };
}

function groupDto(row: GroupRow, options: OptionRow[], productsCount: number) {
  return {
    id: row.id,
    storeId: row.storeId,
    name: row.name,
    description: row.description,
    minSelections: row.minSelections,
    maxSelections: row.maxSelections,
    isRequired: row.minSelections > 0,
    isActive: row.isActive,
    isSatisfiable: isGroupSatisfiable({ isActive: true, minSelections: row.minSelections, options }),
    position: row.position,
    productsCount,
    options: options.map(optionDto),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type OptionGroupDto = ReturnType<typeof groupDto>;
export type ProductOptionDto = ReturnType<typeof optionDto>;

// -----------------------------------------------------------------------------
// Leitura
// -----------------------------------------------------------------------------

async function findGroup(db: TenantDb, storeId: string, groupId: string): Promise<GroupRow> {
  const row = await db.optionGroup.findFirst({ where: { id: groupId, storeId, deletedAt: null }, select: groupSelect });
  if (!row) throw new NotFoundError("Grupo de adicionais não encontrado.");
  return row;
}

async function findOption(db: TenantDb, storeId: string, groupId: string, optionId: string): Promise<OptionRow> {
  const row = await db.productOption.findFirst({
    where: { id: optionId, storeId, optionGroupId: groupId, deletedAt: null },
    select: optionSelect,
  });
  if (!row) throw new NotFoundError("Opção não encontrada.");
  return row;
}

async function hydrate(db: TenantDb, storeId: string, rows: GroupRow[]): Promise<OptionGroupDto[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const options = await db.productOption.findMany({
    where: { storeId, optionGroupId: { in: ids }, deletedAt: null },
    select: optionSelect,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const usage = await db.productOptionGroup.groupBy({
    by: ["optionGroupId"],
    where: { storeId, optionGroupId: { in: ids }, product: { deletedAt: null } },
    _count: { _all: true },
  });
  const optionsByGroup = new Map<string, OptionRow[]>();
  for (const option of options) {
    optionsByGroup.set(option.optionGroupId, [...(optionsByGroup.get(option.optionGroupId) ?? []), option]);
  }
  const usageByGroup = new Map(usage.map((entry) => [entry.optionGroupId, entry._count._all]));
  return rows.map((row) => groupDto(row, optionsByGroup.get(row.id) ?? [], usageByGroup.get(row.id) ?? 0));
}

async function loadGroup(db: TenantDb, storeId: string, groupId: string): Promise<OptionGroupDto> {
  const [dto] = await hydrate(db, storeId, [await findGroup(db, storeId, groupId)]);
  return dto as OptionGroupDto;
}

async function listRows(db: TenantDb, storeId: string): Promise<OptionGroupDto[]> {
  const rows = await db.optionGroup.findMany({
    where: { storeId, deletedAt: null },
    select: groupSelect,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return hydrate(db, storeId, rows);
}

/** Lista completa da loja (no máximo CATALOG_LIMITS.optionGroupsPerStore), com as opções. */
export function listOptionGroups(access: StoreAccess): Promise<OptionGroupDto[]> {
  return withTenant(access.tenantId, (db) => listRows(db, access.storeId));
}

export function getOptionGroup(access: StoreAccess, groupId: string): Promise<OptionGroupDto> {
  return withTenant(access.tenantId, (db) => loadGroup(db, access.storeId, groupId));
}

// -----------------------------------------------------------------------------
// Grupos
// -----------------------------------------------------------------------------

function audit(db: TenantDb, access: StoreAccess, client: ClientInfo, entry: {
  action: AuditAction;
  entityType: "option_group" | "option";
  entityId: string;
  metadata?: Prisma.InputJsonObject;
}) {
  return auditTenant(db, access.tenantId, {
    ...actorOf(access, client),
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    metadata: { storeId: access.storeId, ...entry.metadata },
  });
}

export async function createOptionGroup(access: StoreAccess, input: CreateOptionGroupInput, client: ClientInfo): Promise<OptionGroupDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    const count = await db.optionGroup.count({ where: { storeId: access.storeId, deletedAt: null } });
    assertBelowLimit(count, CATALOG_LIMITS.optionGroupsPerStore, "grupos de adicionais por loja");
    const last = await db.optionGroup.aggregate({ where: { storeId: access.storeId, deletedAt: null }, _max: { position: true } });
    const row = await db.optionGroup.create({
      data: {
        tenantId: access.tenantId,
        storeId: access.storeId,
        name: input.name,
        description: input.description ?? null,
        minSelections: input.minSelections,
        maxSelections: input.maxSelections,
        isActive: input.isActive ?? true,
        position: (last._max.position ?? -1) + 1,
      },
      select: groupSelect,
    });
    await audit(db, access, client, { action: AuditAction.OPTION_GROUP_CREATED, entityType: "option_group", entityId: row.id });
    return groupDto(row, [], 0);
  });
  await invalidateMenu(access.storeId);
  return result;
}

export async function updateOptionGroup(
  access: StoreAccess,
  groupId: string,
  input: UpdateOptionGroupInput,
  client: ClientInfo,
): Promise<OptionGroupDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    const current = await findGroup(db, access.storeId, groupId);
    const issues = selectionIssues(input.minSelections ?? current.minSelections, input.maxSelections ?? current.maxSelections);
    if (issues.length) {
      throw new ValidationError("Dados inválidos.", issues.map((issue) => ({ location: "body" as const, ...issue })));
    }
    await db.optionGroup.update({ where: { id: groupId }, data: input });
    await audit(db, access, client, {
      action: AuditAction.OPTION_GROUP_UPDATED,
      entityType: "option_group",
      entityId: groupId,
      metadata: { fields: changedFields(input) },
    });
    return loadGroup(db, access.storeId, groupId);
  });
  await invalidateMenu(access.storeId);
  return result;
}

/** Exclusão lógica do grupo e das opções; os produtos deixam de usá-lo. */
export async function deleteOptionGroup(access: StoreAccess, groupId: string, client: ClientInfo): Promise<void> {
  await withTenant(access.tenantId, async (db) => {
    await findGroup(db, access.storeId, groupId);
    const now = new Date();
    const unlinked = await db.productOptionGroup.deleteMany({ where: { storeId: access.storeId, optionGroupId: groupId } });
    await db.productOption.updateMany({
      where: { storeId: access.storeId, optionGroupId: groupId, deletedAt: null },
      data: { deletedAt: now, isAvailable: false },
    });
    await db.optionGroup.update({ where: { id: groupId }, data: { deletedAt: now, isActive: false } });
    await audit(db, access, client, {
      action: AuditAction.OPTION_GROUP_DELETED,
      entityType: "option_group",
      entityId: groupId,
      metadata: { unlinkedProducts: unlinked.count },
    });
  });
  await invalidateMenu(access.storeId);
}

/** Ordem da lista no painel. No cardápio vale a ordem do vínculo com cada produto. */
export async function reorderOptionGroups(access: StoreAccess, optionGroupIds: string[]): Promise<OptionGroupDto[]> {
  return withTenant(access.tenantId, async (db) => {
    const current = await db.optionGroup.findMany({ where: { storeId: access.storeId, deletedAt: null }, select: { id: true } });
    assertSameSet(optionGroupIds, current.map((row) => row.id));
    await applyOrder(db, "option_groups", access.storeId, optionGroupIds);
    return listRows(db, access.storeId);
  });
}

// -----------------------------------------------------------------------------
// Opções
// -----------------------------------------------------------------------------

export async function createOption(
  access: StoreAccess,
  groupId: string,
  input: CreateOptionInput,
  client: ClientInfo,
): Promise<ProductOptionDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    await findGroup(db, access.storeId, groupId);
    const where = { storeId: access.storeId, optionGroupId: groupId, deletedAt: null };
    assertBelowLimit(await db.productOption.count({ where }), CATALOG_LIMITS.optionsPerGroup, "opções por grupo");
    const last = await db.productOption.aggregate({ where, _max: { position: true } });
    const row = await db.productOption.create({
      data: {
        tenantId: access.tenantId,
        storeId: access.storeId,
        optionGroupId: groupId,
        name: input.name,
        description: input.description ?? null,
        additionalPrice: input.additionalPrice,
        maxQuantity: input.maxQuantity,
        isAvailable: input.isAvailable ?? true,
        position: (last._max.position ?? -1) + 1,
      },
      select: optionSelect,
    });
    await audit(db, access, client, {
      action: AuditAction.OPTION_CREATED,
      entityType: "option",
      entityId: row.id,
      metadata: { optionGroupId: groupId, additionalPrice: money(row.additionalPrice) },
    });
    return optionDto(row);
  });
  await invalidateMenu(access.storeId);
  return result;
}

export async function updateOption(
  access: StoreAccess,
  groupId: string,
  optionId: string,
  input: UpdateOptionInput,
  client: ClientInfo,
): Promise<ProductOptionDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    const current = await findOption(db, access.storeId, groupId, optionId);
    const row = await db.productOption.update({ where: { id: optionId }, data: input, select: optionSelect });
    const priceChanged = input.additionalPrice !== undefined && !current.additionalPrice.equals(row.additionalPrice);
    await audit(db, access, client, {
      action: AuditAction.OPTION_UPDATED,
      entityType: "option",
      entityId: optionId,
      metadata: {
        optionGroupId: groupId,
        fields: changedFields(input),
        ...(priceChanged ? { additionalPrice: { from: money(current.additionalPrice), to: money(row.additionalPrice) } } : {}),
      },
    });
    return optionDto(row);
  });
  await invalidateMenu(access.storeId);
  return result;
}

/** Esgotar/reativar uma opção (equipe operacional: catalog.availability.update). */
export async function setOptionAvailability(
  access: StoreAccess,
  groupId: string,
  optionId: string,
  isAvailable: boolean,
  client: ClientInfo,
): Promise<ProductOptionDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    const current = await findOption(db, access.storeId, groupId, optionId);
    const row = await db.productOption.update({ where: { id: optionId }, data: { isAvailable }, select: optionSelect });
    await audit(db, access, client, {
      action: AuditAction.OPTION_AVAILABILITY_CHANGED,
      entityType: "option",
      entityId: optionId,
      metadata: { optionGroupId: groupId, isAvailable: { from: current.isAvailable, to: isAvailable } },
    });
    return optionDto(row);
  });
  await invalidateMenu(access.storeId);
  return result;
}

export async function deleteOption(access: StoreAccess, groupId: string, optionId: string, client: ClientInfo): Promise<void> {
  await withTenant(access.tenantId, async (db) => {
    await findOption(db, access.storeId, groupId, optionId);
    await db.productOption.update({ where: { id: optionId }, data: { deletedAt: new Date(), isAvailable: false } });
    await audit(db, access, client, {
      action: AuditAction.OPTION_DELETED,
      entityType: "option",
      entityId: optionId,
      metadata: { optionGroupId: groupId },
    });
  });
  await invalidateMenu(access.storeId);
}

export async function reorderOptions(access: StoreAccess, groupId: string, optionIds: string[]): Promise<OptionGroupDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    await findGroup(db, access.storeId, groupId);
    const current = await db.productOption.findMany({
      where: { storeId: access.storeId, optionGroupId: groupId, deletedAt: null },
      select: { id: true },
    });
    assertSameSet(optionIds, current.map((row) => row.id));
    await applyOrder(db, "product_options", access.storeId, optionIds);
    return loadGroup(db, access.storeId, groupId);
  });
  await invalidateMenu(access.storeId);
  return result;
}
