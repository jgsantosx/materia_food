import type { Prisma } from "@/generated/prisma/client";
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
  money,
  UPLOADS_PER_STORE,
} from "@/modules/catalog/catalog-shared";
import { IMAGE_PRESETS } from "@/modules/media/image-processing";
import { deleteImageFiles, saveImage, thumbnailUrl } from "@/modules/media/media.service";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, BusinessRuleError, getUniqueViolation, NotFoundError, ValidationError } from "@/shared/errors";
import { buildPageMeta, toOrderBy, toSkipTake, type PageMeta } from "@/shared/http/pagination";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";

import {
  productRuleIssues,
  type CreateProductInput,
  type ListProductsQuery,
  type ProductAvailabilityInput,
  type UpdateProductInput,
} from "./products.schemas";

/**
 * Produtos de UMA loja (escopo vindo do StoreAccess). Preços entram como string
 * decimal e são gravados como DECIMAL; nenhum cálculo usa float. A categoria e os
 * grupos de adicionais referenciados no corpo são conferidos contra a loja (e as
 * FKs compostas do banco recusam qualquer referência a outra loja).
 */

export const SKU_TAKEN = "SKU_TAKEN";
export const CATEGORY_NOT_IN_STORE = "CATEGORY_NOT_IN_STORE";
export const OPTION_GROUP_NOT_IN_STORE = "OPTION_GROUP_NOT_IN_STORE";
export const STOCK_NOT_TRACKED = "STOCK_NOT_TRACKED";

