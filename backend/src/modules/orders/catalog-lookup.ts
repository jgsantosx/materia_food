import type { TenantDb } from "@/shared/database/tenant-context";
import { thumbnailUrl } from "@/modules/media/media.service";

import type { PricingGroup, PricingProduct } from "./pricing";

/**
 * Lê do banco o catálogo ATUAL dos produtos/adicionais de um carrinho, no
 * formato das funções puras de pricing.ts. Consultas sequenciais (mesma
 * transação), sempre filtradas pela loja: um ID de outra loja simplesmente
 * não é encontrado.
 */

export interface CatalogLookup {
  /** Só produtos não excluídos (excluído = indisponível). */
  pricing: Map<string, PricingProduct>;
  /** Nomes para exibir linhas inválidas (inclui excluídos). */
  productNames: Map<string, string>;
  optionNames: Map<string, { name: string; groupName: string }>;
  thumbnails: Map<string, string>;
}

export async function lookupCatalog(
  db: TenantDb,
  storeId: string,
  productIds: readonly string[],
  optionIds: readonly string[],
): Promise<CatalogLookup> {
  const lookup: CatalogLookup = { pricing: new Map(), productNames: new Map(), optionNames: new Map(), thumbnails: new Map() };
  const uniqueProducts = [...new Set(productIds)];
  if (uniqueProducts.length === 0) return lookup;

  const products = await db.product.findMany({
    where: { storeId, id: { in: uniqueProducts } },
    select: {
      id: true,
      categoryId: true,
      name: true,
      sku: true,
      price: true,
      promotionalPrice: true,
      isAvailable: true,
      trackStock: true,
      stockQuantity: true,
      deletedAt: true,
    },
  });
  const categories = await db.category.findMany({
    where: { storeId, id: { in: [...new Set(products.map((product) => product.categoryId))] } },
    select: { id: true, name: true, isActive: true, deletedAt: true },
  });
  const images = await db.productImage.findMany({
    where: { storeId, productId: { in: uniqueProducts } },
    select: { productId: true, url: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const links = await db.productOptionGroup.findMany({
    where: { storeId, productId: { in: uniqueProducts }, optionGroup: { deletedAt: null, isActive: true } },
    select: { productId: true, optionGroupId: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const groupIds = [...new Set(links.map((link) => link.optionGroupId))];
  const groups = groupIds.length
    ? await db.optionGroup.findMany({
        where: { storeId, id: { in: groupIds } },
        select: { id: true, name: true, minSelections: true, maxSelections: true },
      })
    : [];
  const options = groupIds.length
    ? await db.productOption.findMany({
        where: { storeId, optionGroupId: { in: groupIds }, deletedAt: null },
        select: { id: true, optionGroupId: true, name: true, additionalPrice: true, maxQuantity: true, isAvailable: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      })
    : [];
  // Nomes de adicionais que já não valem (excluídos ou de grupo desvinculado), só para exibição.
  const knownOptionIds = new Set(options.map((option) => option.id));
  const missingOptionIds = [...new Set(optionIds)].filter((id) => !knownOptionIds.has(id));
  const orphanOptions = missingOptionIds.length
    ? await db.productOption.findMany({
        where: { storeId, id: { in: missingOptionIds } },
        select: { id: true, name: true, optionGroup: { select: { name: true } } },
      })
    : [];

  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const pricingGroups = new Map<string, PricingGroup>();
  for (const group of groups) {
    pricingGroups.set(group.id, { id: group.id, name: group.name, minSelections: group.minSelections, maxSelections: group.maxSelections, options: [] });
  }
  for (const option of options) {
    pricingGroups.get(option.optionGroupId)?.options.push({
      id: option.id,
      name: option.name,
      additionalPrice: option.additionalPrice,
      maxQuantity: option.maxQuantity,
      isAvailable: option.isAvailable,
    });
    lookup.optionNames.set(option.id, { name: option.name, groupName: groupById.get(option.optionGroupId)?.name ?? "" });
  }
  for (const option of orphanOptions) lookup.optionNames.set(option.id, { name: option.name, groupName: option.optionGroup.name });

  for (const image of images) {
    if (!lookup.thumbnails.has(image.productId)) lookup.thumbnails.set(image.productId, thumbnailUrl(image.url) ?? image.url);
  }

  for (const product of products) {
    lookup.productNames.set(product.id, product.name);
    if (product.deletedAt) continue;
    const category = categoryById.get(product.categoryId);
    lookup.pricing.set(product.id, {
      id: product.id,
      name: product.name,
      sku: product.sku,
      categoryId: product.categoryId,
      categoryName: category?.name ?? "",
      categoryActive: Boolean(category && category.isActive && !category.deletedAt),
      price: product.price,
      promotionalPrice: product.promotionalPrice,
      isAvailable: product.isAvailable,
      trackStock: product.trackStock,
      stockQuantity: product.stockQuantity,
      groups: links
        .filter((link) => link.productId === product.id)
        .map((link) => pricingGroups.get(link.optionGroupId))
        .filter((group): group is PricingGroup => group !== undefined),
    });
  }
  return lookup;
}
