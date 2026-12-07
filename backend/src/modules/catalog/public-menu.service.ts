import { createHash } from "node:crypto";

import type { TenantDb } from "@/shared/database/tenant-context";
import { withTenant } from "@/shared/database/tenant-context";
import { getPrisma } from "@/shared/database/prisma";
import { cacheGetJson, cacheSetJson } from "@/shared/cache/cache";
import { NotFoundError } from "@/shared/errors";
import { thumbnailUrl } from "@/modules/media/media.service";

import { IN_PERSON_PAYMENT_METHODS, isAcceptingOrders, notAcceptingMessage } from "@/modules/orders/public-store";
import { minutesToTime, storeScheduleNow, type StoreSchedule } from "@/modules/stores/opening-hours";
import { loadOpeningIntervals } from "@/modules/stores/store-schedule.service";
import { parseStoredTheme, resolveTheme, type ResolvedStoreTheme } from "@/modules/stores/store-theme";

import { isProductOrderable } from "./availability";
import { currentMenuCacheKey, MENU_CACHE_TTL_SECONDS, money } from "./catalog-shared";

/**
 * Cardápio público de uma loja, por slug (sem autenticação).
 *
 * Segurança e isolamento:
 *  • o tenant é DERIVADO do slug no servidor (stores não tem RLS; o restante
 *    da leitura roda em withTenant com o tenant da loja encontrada);
 *  • só lojas ACTIVE/PAUSED de empresas ACTIVE aparecem; DRAFT, DISABLED,
 *    excluídas ou de empresa suspensa → 404 (sem revelar que existem);
 *  • nunca expõe SKU, estoque, custos, posições internas ou itens excluídos.
 *
 * Cache: a situação da loja (status, pausa de pedidos) é lida a CADA requisição;
 * só o catálogo (categorias → produtos → adicionais) vai para o cache, com a
 * disponibilidade já calculada. Toda escrita no catálogo sobe a versão do cache.
 * O preço exibido aqui é informativo: o pedido (Fase 4) recalcula tudo no servidor.
 */

const PUBLIC_STORE_STATUSES = ["ACTIVE", "PAUSED"] as const;

export interface PublicOption {
  id: string;
  name: string;
  description: string | null;
  additionalPrice: string;
  maxQuantity: number;
  isAvailable: boolean;
}

export interface PublicOptionGroup {
  id: string;
  name: string;
  description: string | null;
  minSelections: number;
  maxSelections: number;
  isRequired: boolean;
  options: PublicOption[];
}

export interface PublicProduct {
  id: string;
  name: string;
  description: string | null;
  price: string;
  promotionalPrice: string | null;
  images: Array<{ url: string; thumbnailUrl: string; altText: string | null }>;
  /** Pode ser pedido agora (marcado disponível, com estoque e adicionais obrigatórios atendíveis). */
  isAvailable: boolean;
  isFeatured: boolean;
  isBestSeller: boolean;
  preparationTimeMinutes: number | null;
  optionGroups: PublicOptionGroup[];
}

export interface PublicCategory {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  products: PublicProduct[];
}

export interface PublicStore {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  address: {
    street: string | null;
    number: string | null;
    complement: string | null;
    district: string | null;
    city: string | null;
    state: string | null;
  };
  status: "ACTIVE" | "PAUSED";
  /** Loja ativa, com pedidos liberados pelo estabelecimento e dentro do horário de funcionamento. */
  isAcceptingOrders: boolean;
  /** Motivo para o cliente quando não aceita pedidos (ex.: "Abre amanhã às 11:00"). */
  closedMessage: string | null;
  /** Situação de horário agora, no fuso da loja. */
  schedule: StoreSchedule;
  /** Grade semanal para exibir ("seg 11:00–15:00"). */
  openingHours: Array<{ dayOfWeek: number; opensAt: string; closesAt: string }>;
  /** Tema validado no servidor (cores #RRGGBB); null = padrão institucional. */
  theme: ResolvedStoreTheme;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  minimumOrderAmount: string;
  defaultPreparationMinutes: number;
  deliveryFeeMode: "NEIGHBORHOOD" | "DISTANCE";
  /** Formas aceitas no checkout (Fase 4: presenciais). */
  acceptedPaymentMethods: string[];
  pickupInstructions: string | null;
}

