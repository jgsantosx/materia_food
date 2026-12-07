import { Prisma } from "@/generated/prisma/client";
import type { StoreAccess } from "@/modules/access/access.service";
import { logger } from "@/lib/logger";
import type { TenantDb } from "@/shared/database/tenant-context";
import { BusinessRuleError } from "@/shared/errors";
import { cacheBumpVersion, cacheVersion } from "@/shared/cache/cache";
import type { ClientInfo } from "@/shared/security/client-info";

/** Utilidades comuns aos módulos de catálogo (categorias, produtos, adicionais). */

/** Limites por loja: protegem o banco, o disco e o tamanho do cardápio público. */
export const CATALOG_LIMITS = {
  categoriesPerStore: 200,
  productsPerStore: 5_000,
  optionGroupsPerStore: 500,
  optionsPerGroup: 100,
  optionGroupsPerProduct: 30,
  imagesPerProduct: 10,
} as const;

/** Uploads de imagem por loja por hora (protege CPU e disco). */
export const UPLOADS_PER_STORE = { name: "upload:store", limit: 200, windowSeconds: 60 * 60 } as const;

export const CATALOG_LIMIT_REACHED = "CATALOG_LIMIT_REACHED";
export const ORDER_MISMATCH = "ORDER_MISMATCH";

export function assertBelowLimit(current: number, limit: number, what: string): void {
  if (current >= limit) {
    throw new BusinessRuleError(CATALOG_LIMIT_REACHED, `Limite atingido: no máximo ${limit} ${what}.`, { limit });
  }
}

export function money(value: Prisma.Decimal): string;
export function money(value: Prisma.Decimal | null): string | null;
export function money(value: Prisma.Decimal | null): string | null {
  return value === null ? null : value.toFixed(2);
}

/** Quem fez a alteração, para auditoria. */
export function actorOf(access: StoreAccess, client: ClientInfo) {
  return { actorUserId: access.userId, ipAddress: client.ipAddress };
}

/** Campos alterados (somente nomes) para a metadata da auditoria. */
export function changedFields(input: object): string[] {
  return Object.keys(input).sort();
}

// -----------------------------------------------------------------------------
// Ordenação: a lista enviada precisa ser EXATAMENTE o conjunto atual de itens.
// -----------------------------------------------------------------------------

type OrderedTable = "categories" | "products" | "option_groups" | "product_options" | "product_images";

export function assertSameSet(requested: readonly string[], current: readonly string[]): void {
  const currentSet = new Set(current);
  const requestedSet = new Set(requested);
  const missing = current.filter((id) => !requestedSet.has(id));
  const unknown = requested.filter((id) => !currentSet.has(id));
  if (missing.length || unknown.length || requestedSet.size !== requested.length) {
    throw new BusinessRuleError(ORDER_MISMATCH, "Envie todos os itens atuais, uma única vez, na nova ordem.", {
      missing,
      unknown,
    });
  }
}

/** Grava position = índice na lista, numa única instrução (o RLS também se aplica). */
export async function applyOrder(db: TenantDb, table: OrderedTable, storeId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.$executeRaw`
    UPDATE ${Prisma.raw(`"${table}"`)} AS t
       SET position = v.ord - 1
      FROM unnest(${[...ids]}::uuid[]) WITH ORDINALITY AS v(id, ord)
     WHERE t.id = v.id AND t.store_id = ${storeId}::uuid`;
}

// -----------------------------------------------------------------------------
// Cache do cardápio público
// -----------------------------------------------------------------------------

export const MENU_CACHE_TTL_SECONDS = 300;

function menuVersionKey(storeId: string): string {
  return `fc:menu:ver:${storeId}`;
}

/** Chave do cardápio na versão atual; null = cache indisponível. */
export async function currentMenuCacheKey(storeId: string): Promise<string | null> {
  const version = await cacheVersion(menuVersionKey(storeId));
  return version === null ? null : `fc:menu:v1:${storeId}:${version}`;
}

/** Invalida o cardápio público da loja. Chamar DEPOIS do commit; nunca lança. */
export async function invalidateMenu(storeId: string): Promise<void> {
  try {
    await cacheBumpVersion(menuVersionKey(storeId));
  } catch (error) {
    logger.warn("catalog.cache_invalidation_failed", { error });
  }
}