const productSelect = {
  id: true,
  storeId: true,
  categoryId: true,
  name: true,
  description: true,
  price: true,
  promotionalPrice: true,
  sku: true,
  isAvailable: true,
  isFeatured: true,
  isBestSeller: true,
  preparationTimeMinutes: true,
  trackStock: true,
  stockQuantity: true,
  position: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

const imageSelect = { id: true, productId: true, url: true, altText: true, position: true } as const;
type ImageRow = Prisma.ProductImageGetPayload<{ select: typeof imageSelect }>;

interface GroupSummary {
  id: string;
  name: string;
  minSelections: number;
  maxSelections: number;
  isActive: boolean;
}

function imageDto(row: ImageRow) {
  return {
    id: row.id,
    url: row.url,
    thumbnailUrl: thumbnailUrl(row.url) ?? row.url,
    altText: row.altText,
    position: row.position,
  };
}

function productDto(row: ProductRow, images: ImageRow[], groups: GroupSummary[]) {
  return {
    id: row.id,
    storeId: row.storeId,
    categoryId: row.categoryId,
    name: row.name,
    description: row.description,
    price: money(row.price),
    promotionalPrice: money(row.promotionalPrice),
    sku: row.sku,
    isAvailable: row.isAvailable,
    inStock: !row.trackStock || (row.stockQuantity ?? 0) > 0,
    isFeatured: row.isFeatured,
    isBestSeller: row.isBestSeller,
    preparationTimeMinutes: row.preparationTimeMinutes,
    trackStock: row.trackStock,
    stockQuantity: row.stockQuantity,
    position: row.position,
    images: images.map(imageDto),
    optionGroups: groups,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type ProductDto = ReturnType<typeof productDto>;
export type ProductImageDto = ReturnType<typeof imageDto>;

// -----------------------------------------------------------------------------
// Leitura
// -----------------------------------------------------------------------------

/** Produto não excluído DA LOJA; 404 se for de outra loja ou não existir. */
export async function findProduct(db: TenantDb, storeId: string, productId: string): Promise<ProductRow> {
  const row = await db.product.findFirst({ where: { id: productId, storeId, deletedAt: null }, select: productSelect });
  if (!row) throw new NotFoundError("Produto não encontrado.");
  return row;
}

/** Monta os DTOs carregando imagens e grupos em consultas sequenciais (mesma conexão da transação). */
async function hydrate(db: TenantDb, storeId: string, rows: ProductRow[]): Promise<ProductDto[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const images = await db.productImage.findMany({
    where: { storeId, productId: { in: ids } },
    select: imageSelect,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const links = await db.productOptionGroup.findMany({
    where: { storeId, productId: { in: ids }, optionGroup: { deletedAt: null } },
    select: {
      productId: true,
      optionGroup: { select: { id: true, name: true, minSelections: true, maxSelections: true, isActive: true } },
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });

  const imagesByProduct = new Map<string, ImageRow[]>();
  for (const image of images) imagesByProduct.set(image.productId, [...(imagesByProduct.get(image.productId) ?? []), image]);
  const groupsByProduct = new Map<string, GroupSummary[]>();
  for (const link of links) {
    groupsByProduct.set(link.productId, [...(groupsByProduct.get(link.productId) ?? []), link.optionGroup]);
  }
  return rows.map((row) => productDto(row, imagesByProduct.get(row.id) ?? [], groupsByProduct.get(row.id) ?? []));
}

async function loadProduct(db: TenantDb, storeId: string, productId: string): Promise<ProductDto> {
  const [dto] = await hydrate(db, storeId, [await findProduct(db, storeId, productId)]);
  return dto as ProductDto;
}

export function getProduct(access: StoreAccess, productId: string): Promise<ProductDto> {
  return withTenant(access.tenantId, (db) => loadProduct(db, access.storeId, productId));
}

export function listProducts(access: StoreAccess, query: ListProductsQuery): Promise<{ items: ProductDto[]; meta: PageMeta }> {
  const where: Prisma.ProductWhereInput = {
    storeId: access.storeId,
    deletedAt: null,
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.isAvailable !== undefined ? { isAvailable: query.isAvailable } : {}),
    ...(query.isFeatured !== undefined ? { isFeatured: query.isFeatured } : {}),
    ...(query.q
      ? { OR: [{ name: { contains: query.q, mode: "insensitive" } }, { sku: { equals: query.q, mode: "insensitive" } }] }
      : {}),
  };
  // "position" = ordem do cardápio (categoria, depois produto dentro dela).
  const orderBy = query.sort.flatMap((sort): Prisma.ProductOrderByWithRelationInput[] =>
    sort.field === "position"
      ? [{ category: { position: sort.direction } }, { position: sort.direction }]
      : toOrderBy([sort]),
  );

  return withTenant(access.tenantId, async (db) => {
    const total = await db.product.count({ where });
    const rows = await db.product.findMany({
      where,
      select: productSelect,
      orderBy: [...orderBy, { id: "asc" }],
      ...toSkipTake(query),
    });
    return { items: await hydrate(db, access.storeId, rows), meta: buildPageMeta(total, query) };
  });
}

// -----------------------------------------------------------------------------
// Escrita
// -----------------------------------------------------------------------------

async function assertCategoryInStore(db: TenantDb, storeId: string, categoryId: string): Promise<void> {
  const category = await db.category.findFirst({ where: { id: categoryId, storeId, deletedAt: null }, select: { id: true } });
  if (!category) {
    throw new BusinessRuleError(CATEGORY_NOT_IN_STORE, "A categoria informada não existe nesta loja.", {
      field: "categoryId",
    });
  }
}

async function nextPositionInCategory(db: TenantDb, storeId: string, categoryId: string): Promise<number> {
  const last = await db.product.aggregate({ where: { storeId, categoryId, deletedAt: null }, _max: { position: true } });
  return (last._max.position ?? -1) + 1;
}

function rethrowProductConflict(error: unknown): never {
  const violation = getUniqueViolation(error);
  if (violation?.constraint === "products_store_id_sku_key" || violation?.fields?.includes("sku")) {
    throw new AppError(409, SKU_TAKEN, "Já existe um produto com este SKU nesta loja.", {
      details: [{ location: "body", path: "sku", message: "SKU em uso" }],
    });
  }
  throw error;
}

export async function createProduct(access: StoreAccess, input: CreateProductInput, client: ClientInfo): Promise<ProductDto> {
  let result: ProductDto;
  try {
    result = await withTenant(access.tenantId, async (db) => {
      const count = await db.product.count({ where: { storeId: access.storeId, deletedAt: null } });
      assertBelowLimit(count, CATALOG_LIMITS.productsPerStore, "produtos por loja");
      await assertCategoryInStore(db, access.storeId, input.categoryId);

      const trackStock = input.trackStock ?? false;
      const row = await db.product.create({
        data: {
          tenantId: access.tenantId,
          storeId: access.storeId,
          categoryId: input.categoryId,
          name: input.name,
          description: input.description ?? null,
          price: input.price,
          promotionalPrice: input.promotionalPrice ?? null,
          sku: input.sku ?? null,
          isAvailable: input.isAvailable ?? true,
          isFeatured: input.isFeatured ?? false,
          isBestSeller: input.isBestSeller ?? false,
          preparationTimeMinutes: input.preparationTimeMinutes ?? null,
          trackStock,
          stockQuantity: input.stockQuantity ?? null,
          position: await nextPositionInCategory(db, access.storeId, input.categoryId),
        },
        select: productSelect,
      });
      await auditTenant(db, access.tenantId, {
        ...actorOf(access, client),
        action: AuditAction.PRODUCT_CREATED,
        entityType: "product",
        entityId: row.id,
        metadata: { storeId: access.storeId, price: money(row.price), promotionalPrice: money(row.promotionalPrice) },
      });
      return productDto(row, [], []);
    });
  } catch (error) {
    rethrowProductConflict(error);
  }
  await invalidateMenu(access.storeId);
  return result;
}

export async function updateProduct(
  access: StoreAccess,
  productId: string,
  input: UpdateProductInput,
  client: ClientInfo,
): Promise<ProductDto> {
  let result: ProductDto;
  try {
    result = await withTenant(access.tenantId, async (db) => {
      const current = await findProduct(db, access.storeId, productId);

      // Regras entre campos sobre o estado FINAL (edição parcial).
      const issues = productRuleIssues({
        price: input.price ?? money(current.price),
        promotionalPrice: input.promotionalPrice !== undefined ? input.promotionalPrice : money(current.promotionalPrice),
        trackStock: input.trackStock ?? current.trackStock,
        stockQuantity: input.stockQuantity !== undefined ? input.stockQuantity : current.stockQuantity,
      });
      if (issues.length) {
        throw new ValidationError("Dados inválidos.", issues.map((issue) => ({ location: "body" as const, ...issue })));
      }

      const data: Prisma.ProductUncheckedUpdateInput = { ...input };
      if (input.categoryId && input.categoryId !== current.categoryId) {
        await assertCategoryInStore(db, access.storeId, input.categoryId);
        data.position = await nextPositionInCategory(db, access.storeId, input.categoryId);
      }
      const row = await db.product.update({ where: { id: productId }, data, select: productSelect });

      const priceChanged =
        (input.price !== undefined && !current.price.equals(row.price)) ||
        (input.promotionalPrice !== undefined && money(current.promotionalPrice) !== money(row.promotionalPrice));
      await auditTenant(db, access.tenantId, {
        ...actorOf(access, client),
        action: AuditAction.PRODUCT_UPDATED,
        entityType: "product",
        entityId: productId,
        metadata: {
          storeId: access.storeId,
          fields: changedFields(input),
          ...(priceChanged
            ? {
                price: { from: money(current.price), to: money(row.price) },
                promotionalPrice: { from: money(current.promotionalPrice), to: money(row.promotionalPrice) },
              }
            : {}),
        },
      });
      return loadProduct(db, access.storeId, productId);
    });
  } catch (error) {
    rethrowProductConflict(error);
  }
  await invalidateMenu(access.storeId);
  return result;
}

/** Exclusão lógica: some do painel e do cardápio; pedidos antigos mantêm o snapshot. Libera o SKU. */
export async function deleteProduct(access: StoreAccess, productId: string, client: ClientInfo): Promise<void> {
  const imageUrls = await withTenant(access.tenantId, async (db) => {
    await findProduct(db, access.storeId, productId);
    const images = await db.productImage.findMany({ where: { storeId: access.storeId, productId }, select: { url: true } });
    await db.productImage.deleteMany({ where: { storeId: access.storeId, productId } });
    await db.productOptionGroup.deleteMany({ where: { storeId: access.storeId, productId } });
    await db.product.update({
      where: { id: productId },
      data: { deletedAt: new Date(), sku: null, isAvailable: false, isFeatured: false },
    });
    await auditTenant(db, access.tenantId, {
      ...actorOf(access, client),
      action: AuditAction.PRODUCT_DELETED,
      entityType: "product",
      entityId: productId,
      metadata: { storeId: access.storeId },
    });
    return images.map((image) => image.url);
  });
  for (const url of imageUrls) await deleteImageFiles(url);
  await invalidateMenu(access.storeId);
}

/** Esgotar/reativar e ajustar estoque — usado pela operação (cozinha, atendimento). */
export async function setProductAvailability(
  access: StoreAccess,
  productId: string,
  input: ProductAvailabilityInput,
  client: ClientInfo,
): Promise<ProductDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    const current = await findProduct(db, access.storeId, productId);
    if (input.stockQuantity !== undefined && !current.trackStock) {
      throw new BusinessRuleError(STOCK_NOT_TRACKED, "Este produto não controla estoque. Ative o controle na edição do produto.");
    }
    await db.product.update({ where: { id: productId }, data: input });
    await auditTenant(db, access.tenantId, {
      ...actorOf(access, client),
      action: AuditAction.PRODUCT_AVAILABILITY_CHANGED,
      entityType: "product",
      entityId: productId,
      metadata: {
        storeId: access.storeId,
        ...(input.isAvailable !== undefined ? { isAvailable: { from: current.isAvailable, to: input.isAvailable } } : {}),
        ...(input.stockQuantity !== undefined ? { stockQuantity: { from: current.stockQuantity, to: input.stockQuantity } } : {}),
      },
    });
    return loadProduct(db, access.storeId, productId);
  });
  await invalidateMenu(access.storeId);
  return result;
}

export async function reorderProducts(access: StoreAccess, categoryId: string, productIds: string[]): Promise<ProductDto[]> {
  const result = await withTenant(access.tenantId, async (db) => {
    const category = await db.category.findFirst({
      where: { id: categoryId, storeId: access.storeId, deletedAt: null },
      select: { id: true },
    });
    if (!category) throw new NotFoundError("Categoria não encontrada.");
    const current = await db.product.findMany({
      where: { storeId: access.storeId, categoryId, deletedAt: null },
      select: { id: true },
    });
    assertSameSet(productIds, current.map((row) => row.id));
    await applyOrder(db, "products", access.storeId, productIds);
    const rows = await db.product.findMany({
      where: { storeId: access.storeId, categoryId, deletedAt: null },
      select: productSelect,
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
    return hydrate(db, access.storeId, rows);
  });
  await invalidateMenu(access.storeId);
  return result;
}

/** Define QUAIS grupos de adicionais o produto usa e em que ordem (substitui a lista). */
export async function setProductOptionGroups(
  access: StoreAccess,
  productId: string,
  optionGroupIds: string[],
  client: ClientInfo,
): Promise<ProductDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    await findProduct(db, access.storeId, productId);
    const groups = await db.optionGroup.findMany({
      where: { storeId: access.storeId, deletedAt: null, id: { in: optionGroupIds } },
      select: { id: true },
    });
    const found = new Set(groups.map((group) => group.id));
    const unknown = optionGroupIds.filter((id) => !found.has(id));
    if (unknown.length) {
      throw new BusinessRuleError(OPTION_GROUP_NOT_IN_STORE, "Há grupos de adicionais que não existem nesta loja.", { unknown });
    }

    await db.productOptionGroup.deleteMany({ where: { storeId: access.storeId, productId } });
    if (optionGroupIds.length) {
      await db.productOptionGroup.createMany({
        data: optionGroupIds.map((optionGroupId, position) => ({
          tenantId: access.tenantId,
          storeId: access.storeId,
          productId,
          optionGroupId,
          position,
        })),
      });
    }
    await auditTenant(db, access.tenantId, {
      ...actorOf(access, client),
      action: AuditAction.PRODUCT_UPDATED,
      entityType: "product",
      entityId: productId,
      metadata: { storeId: access.storeId, fields: ["optionGroups"], optionGroupIds },
    });
    return loadProduct(db, access.storeId, productId);
  });
  await invalidateMenu(access.storeId);
  return result;
}

// -----------------------------------------------------------------------------
// Imagens
// -----------------------------------------------------------------------------

async function findImage(db: TenantDb, storeId: string, productId: string, imageId: string): Promise<ImageRow> {
  const image = await db.productImage.findFirst({ where: { id: imageId, storeId, productId }, select: imageSelect });
  if (!image) throw new NotFoundError("Imagem não encontrada.");
  return image;
}

async function auditImages(db: TenantDb, access: StoreAccess, productId: string, client: ClientInfo) {
  await auditTenant(db, access.tenantId, {
    ...actorOf(access, client),
    action: AuditAction.PRODUCT_UPDATED,
    entityType: "product",
    entityId: productId,
    metadata: { storeId: access.storeId, fields: ["images"] },
  });
}

/** Processa e grava a imagem FORA da transação; se a transação falhar, os arquivos novos são apagados. */
export async function addProductImage(
  access: StoreAccess,
  productId: string,
  file: Buffer,
  altText: string | null,
  client: ClientInfo,
): Promise<ProductImageDto> {
  await enforceRateLimit(UPLOADS_PER_STORE, access.storeId, "Limite de envio de imagens por hora atingido para esta loja.");
  const countImages = (db: TenantDb) => db.productImage.count({ where: { storeId: access.storeId, productId } });
  await withTenant(access.tenantId, async (db) => {
    await findProduct(db, access.storeId, productId);
    assertBelowLimit(await countImages(db), CATALOG_LIMITS.imagesPerProduct, "imagens por produto");
  });

  const stored = await saveImage(access.storeId, "products", file, IMAGE_PRESETS.product);
  let result: ProductImageDto;
  try {
    result = await withTenant(access.tenantId, async (db) => {
      await findProduct(db, access.storeId, productId);
      assertBelowLimit(await countImages(db), CATALOG_LIMITS.imagesPerProduct, "imagens por produto");
      const last = await db.productImage.aggregate({ where: { storeId: access.storeId, productId }, _max: { position: true } });
      const image = await db.productImage.create({
        data: {
          tenantId: access.tenantId,
          storeId: access.storeId,
          productId,
          url: stored.url,
          altText,
          position: (last._max.position ?? -1) + 1,
        },
        select: imageSelect,
      });
      await auditImages(db, access, productId, client);
      return imageDto(image);
    });
  } catch (error) {
    await deleteImageFiles(stored.url);
    throw error;
  }
  await invalidateMenu(access.storeId);
  return result;
}

export async function updateProductImage(
  access: StoreAccess,
  productId: string,
  imageId: string,
  altText: string | null,
): Promise<ProductImageDto> {
  const result = await withTenant(access.tenantId, async (db) => {
    await findImage(db, access.storeId, productId, imageId);
    return imageDto(await db.productImage.update({ where: { id: imageId }, data: { altText }, select: imageSelect }));
  });
  await invalidateMenu(access.storeId);
  return result;
}

export async function deleteProductImage(access: StoreAccess, productId: string, imageId: string, client: ClientInfo): Promise<void> {
  const url = await withTenant(access.tenantId, async (db) => {
    const image = await findImage(db, access.storeId, productId, imageId);
    await db.productImage.delete({ where: { id: imageId } });
    await auditImages(db, access, productId, client);
    return image.url;
  });
  await deleteImageFiles(url);
  await invalidateMenu(access.storeId);
}

export async function reorderProductImages(access: StoreAccess, productId: string, imageIds: string[]): Promise<ProductImageDto[]> {
  const result = await withTenant(access.tenantId, async (db) => {
    await findProduct(db, access.storeId, productId);
    const current = await db.productImage.findMany({ where: { storeId: access.storeId, productId }, select: { id: true } });
    assertSameSet(imageIds, current.map((row) => row.id));
    await applyOrder(db, "product_images", access.storeId, imageIds);
    const images = await db.productImage.findMany({
      where: { storeId: access.storeId, productId },
      select: imageSelect,
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    });
    return images.map(imageDto);
  });
  await invalidateMenu(access.storeId);
  return result;
}