export interface PublicMenu {
  store: PublicStore;
  categories: PublicCategory[];
}

const storeSelect = {
  id: true,
  tenantId: true,
  slug: true,
  name: true,
  description: true,
  logoUrl: true,
  bannerUrl: true,
  phone: true,
  whatsappNumber: true,
  addressStreet: true,
  addressNumber: true,
  addressComplement: true,
  addressDistrict: true,
  addressCity: true,
  addressState: true,
  status: true,
  timezone: true,
} as const;

/** Monta o catálogo público a partir do banco (consultas sequenciais na mesma transação). */
export async function buildPublicCatalog(db: TenantDb, storeId: string): Promise<PublicCategory[]> {
  const categories = await db.category.findMany({
    where: { storeId, deletedAt: null, isActive: true },
    select: { id: true, name: true, description: true, imageUrl: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  if (categories.length === 0) return [];

  const products = await db.product.findMany({
    where: { storeId, deletedAt: null, categoryId: { in: categories.map((category) => category.id) } },
    select: {
      id: true,
      categoryId: true,
      name: true,
      description: true,
      price: true,
      promotionalPrice: true,
      isAvailable: true,
      isFeatured: true,
      isBestSeller: true,
      preparationTimeMinutes: true,
      trackStock: true,
      stockQuantity: true,
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const productIds = products.map((product) => product.id);

  const images = productIds.length
    ? await db.productImage.findMany({
        where: { storeId, productId: { in: productIds } },
        select: { productId: true, url: true, altText: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      })
    : [];

  const links = productIds.length
    ? await db.productOptionGroup.findMany({
        where: { storeId, productId: { in: productIds }, optionGroup: { deletedAt: null, isActive: true } },
        select: { productId: true, optionGroupId: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      })
    : [];

  const groupIds = [...new Set(links.map((link) => link.optionGroupId))];
  const groups = groupIds.length
    ? await db.optionGroup.findMany({
        where: { storeId, id: { in: groupIds } },
        select: { id: true, name: true, description: true, minSelections: true, maxSelections: true },
      })
    : [];
  const options = groupIds.length
    ? await db.productOption.findMany({
        where: { storeId, optionGroupId: { in: groupIds }, deletedAt: null },
        select: { id: true, optionGroupId: true, name: true, description: true, additionalPrice: true, maxQuantity: true, isAvailable: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      })
    : [];

  const optionsByGroup = groupBy(options, (option) => option.optionGroupId);
  const publicGroups = new Map<string, PublicOptionGroup>(
    groups.map((group) => [
      group.id,
      {
        id: group.id,
        name: group.name,
        description: group.description,
        minSelections: group.minSelections,
        maxSelections: group.maxSelections,
        isRequired: group.minSelections > 0,
        options: (optionsByGroup.get(group.id) ?? []).map((option) => ({
          id: option.id,
          name: option.name,
          description: option.description,
          additionalPrice: money(option.additionalPrice),
          maxQuantity: option.maxQuantity,
          isAvailable: option.isAvailable,
        })),
      },
    ]),
  );
  const imagesByProduct = groupBy(images, (image) => image.productId);
  const groupsByProduct = groupBy(links, (link) => link.productId);

  const productsByCategory = groupBy(
    products.map((product) => {
      const productGroups = (groupsByProduct.get(product.id) ?? [])
        .map((link) => publicGroups.get(link.optionGroupId))
        .filter((group): group is PublicOptionGroup => group !== undefined);
      const orderable = isProductOrderable(
        product,
        productGroups.map((group) => ({ isActive: true, minSelections: group.minSelections, options: group.options })),
      );
      return {
        categoryId: product.categoryId,
        dto: {
          id: product.id,
          name: product.name,
          description: product.description,
          price: money(product.price),
          promotionalPrice: money(product.promotionalPrice),
          images: (imagesByProduct.get(product.id) ?? []).map((image) => ({
            url: image.url,
            thumbnailUrl: thumbnailUrl(image.url) ?? image.url,
            altText: image.altText,
          })),
          isAvailable: orderable,
          isFeatured: product.isFeatured,
          isBestSeller: product.isBestSeller,
          preparationTimeMinutes: product.preparationTimeMinutes,
          optionGroups: productGroups,
        } satisfies PublicProduct,
      };
    }),
    (entry) => entry.categoryId,
  );

  // Categoria sem produtos não aparece no cardápio.
  return categories
    .map((category) => ({
      id: category.id,
      name: category.name,
      description: category.description,
      imageUrl: category.imageUrl,
      thumbnailUrl: thumbnailUrl(category.imageUrl),
      products: (productsByCategory.get(category.id) ?? []).map((entry) => entry.dto),
    }))
    .filter((category) => category.products.length > 0);
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return map;
}

export interface PublicMenuResult {
  menu: PublicMenu;
  etag: string;
}

export async function getPublicMenu(slug: string): Promise<PublicMenuResult> {
  const store = await getPrisma().store.findFirst({
    where: {
      slug,
      deletedAt: null,
      status: { in: [...PUBLIC_STORE_STATUSES] },
      tenant: { status: "ACTIVE", deletedAt: null },
    },
    select: storeSelect,
  });
  if (!store) throw new NotFoundError("Loja não encontrada.");

  // Versão do cache lida ANTES do banco (ver shared/cache/cache.ts).
  const cacheKey = await currentMenuCacheKey(store.id);
  const cached = cacheKey ? await cacheGetJson<PublicCategory[]>(cacheKey) : null;

  const { settings, categories, intervals } = await withTenant(store.tenantId, async (db) => {
    const intervals = await loadOpeningIntervals(db, store.id);
    const settings = await db.storeSettings.findFirst({
      where: { storeId: store.id },
      select: {
        isOrderingEnabled: true,
        acceptsDelivery: true,
        acceptsPickup: true,
        minimumOrderAmount: true,
        defaultPreparationMinutes: true,
        deliveryFeeMode: true,
        acceptedPaymentMethods: true,
        pickupInstructions: true,
        theme: true,
      },
    });
    return { settings, intervals, categories: cached ?? (await buildPublicCatalog(db, store.id)) };
  });
  if (!settings) throw new NotFoundError("Loja não encontrada.");
  if (cacheKey && !cached) await cacheSetJson(cacheKey, categories, MENU_CACHE_TTL_SECONDS);

  const status = store.status as PublicStore["status"];
  const schedule = storeScheduleNow(intervals, store.timezone);
  const accepting = isAcceptingOrders(store, settings, schedule);
  const menu: PublicMenu = {
    store: {
      id: store.id,
      slug: store.slug,
      name: store.name,
      description: store.description,
      logoUrl: store.logoUrl,
      bannerUrl: store.bannerUrl,
      phone: store.phone,
      whatsappNumber: store.whatsappNumber,
      address: {
        street: store.addressStreet,
        number: store.addressNumber,
        complement: store.addressComplement,
        district: store.addressDistrict,
        city: store.addressCity,
        state: store.addressState,
      },
      status,
      isAcceptingOrders: accepting,
      closedMessage: accepting ? null : notAcceptingMessage(store, settings, schedule),
      schedule,
      openingHours: intervals.map((interval) => ({
        dayOfWeek: interval.dayOfWeek,
        opensAt: minutesToTime(interval.opensAt),
        closesAt: minutesToTime(interval.closesAt),
      })),
      theme: resolveTheme(parseStoredTheme(settings.theme)),
      acceptsDelivery: settings.acceptsDelivery,
      acceptsPickup: settings.acceptsPickup,
      minimumOrderAmount: money(settings.minimumOrderAmount),
      defaultPreparationMinutes: settings.defaultPreparationMinutes,
      deliveryFeeMode: settings.deliveryFeeMode,
      acceptedPaymentMethods: settings.acceptedPaymentMethods.filter((method) =>
        (IN_PERSON_PAYMENT_METHODS as readonly string[]).includes(method),
      ),
      pickupInstructions: settings.pickupInstructions,
    },
    categories,
  };
  const etag = `"${createHash("sha256").update(JSON.stringify(menu)).digest("base64url").slice(0, 27)}"`;
  return { menu, etag };
}
