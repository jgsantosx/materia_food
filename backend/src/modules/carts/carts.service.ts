import { Prisma } from "@/generated/prisma/client";
import { ensureGuestSession, findGuestSession, type GuestSession } from "@/modules/guest/guest-session";
import { lookupCatalog, type CatalogLookup } from "@/modules/orders/catalog-lookup";
import {
  LINE_ISSUES,
  priceLine,
  productsWithoutStock,
  sumMoney,
  type LineIssue,
  type PricedLine,
  type PricingProduct,
  type SelectedOption,
} from "@/modules/orders/pricing";
import { findPublicStore, type PublicStoreRow } from "@/modules/orders/public-store";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { BusinessRuleError, NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";

import { CART_LIMITS, type AddCartItemInput, type UpdateCartItemInput } from "./carts.schemas";

/**
 * Carrinho da loja virtual (visitante, sem conta).
 *
 *  • Um carrinho por (loja, sessão de visitante): itens de lojas diferentes
 *    nunca se misturam — cada loja tem o seu, e as FKs compostas impedem um
 *    item de apontar para produto/adicional de outra loja.
 *  • Guarda só produto, adicionais (IDs + quantidades), quantidade e observação.
 *    O preço é SEMPRE recalculado com o catálogo atual; `unitPriceSnapshot`
 *    serve apenas para avisar "o preço mudou".
 *  • Toda leitura revalida disponibilidade, regras dos adicionais e estoque e
 *    devolve os problemas por item, para a loja mostrar antes do checkout.
 */

export const CART_RATE_LIMITS = {
  writeBySession: { name: "cart:write:session", limit: 300, windowSeconds: 60 * 60 },
} as const;

export const CART_ITEM_INVALID = "CART_ITEM_INVALID";
export const CART_LIMIT_REACHED = "CART_LIMIT_REACHED";
export const INSUFFICIENT_STOCK = "INSUFFICIENT_STOCK";

export interface CartLine {
  id: string;
  productId: string;
  quantity: number;
  notes: string | null;
  unitPriceSnapshot: Prisma.Decimal;
  options: SelectedOption[];
}

export interface PricedCartLine extends CartLine {
  product: PricingProduct | null;
  priced: PricedLine | null;
  issues: LineIssue[];
}

export interface CartItemView {
  id: string;
  productId: string;
  productName: string;
  thumbnailUrl: string | null;
  quantity: number;
  notes: string | null;
  options: Array<{ optionId: string; groupName: string; name: string; quantity: number; unitPrice: string | null }>;
  unitPrice: string | null;
  totalPrice: string | null;
  previousUnitPrice: string | null;
  issues: LineIssue[];
}

export interface CartView {
  items: CartItemView[];
  itemsCount: number;
  subtotal: string;
  isValid: boolean;
}

export interface PricedCart {
  cartId: string | null;
  lines: PricedCartLine[];
  lookup: CatalogLookup;
  subtotal: Prisma.Decimal;
  isValid: boolean;
  view: CartView;
}

export interface CartResult {
  cart: CartView;
  /** Set-Cookie da sessão de visitante (nova ou renovada), se houver. */
  cookie: string | null;
}

const EMPTY_LOOKUP: CatalogLookup = { pricing: new Map(), productNames: new Map(), optionNames: new Map(), thumbnails: new Map() };

// -----------------------------------------------------------------------------
// Leitura e precificação (reutilizadas pelo checkout)
// -----------------------------------------------------------------------------

export async function findCartId(db: TenantDb, storeId: string, guestSessionId: string): Promise<string | null> {
  const cart = await db.cart.findFirst({ where: { storeId, guestSessionId }, select: { id: true, expiresAt: true } });
  if (!cart) return null;
  if (cart.expiresAt <= new Date()) {
    await db.cart.deleteMany({ where: { storeId, id: cart.id } });
    return null;
  }
  return cart.id;
}

export async function readCartLines(db: TenantDb, storeId: string, cartId: string): Promise<CartLine[]> {
  const items = await db.cartItem.findMany({
    where: { storeId, cartId },
    select: { id: true, productId: true, quantity: true, notes: true, unitPriceSnapshot: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (items.length === 0) return [];
  const options = await db.cartItemOption.findMany({
    where: { storeId, cartItemId: { in: items.map((item) => item.id) } },
    select: { cartItemId: true, optionId: true, quantity: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return items.map((item) => ({
    ...item,
    options: options.filter((option) => option.cartItemId === item.id).map(({ optionId, quantity }) => ({ optionId, quantity })),
  }));
}

/** Recalcula cada linha com o catálogo atual e confere o estoque somando as linhas do mesmo produto. */
export async function priceCart(db: TenantDb, storeId: string, cartId: string | null): Promise<PricedCart> {
  const lines = cartId ? await readCartLines(db, storeId, cartId) : [];
  const lookup = lines.length
    ? await lookupCatalog(
        db,
        storeId,
        lines.map((line) => line.productId),
        lines.flatMap((line) => line.options.map((option) => option.optionId)),
      )
    : EMPTY_LOOKUP;

  const priced: PricedCartLine[] = lines.map((line) => {
    const product = lookup.pricing.get(line.productId) ?? null;
    const result = priceLine(product, line.options, line.quantity);
    return { ...line, product, priced: result.line, issues: result.issues };
  });
  const short = productsWithoutStock(
    lookup.pricing,
    priced.filter((line) => line.priced).map((line) => ({ productId: line.productId, quantity: line.quantity })),
  );
  for (const line of priced) {
    if (!line.priced || !short.has(line.productId)) continue;
    const available = Math.max(0, line.product?.stockQuantity ?? 0);
    line.issues.push({
      code: LINE_ISSUES.INSUFFICIENT_STOCK,
      message: available > 0 ? `Só temos ${available} unidade(s) de ${line.product?.name ?? "este produto"}.` : `${line.product?.name ?? "Este produto"} esgotou.`,
    });
    line.priced = null;
  }

  const valid = priced.filter((line) => line.priced);
  const subtotal = sumMoney(valid.map((line) => line.priced?.totalPrice ?? new Prisma.Decimal(0)));
  const isValid = priced.length > 0 && valid.length === priced.length;
  return { cartId, lines: priced, lookup, subtotal, isValid, view: toView(priced, lookup, subtotal) };
}

function toView(lines: readonly PricedCartLine[], lookup: CatalogLookup, subtotal: Prisma.Decimal): CartView {
  return {
    items: lines.map((line) => {
      const pricedOptions = new Map(line.priced?.options.map((option) => [option.optionId, option]) ?? []);
      const unitTotal = line.priced?.unitTotal ?? null;
      return {
        id: line.id,
        productId: line.productId,
        productName: lookup.productNames.get(line.productId) ?? "Produto removido",
        thumbnailUrl: lookup.thumbnails.get(line.productId) ?? null,
        quantity: line.quantity,
        notes: line.notes,
        options: line.options.map((option) => {
          const names = lookup.optionNames.get(option.optionId);
          return {
            optionId: option.optionId,
            groupName: names?.groupName ?? "",
            name: names?.name ?? "Adicional removido",
            quantity: option.quantity,
            unitPrice: pricedOptions.get(option.optionId)?.unitPrice.toFixed(2) ?? null,
          };
        }),
        unitPrice: unitTotal?.toFixed(2) ?? null,
        totalPrice: line.priced?.totalPrice.toFixed(2) ?? null,
        previousUnitPrice: unitTotal && !unitTotal.equals(line.unitPriceSnapshot) ? line.unitPriceSnapshot.toFixed(2) : null,
        issues: line.issues,
      };
    }),
    itemsCount: lines.reduce((total, line) => total + line.quantity, 0),
    subtotal: subtotal.toFixed(2),
    isValid: lines.length > 0 && lines.every((line) => line.priced !== null),
  };
}

const EMPTY_VIEW: CartView = { items: [], itemsCount: 0, subtotal: "0.00", isValid: false };

// -----------------------------------------------------------------------------
// Operações públicas
// -----------------------------------------------------------------------------

export async function getCart(slug: string, request: Request): Promise<CartResult> {
  const store = await findPublicStore(slug);
  const guest = await findGuestSession(request);
  if (!guest) return { cart: EMPTY_VIEW, cookie: null };
  const view = await withTenant(store.tenantId, async (db) => {
    const cartId = await findCartId(db, store.id, guest.session.id);
    return cartId ? (await priceCart(db, store.id, cartId)).view : EMPTY_VIEW;
  });
  return { cart: view, cookie: guest.cookie };
}

function lineKey(productId: string, options: readonly SelectedOption[], notes: string | null): string {
  const normalized = [...options].sort((a, b) => a.optionId.localeCompare(b.optionId)).map((option) => `${option.optionId}x${option.quantity}`);
  return `${productId}|${normalized.join(",")}|${notes ?? ""}`;
}

function invalidItem(issues: LineIssue[]): BusinessRuleError {
  return new BusinessRuleError(CART_ITEM_INVALID, issues[0]?.message ?? "Item inválido.", { issues });
}

function assertStock(product: PricingProduct, requested: number): void {
  if (!product.trackStock || (product.stockQuantity ?? 0) >= requested) return;
  const available = Math.max(0, product.stockQuantity ?? 0);
  throw new BusinessRuleError(
    INSUFFICIENT_STOCK,
    available > 0 ? `Só temos ${available} unidade(s) de ${product.name}.` : `${product.name} esgotou.`,
    { productId: product.id, available },
  );
}

async function writeContext(slug: string, request: Request, client: ClientInfo): Promise<{ store: PublicStoreRow; session: GuestSession; cookie: string | null }> {
  const store = await findPublicStore(slug);
  const guest = await ensureGuestSession(request, client);
  await enforceRateLimit(CART_RATE_LIMITS.writeBySession, guest.session.id);
  return { store, session: guest.session, cookie: guest.cookie };
}

async function ensureCart(db: TenantDb, store: PublicStoreRow, session: GuestSession): Promise<string> {
  const existing = await findCartId(db, store.id, session.id);
  if (existing) {
    await db.cart.updateMany({ where: { storeId: store.id, id: existing }, data: { expiresAt: session.expiresAt } });
    return existing;
  }
  // skipDuplicates: dois "adicionar" simultâneos no primeiro uso não colidem.
  await db.cart.createMany({
    data: [{ tenantId: store.tenantId, storeId: store.id, guestSessionId: session.id, expiresAt: session.expiresAt }],
    skipDuplicates: true,
  });
  const cart = await db.cart.findFirst({ where: { storeId: store.id, guestSessionId: session.id }, select: { id: true } });
  if (!cart) throw new Error("carrinho não encontrado após a criação");
  return cart.id;
}

export async function addCartItem(slug: string, request: Request, client: ClientInfo, input: AddCartItemInput): Promise<CartResult> {
  const { store, session, cookie } = await writeContext(slug, request, client);
  const view = await withTenant(store.tenantId, async (db) => {
    const cartId = await ensureCart(db, store, session);
    const lines = await readCartLines(db, store.id, cartId);
    const lookup = await lookupCatalog(db, store.id, [input.productId], input.options.map((option) => option.optionId));
    const product = lookup.pricing.get(input.productId) ?? null;
    const { line, issues } = priceLine(product, input.options, input.quantity);
    if (!line || !product) throw invalidItem(issues);

    const notes = input.notes ?? null;
    const key = lineKey(input.productId, input.options, notes);
    const same = lines.find((existing) => lineKey(existing.productId, existing.options, existing.notes) === key);
    const quantity = (same?.quantity ?? 0) + input.quantity;
    if (quantity > CART_LIMITS.quantity) {
      throw new BusinessRuleError(CART_LIMIT_REACHED, `No máximo ${CART_LIMITS.quantity} unidades por item.`);
    }
    if (!same && lines.length >= CART_LIMITS.lines) {
      throw new BusinessRuleError(CART_LIMIT_REACHED, `O carrinho aceita até ${CART_LIMITS.lines} itens diferentes.`);
    }
    const otherLines = lines.filter((existing) => existing.productId === input.productId && existing.id !== same?.id);
    assertStock(product, quantity + otherLines.reduce((total, existing) => total + existing.quantity, 0));

    if (same) {
      await db.cartItem.updateMany({ where: { storeId: store.id, id: same.id }, data: { quantity, unitPriceSnapshot: line.unitTotal } });
    } else {
      const item = await db.cartItem.create({
        data: {
          tenantId: store.tenantId,
          storeId: store.id,
          cartId,
          productId: input.productId,
          quantity: input.quantity,
          notes,
          unitPriceSnapshot: line.unitTotal,
        },
        select: { id: true },
      });
      if (input.options.length) {
        await db.cartItemOption.createMany({
          data: input.options.map((option) => ({
            tenantId: store.tenantId,
            storeId: store.id,
            cartItemId: item.id,
            optionId: option.optionId,
            quantity: option.quantity,
          })),
        });
      }
    }
    return (await priceCart(db, store.id, cartId)).view;
  });
  return { cart: view, cookie };
}

export async function updateCartItem(
  slug: string,
  request: Request,
  client: ClientInfo,
  itemId: string,
  input: UpdateCartItemInput,
): Promise<CartResult> {
  const { store, session, cookie } = await writeContext(slug, request, client);
  const view = await withTenant(store.tenantId, async (db) => {
    const cartId = await findCartId(db, store.id, session.id);
    const lines = cartId ? await readCartLines(db, store.id, cartId) : [];
    const current = lines.find((line) => line.id === itemId);
    if (!cartId || !current) throw new NotFoundError("Item não encontrado no carrinho.");

    const options = input.options ?? current.options;
    const quantity = input.quantity ?? current.quantity;
    const lookup = await lookupCatalog(db, store.id, [current.productId], options.map((option) => option.optionId));
    const product = lookup.pricing.get(current.productId) ?? null;
    const { line, issues } = priceLine(product, options, quantity);
    if (!line || !product) throw invalidItem(issues);
    const others = lines.filter((other) => other.productId === current.productId && other.id !== current.id);
    assertStock(product, quantity + others.reduce((total, other) => total + other.quantity, 0));

    await db.cartItem.updateMany({
      where: { storeId: store.id, id: current.id },
      data: { quantity, unitPriceSnapshot: line.unitTotal, ...(input.notes !== undefined ? { notes: input.notes } : {}) },
    });
    if (input.options) {
      await db.cartItemOption.deleteMany({ where: { storeId: store.id, cartItemId: current.id } });
      if (options.length) {
        await db.cartItemOption.createMany({
          data: options.map((option) => ({
            tenantId: store.tenantId,
            storeId: store.id,
            cartItemId: current.id,
            optionId: option.optionId,
            quantity: option.quantity,
          })),
        });
      }
    }
    return (await priceCart(db, store.id, cartId)).view;
  });
  return { cart: view, cookie };
}

export async function removeCartItem(slug: string, request: Request, client: ClientInfo, itemId: string): Promise<CartResult> {
  const { store, session, cookie } = await writeContext(slug, request, client);
  const view = await withTenant(store.tenantId, async (db) => {
    const cartId = await findCartId(db, store.id, session.id);
    const removed = cartId ? await db.cartItem.deleteMany({ where: { storeId: store.id, cartId, id: itemId } }) : { count: 0 };
    if (removed.count === 0) throw new NotFoundError("Item não encontrado no carrinho.");
    return (await priceCart(db, store.id, cartId)).view;
  });
  return { cart: view, cookie };
}

export async function clearCart(slug: string, request: Request): Promise<CartResult> {
  const store = await findPublicStore(slug);
  const guest = await findGuestSession(request);
  if (guest) {
    await withTenant(store.tenantId, (db) => db.cart.deleteMany({ where: { storeId: store.id, guestSessionId: guest.session.id } }));
  }
  return { cart: EMPTY_VIEW, cookie: guest?.cookie ?? null };
}
