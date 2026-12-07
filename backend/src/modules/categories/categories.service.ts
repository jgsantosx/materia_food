import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import {
  actorOf,
  applyOrder,
  assertBelowLimit,
  assertSameSet,
  CATALOG_LIMITS,
  changedFields,
  invalidateMenu,
  UPLOADS_PER_STORE,
} from "@/modules/catalog/catalog-shared";
import { IMAGE_PRESETS } from "@/modules/media/image-processing";
import { deleteImageFiles, saveImage, thumbnailUrl } from "@/modules/media/media.service";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";

import type { CreateCategoryInput, UpdateCategoryInput } from "./categories.schemas";

/**
 * Categorias do cardápio de UMA loja. Toda operação roda em withTenant (RLS) e
 * filtra por storeId da loja já autorizada (StoreAccess) — nunca por IDs do corpo.
 * Exclusão é lógica; uma categoria só pode ser excluída vazia.
 */

export const CATEGORY_NOT_EMPTY = "CATEGORY_NOT_EMPTY";

const categorySelect = {
  id: true,
  storeId: true,
  name: true,
  description: true,
  imageUrl: true,
  position: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type CategoryRow = { id: string; storeId: string; name: string; description: string | null; imageUrl: string | null; position: number; isActive: boolean; createdAt: Date; updatedAt: Date };

function categoryDto(row: CategoryRow, productsCount: number) {
  return {
    id: row.id,
    storeId: row.storeId,
    name: row.name,
    description: row.description,
    imageUrl: row.imageUrl,
    thumbnailUrl: thumbnailUrl(row.imageUrl),
    position: row.position,
    isActive: row.isActive,
    productsCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type CategoryDto = ReturnType<typeof categoryDto>;

function notFound(): NotFoundError {
  return new NotFoundError("Categoria não encontrada.");
}

/** Busca a categoria ativa (não excluída) DA LOJA; 404 se for de outra loja. */
export async function findCategory(db: TenantDb, storeId: string, categoryId: string): Promise<CategoryRow> {
  const row = await db.category.findFirst({ where: { id: categoryId, storeId, deletedAt: null }, select: categorySelect });
  if (!row) throw notFound();
  return row;
}

async function countProducts(db: TenantDb, storeId: string, categoryIds: string[]): Promise<Map<string, number>> {
  const groups = await db.product.groupBy({
    by: ["categoryId"],
    where: { storeId, deletedAt: null, categoryId: { in: categoryIds } },
    _count: { _all: true },
  });
  return new Map(groups.map((group) => [group.categoryId, group._count._all]));
}

async function toDto(db: TenantDb, row: CategoryRow): Promise<CategoryDto> {
  const counts = await countProducts(db, row.storeId, [row.id]);
  return categoryDto(row, counts.get(row.id) ?? 0);
}

async function listRows(db: TenantDb, storeId: string): Promise<CategoryDto[]> {
  const rows = await db.category.findMany({
    where: { storeId, deletedAt: null },
    select: categorySelect,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const counts = await countProducts(db, storeId, rows.map((row) => row.id));
  return rows.map((row) => categoryDto(row, counts.get(row.id) ?? 0));
}

/** Lista completa, na ordem do cardápio (no máximo CATALOG_LIMITS.categoriesPerStore). */
export function listCategories(access: StoreAccess): Promise<CategoryDto[]> {
  return withTenant(access.tenantId, (db) => listRows(db, access.storeId));
}

export function getCategory(access: StoreAccess, categoryId: string): Promise<CategoryDto> {
  return withTenant(access.tenantId, async (db) => toDto(db, await findCategory(db, access.storeId, categoryId)));
}

export async function createCategory(access: StoreAccess, input: CreateCategoryInput, client: ClientInfo): Promise<CategoryDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    const count = await db.category.count({ where: { storeId: access.storeId, deletedAt: null } });
    assertBelowLimit(count, CATALOG_LIMITS.categoriesPerStore, "categorias por loja");
    const last = await db.category.aggregate({ where: { storeId: access.storeId, deletedAt: null }, _max: { position: true } });

    const row = await db.category.create({
      data: {
        tenantId: access.tenantId,
        storeId: access.storeId,
        name: input.name,
        description: input.description ?? null,
        isActive: input.isActive ?? true,
        position: (last._max.position ?? -1) + 1,
      },
      select: categorySelect,
    });
    await auditTenant(db, access.tenantId, {
      ...actorOf(access, client),
      action: AuditAction.CATEGORY_CREATED,
      entityType: "category",
      entityId: row.id,
      metadata: { storeId: access.storeId },
    });
    return categoryDto(row, 0);
  });
  await invalidateMenu(access.storeId);
  return result;
}

export async function updateCategory(
  access: StoreAccess,
  categoryId: string,
  input: UpdateCategoryInput,
  client: ClientInfo,
): Promise<CategoryDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    await findCategory(db, access.storeId, categoryId);
    const row = await db.category.update({ where: { id: categoryId }, data: input, select: categorySelect });
    await auditTenant(db, access.tenantId, {
      ...actorOf(access, client),
      action: AuditAction.CATEGORY_UPDATED,
      entityType: "category",
      entityId: categoryId,
      metadata: { storeId: access.storeId, fields: changedFields(input) },
    });
    return toDto(db, row);
  });
  await invalidateMenu(access.storeId);
  return result;
}

export async function deleteCategory(access: StoreAccess, categoryId: string, client: ClientInfo): Promise<void> {
  const imageUrl = await withTenant(access.tenantId, async (db) => {
    const category = await findCategory(db, access.storeId, categoryId);
    const products = await db.product.count({ where: { storeId: access.storeId, categoryId, deletedAt: null } });
    if (products > 0) {
      throw new AppError(409, CATEGORY_NOT_EMPTY, "Mova ou exclua os produtos desta categoria antes de excluí-la.", {
        details: { productsCount: products },
      });
    }
    await db.category.update({ where: { id: categoryId }, data: { deletedAt: new Date(), imageUrl: null, isActive: false } });
    await auditTenant(db, access.tenantId, {
      ...actorOf(access, client),
      action: AuditAction.CATEGORY_DELETED,
      entityType: "category",
      entityId: categoryId,
      metadata: { storeId: access.storeId },
    });
    return category.imageUrl;
  });
  await deleteImageFiles(imageUrl);
  await invalidateMenu(access.storeId);
}

export async function reorderCategories(access: StoreAccess, categoryIds: string[]): Promise<CategoryDto[]> {
  const result = await withTenant(access.tenantId, async (db) => {
    const current = await db.category.findMany({ where: { storeId: access.storeId, deletedAt: null }, select: { id: true } });
    assertSameSet(categoryIds, current.map((row) => row.id));
    await applyOrder(db, "categories", access.storeId, categoryIds);
    return listRows(db, access.storeId);
  });
  await invalidateMenu(access.storeId);
  return result;
}

/** Troca a imagem: processa e grava o arquivo ANTES da transação; apaga o antigo só depois do commit. */
export async function setCategoryImage(access: StoreAccess, categoryId: string, file: Buffer, client: ClientInfo): Promise<CategoryDto> {
  // Confere a categoria antes de gastar CPU processando a imagem.
  await enforceRateLimit(UPLOADS_PER_STORE, access.storeId, "Limite de envio de imagens por hora atingido para esta loja.");
  await withTenant(access.tenantId, (db) => findCategory(db, access.storeId, categoryId));
  const image = await saveImage(access.storeId, "categories", file, IMAGE_PRESETS.category);

  let previous: string | null = null;
  let result: CategoryDto;
  try {
    result = await withTenant(access.tenantId, async (db) => {
      const category = await findCategory(db, access.storeId, categoryId);
      previous = category.imageUrl;
      const row = await db.category.update({ where: { id: categoryId }, data: { imageUrl: image.url }, select: categorySelect });
      await auditTenant(db, access.tenantId, {
        ...actorOf(access, client),
        action: AuditAction.CATEGORY_UPDATED,
        entityType: "category",
        entityId: categoryId,
        metadata: { storeId: access.storeId, fields: ["imageUrl"] },
      });
      return toDto(db, row);
    });
  } catch (error) {
    await deleteImageFiles(image.url);
    throw error;
  }
  await deleteImageFiles(previous);
  await invalidateMenu(access.storeId);
  return result;
}

export async function removeCategoryImage(access: StoreAccess, categoryId: string, client: ClientInfo): Promise<CategoryDto> {
  let previous: string | null = null;
  const result = await withTenant(access.tenantId, async (db) => {
    const category = await findCategory(db, access.storeId, categoryId);
    previous = category.imageUrl;
    const row = await db.category.update({ where: { id: categoryId }, data: { imageUrl: null }, select: categorySelect });
    if (previous) {
      await auditTenant(db, access.tenantId, {
        ...actorOf(access, client),
        action: AuditAction.CATEGORY_UPDATED,
        entityType: "category",
        entityId: categoryId,
        metadata: { storeId: access.storeId, fields: ["imageUrl"] },
      });
    }
    return toDto(db, row);
  });
  await deleteImageFiles(previous);
  await invalidateMenu(access.storeId);
  return result;
}
