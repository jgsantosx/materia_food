import { createHash, createHmac } from "node:crypto";

import { getEnv } from "@/config/env";
import { Prisma } from "@/generated/prisma/client";
import type { OrderStatus } from "@/generated/prisma/enums";
import { invalidateMenu } from "@/modules/catalog/catalog-shared";
import { findCartId, priceCart, type CartView, type PricedCart } from "@/modules/carts/carts.service";
import { evaluateCoupon, COUPON_ISSUES, type CouponRule } from "@/modules/coupons/coupon-rules";
import { findCouponRule, redeemCoupon } from "@/modules/coupons/coupons.service";
import { findOrCreateCheckoutCustomer, rememberAddress } from "@/modules/customers/customers.service";
import { deliveryFeeFor, findDeliveryZone, type ZoneCandidate } from "@/modules/delivery/delivery-fee";
import { activeZonesFor } from "@/modules/delivery/delivery-zones.service";
import { findGuestSession, type GuestSession } from "@/modules/guest/guest-session";
import { createManualPayment } from "@/modules/payments/manual-payments";
import { loadStoreSchedule } from "@/modules/stores/store-schedule.service";
import { uuidv7 } from "@/shared/database/ids";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, BusinessRuleError, ConflictError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";
import { hashToken, pseudonymize } from "@/shared/security/tokens";
import { compareMoney } from "@/shared/validators/common";

import type { CheckoutInput, CheckoutPreviewInput } from "./checkout.schemas";
import { publishOrderEvent } from "./order-events";
import { buildTrackingView, orderSelect, type TrackingView } from "./orders.dto";
import {
  findPublicStore,
  IN_PERSON_PAYMENT_METHODS,
  isAcceptingOrders,
  loadOrderSettings,
  notAcceptingMessage,
  type OrderSettings,
  type PublicStoreRow,
} from "./public-store";

/**
 * Checkout (guest): transforma o carrinho do visitante em pedido.
 *
 * Garantias:
 *  • Valores 100% calculados no servidor com o catálogo atual (preço,
 *    promocional, adicionais, taxa de entrega, pedido mínimo). O cliente envia
 *    só identificação, modalidade, endereço, forma de pagamento e o total que
 *    VIU (`expectedTotal`): se o servidor calcular outro valor, nada é criado
 *    (409 TOTAL_CHANGED) e a loja mostra os valores novos.
 *  • Idempotência: header Idempotency-Key único por loja. Repetir a mesma
 *    chave (mesma sessão, mesmo conteúdo) devolve o MESMO pedido e o mesmo
 *    token; mesma chave com outro conteúdo → 409.
 *  • Pedidos duplicados: o carrinho é travado (FOR UPDATE) durante o checkout
 *    e apagado na mesma transação; um segundo envio (outra aba, duplo clique
 *    com outra chave) encontra o carrinho vazio.
 *  • Estoque: baixa condicional (`stock_quantity >= qtd`) — sem venda além do
 *    estoque mesmo com pedidos simultâneos.
 *  • Snapshot de nomes, preços e endereço: mudanças no catálogo não alteram o pedido.
 */

export const CHECKOUT_RATE_LIMITS = {
  placeBySession: { name: "checkout:session", limit: 10, windowSeconds: 60 * 60 },
  placeByIp: { name: "checkout:ip", limit: 30, windowSeconds: 60 * 60 },
  previewBySession: { name: "checkout-preview:session", limit: 120, windowSeconds: 60 * 60 },
} as const;

export const CHECKOUT_ISSUES = {
  STORE_CLOSED: "STORE_CLOSED",
  CART_EMPTY: "CART_EMPTY",
  CART_INVALID: "CART_INVALID",
  FULFILLMENT_UNAVAILABLE: "FULFILLMENT_UNAVAILABLE",
  OUT_OF_DELIVERY_AREA: "OUT_OF_DELIVERY_AREA",
  LOCATION_REQUIRED: "LOCATION_REQUIRED",
  MINIMUM_ORDER_NOT_MET: "MINIMUM_ORDER_NOT_MET",
  PAYMENT_METHOD_UNAVAILABLE: "PAYMENT_METHOD_UNAVAILABLE",
  CHANGE_TOO_LOW: "CHANGE_TOO_LOW",
} as const;
export const TOTAL_CHANGED = "TOTAL_CHANGED";
export const IDEMPOTENCY_KEY_REUSED = "IDEMPOTENCY_KEY_REUSED";

export interface CheckoutIssue {
  code: string;
  message: string;
}

const ZERO = new Prisma.Decimal(0);

function brl(value: Prisma.Decimal): string {
  return `R$ ${value.toFixed(2).replace(".", ",")}`;
}

interface Quote {
  cart: PricedCart;
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  deliveryFee: Prisma.Decimal;
  total: Prisma.Decimal;
  minimumOrderAmount: Prisma.Decimal;
  zone: ZoneCandidate | null;
  distanceKm: number | null;
  estimatedMinutes: number;
  coupon: { rule: CouponRule; discount: Prisma.Decimal } | null;
  issues: CheckoutIssue[];
}

/**
 * Cupom: avaliado sobre os itens válidos do carrinho. O limite por cliente só
 * é verificado quando o cliente é conhecido (criação do pedido, telefone) —
 * a revisão não consulta histórico por telefone, para não revelar quem já
 * comprou na loja; no pedido o resgate trava o cupom e confere de novo.
 */
async function evaluateQuoteCoupon(
  db: TenantDb,
  storeId: string,
  code: string,
  cart: PricedCart,
  customerUsageCount: (couponId: string) => Promise<number | null>,
): Promise<{ coupon: Quote["coupon"]; issue: CheckoutIssue | null }> {
  const rule = await findCouponRule(db, storeId, code);
  if (!rule) return { coupon: null, issue: { code: COUPON_ISSUES.NOT_FOUND, message: "Cupom não encontrado. Confira o código." } };
  const lines = cart.lines.flatMap((line) =>
    line.priced && line.product ? [{ productId: line.productId, categoryId: line.product.categoryId, totalPrice: line.priced.totalPrice }] : [],
  );
  const evaluation = evaluateCoupon(rule, { now: new Date(), subtotal: cart.subtotal, lines, customerUsageCount: await customerUsageCount(rule.id) });
  if (!evaluation.ok) return { coupon: null, issue: { code: evaluation.code, message: evaluation.message } };
  return { coupon: { rule, discount: evaluation.discount }, issue: null };
}

/** Calcula tudo e lista os impedimentos (a revisão mostra; o checkout recusa). */
async function computeQuote(
  db: TenantDb,
  store: PublicStoreRow,
  settings: OrderSettings,
  cartId: string | null,
  input: CheckoutPreviewInput,
  customerUsageCount: (couponId: string) => Promise<number | null> = () => Promise.resolve(null),
): Promise<Quote> {
  const issues: CheckoutIssue[] = [];
  const cart = await priceCart(db, store.id, cartId);
  const schedule = await loadStoreSchedule(db, store.id, store.timezone);
  if (!isAcceptingOrders(store, settings, schedule)) {
    issues.push({ code: CHECKOUT_ISSUES.STORE_CLOSED, message: notAcceptingMessage(store, settings, schedule) });
  }
  if (cart.lines.length === 0) issues.push({ code: CHECKOUT_ISSUES.CART_EMPTY, message: "Seu carrinho está vazio." });
  else if (!cart.isValid) issues.push({ code: CHECKOUT_ISSUES.CART_INVALID, message: "Revise os itens do carrinho: alguns estão indisponíveis ou mudaram." });

  let zone: ZoneCandidate | null = null;
  let distanceKm: number | null = null;
  if (input.fulfillmentType === "PICKUP" && !settings.acceptsPickup) {
    issues.push({ code: CHECKOUT_ISSUES.FULFILLMENT_UNAVAILABLE, message: "Esta loja não está oferecendo retirada." });
  }
  if (input.fulfillmentType === "DELIVERY") {
    if (!settings.acceptsDelivery) {
      issues.push({ code: CHECKOUT_ISSUES.FULFILLMENT_UNAVAILABLE, message: "Esta loja não está fazendo entregas." });
    } else if (input.address) {
      const zones = await activeZonesFor(db, store.id, settings.deliveryFeeMode);
      const match = findDeliveryZone(
        settings.deliveryFeeMode,
        zones,
        {
          district: input.address.district,
          city: input.address.city,
          coordinates:
            input.address.latitude !== undefined && input.address.longitude !== undefined
              ? { latitude: Number(input.address.latitude), longitude: Number(input.address.longitude) }
              : null,
        },
        store.latitude && store.longitude ? { latitude: store.latitude.toNumber(), longitude: store.longitude.toNumber() } : null,
      );
      if (match.ok) {
        zone = match.zone;
        distanceKm = match.distanceKm;
      } else {
        issues.push({ code: match.code, message: match.message });
      }
    }
  }

  const subtotal = cart.subtotal;
  const deliveryFee = zone ? deliveryFeeFor(zone, subtotal) : ZERO;
  let coupon: Quote["coupon"] = null;
  if (input.couponCode && cart.lines.length > 0) {
    const result = await evaluateQuoteCoupon(db, store.id, input.couponCode, cart, customerUsageCount);
    coupon = result.coupon;
    if (result.issue) issues.push(result.issue);
  }
  const discountTotal = coupon?.discount ?? ZERO;
  const total = subtotal.minus(discountTotal).plus(deliveryFee);

  const minimumOrderAmount = Prisma.Decimal.max(settings.minimumOrderAmount, zone?.minimumOrderAmount ?? ZERO);
  if (cart.lines.length > 0 && subtotal.lessThan(minimumOrderAmount)) {
    issues.push({ code: CHECKOUT_ISSUES.MINIMUM_ORDER_NOT_MET, message: `O pedido mínimo é de ${brl(minimumOrderAmount)} (sem a taxa de entrega).` });
  }

  if (input.paymentMethod) {
    const inPerson = (IN_PERSON_PAYMENT_METHODS as readonly string[]).includes(input.paymentMethod);
    if (!inPerson || !settings.acceptedPaymentMethods.includes(input.paymentMethod)) {
      issues.push({
        code: CHECKOUT_ISSUES.PAYMENT_METHOD_UNAVAILABLE,
        message: inPerson ? "A loja não aceita esta forma de pagamento." : "Pagamento online ainda não está disponível nesta loja.",
      });
    }
  }
  if (input.changeFor && new Prisma.Decimal(input.changeFor).lessThan(total)) {
    issues.push({ code: CHECKOUT_ISSUES.CHANGE_TOO_LOW, message: `O troco precisa ser para um valor a partir de ${brl(total)}.` });
  }

  const estimatedMinutes = settings.defaultPreparationMinutes + (zone?.estimatedMaxMinutes ?? 0);
  return { cart, subtotal, discountTotal, deliveryFee, total, minimumOrderAmount, zone, distanceKm, estimatedMinutes, coupon, issues };
}

function previewView(quote: Quote, fulfillmentType: CheckoutPreviewInput["fulfillmentType"]) {
  return {
    cart: quote.cart.view,
    fulfillmentType,
    subtotal: quote.subtotal.toFixed(2),
    discountTotal: quote.discountTotal.toFixed(2),
    deliveryFee: quote.deliveryFee.toFixed(2),
    total: quote.total.toFixed(2),
    minimumOrderAmount: quote.minimumOrderAmount.toFixed(2),
    estimatedMinutes: quote.estimatedMinutes,
    deliveryZone: quote.zone
      ? { name: quote.zone.name, estimatedMinMinutes: quote.zone.estimatedMinMinutes, estimatedMaxMinutes: quote.zone.estimatedMaxMinutes }
      : null,
    coupon: quote.coupon ? { code: quote.coupon.rule.code, discount: quote.coupon.discount.toFixed(2) } : null,
    canPlaceOrder: quote.issues.length === 0,
    issues: quote.issues,
  };
}
export type CheckoutPreview = ReturnType<typeof previewView>;

const EMPTY_CART: CartView = { items: [], itemsCount: 0, subtotal: "0.00", isValid: false };

export async function previewCheckout(slug: string, request: Request, input: CheckoutPreviewInput): Promise<{ preview: CheckoutPreview; cookie: string | null }> {
  const store = await findPublicStore(slug);
  const guest = await findGuestSession(request);
  if (guest) await enforceRateLimit(CHECKOUT_RATE_LIMITS.previewBySession, guest.session.id);
  const preview = await withTenant(store.tenantId, async (db) => {
    const settings = await loadOrderSettings(db, store.id);
    const cartId = guest ? await findCartId(db, store.id, guest.session.id) : null;
    const quote = await computeQuote(db, store, settings, cartId, input);
    return previewView(quote, input.fulfillmentType);
  });
  return { preview: guest ? preview : { ...preview, cart: EMPTY_CART }, cookie: guest?.cookie ?? null };
}

// -----------------------------------------------------------------------------
// Criação do pedido
// -----------------------------------------------------------------------------

/**
 * Token de acompanhamento: HMAC(AUTH_SECRET, id do pedido) em base64url (256 bits).
 * Imprevisível sem o segredo e REPRODUTÍVEL pelo servidor, para que uma
 * repetição idempotente (resposta perdida, duplo clique) devolva o mesmo token.
 * O banco guarda só o hash do token.
 */
export function trackingTokenFor(orderId: string): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(`order-tracking:v1:${orderId}`).digest("base64url");
}

export function trackingTokenHash(token: string): string {
  return hashToken(token, "order-tracking");
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export interface PlacedOrder {
  order: TrackingView;
  trackingToken: string;
  /** true quando a resposta é a repetição de um pedido já criado com a mesma chave. */
  replayed: boolean;
}

interface Replay {
  orderId: string;
}

async function findReplay(db: TenantDb, storeId: string, session: GuestSession, idempotencyKey: string, requestHash: string): Promise<Replay | null> {
  const existing = await db.order.findFirst({
    where: { storeId, idempotencyKey },
    select: { id: true, guestSessionId: true, requestHash: true },
  });
  if (!existing) return null;
  if (existing.guestSessionId !== session.id || existing.requestHash !== requestHash) {
    throw new AppError(409, IDEMPOTENCY_KEY_REUSED, "Esta chave de idempotência já foi usada em outro pedido. Gere uma nova chave.");
  }
  return { orderId: existing.id };
}

function quoteFailure(quote: Quote): BusinessRuleError {
  const [first] = quote.issues;
  return new BusinessRuleError(first?.code ?? CHECKOUT_ISSUES.CART_INVALID, first?.message ?? "Não foi possível fechar o pedido.", {
    issues: quote.issues,
    cart: quote.cart.view,
  });
}

/** Baixa de estoque condicional, por produto (soma das linhas). Devolve se algo mudou. */
async function decrementStock(db: TenantDb, storeId: string, quote: Quote): Promise<boolean> {
  const requested = new Map<string, number>();
  for (const line of quote.cart.lines) {
    if (line.product?.trackStock) requested.set(line.productId, (requested.get(line.productId) ?? 0) + line.quantity);
  }
  for (const [productId, quantity] of requested) {
    const updated = await db.$executeRaw`
      UPDATE products
         SET stock_quantity = stock_quantity - ${quantity}, updated_at = now()
       WHERE store_id = ${storeId}::uuid AND id = ${productId}::uuid
         AND deleted_at IS NULL AND track_stock AND stock_quantity >= ${quantity}`;
    if (updated === 0) {
      const name = quote.cart.lookup.productNames.get(productId) ?? "Um produto";
      throw new BusinessRuleError("INSUFFICIENT_STOCK", `${name} acabou de esgotar. Revise o carrinho.`, { productId });
    }
  }
  return requested.size > 0;
}

/** Próximo número humano do pedido (#1, #2…) por loja; a linha da loja fica travada até o commit. */
async function nextOrderNumber(db: TenantDb, storeId: string): Promise<number> {
  const rows = await db.$queryRaw<Array<{ order_sequence: number }>>`
    UPDATE stores SET order_sequence = order_sequence + 1 WHERE id = ${storeId}::uuid RETURNING order_sequence`;
  const number = rows[0]?.order_sequence;
  if (!number) throw new Error("sequência de pedido indisponível");
  return number;
}

export async function placeOrder(
  slug: string,
  request: Request,
  client: ClientInfo,
  idempotencyKey: string,
  input: CheckoutInput,
): Promise<{ result: PlacedOrder; cookie: string | null }> {
  const store = await findPublicStore(slug);
  const guest = await findGuestSession(request);
  if (!guest) throw new BusinessRuleError(CHECKOUT_ISSUES.CART_EMPTY, "Seu carrinho está vazio.");
  const session = guest.session;
  await enforceRateLimit(CHECKOUT_RATE_LIMITS.placeByIp, pseudonymize(client.ipAddress ?? "unknown", "ip"));
  await enforceRateLimit(CHECKOUT_RATE_LIMITS.placeBySession, session.id);
  const requestHash = createHash("sha256").update(canonicalJson(input)).digest("hex");

  const outcome = await withTenant(
    store.tenantId,
    async (db): Promise<{ orderId: string; replayed: boolean; stockChanged: boolean; version: number }> => {
      const early = await findReplay(db, store.id, session, idempotencyKey, requestHash);
      if (early) return { orderId: early.orderId, replayed: true, stockChanged: false, version: 0 };

      const cartId = await findCartId(db, store.id, session.id);
      if (cartId) await db.$queryRaw`SELECT id FROM carts WHERE id = ${cartId}::uuid FOR UPDATE`;
      // Depois de esperar a trava: um envio concorrente com a mesma chave já pode ter criado o pedido.
      const late = await findReplay(db, store.id, session, idempotencyKey, requestHash);
      if (late) return { orderId: late.orderId, replayed: true, stockChanged: false, version: 0 };

      const settings = await loadOrderSettings(db, store.id);
      const usageByPhone = async (couponId: string) =>
        db.couponUsage.count({ where: { storeId: store.id, couponId, customer: { is: { tenantId: store.tenantId, phone: input.customer.phone } } } });
      const quote = await computeQuote(db, store, settings, cartId, input, usageByPhone);
      if (quote.issues.length > 0 || !cartId) throw quoteFailure(quote);
      if (compareMoney(quote.total.toFixed(2), input.expectedTotal) !== 0) {
        throw new AppError(409, TOTAL_CHANGED, "O total do pedido mudou. Confira os novos valores antes de confirmar.", {
          details: { expectedTotal: input.expectedTotal, ...previewView(quote, input.fulfillmentType) },
        });
      }

      const customerId = await findOrCreateCheckoutCustomer(db, store.tenantId, input.customer);
      if (input.fulfillmentType === "DELIVERY" && input.address) await rememberAddress(db, store.tenantId, customerId, input.address);
      const stockChanged = await decrementStock(db, store.id, quote);
      const number = await nextOrderNumber(db, store.id);

      const orderId = uuidv7();
      const now = new Date();
      const status: OrderStatus = settings.autoAcceptOrders ? "CONFIRMED" : "PLACED";
      const scope = { tenantId: store.tenantId, storeId: store.id };
      await db.order.create({
        data: {
          ...scope,
          id: orderId,
          number,
          customerId,
          guestSessionId: session.id,
          status,
          fulfillmentType: input.fulfillmentType,
          paymentMethod: input.paymentMethod,
          customerName: input.customer.name,
          customerPhone: input.customer.phone,
          notes: input.notes ?? null,
          changeFor: input.changeFor ?? null,
          subtotal: quote.subtotal,
          discountTotal: quote.discountTotal,
          couponId: quote.coupon?.rule.id ?? null,
          couponCode: quote.coupon?.rule.code ?? null,
          deliveryFee: quote.deliveryFee,
          total: quote.total,
          idempotencyKey,
          requestHash,
          trackingTokenHash: trackingTokenHash(trackingTokenFor(orderId)),
          estimatedMinutes: quote.estimatedMinutes,
          placedAt: now,
          confirmedAt: status === "CONFIRMED" ? now : null,
        },
        select: { id: true },
      });

      const items: Prisma.OrderItemCreateManyInput[] = [];
      const options: Prisma.OrderItemOptionCreateManyInput[] = [];
      for (const line of quote.cart.lines) {
        if (!line.priced || !line.product) throw quoteFailure(quote);
        const itemId = uuidv7();
        items.push({
          ...scope,
          id: itemId,
          orderId,
          productId: line.productId,
          productName: line.product.name,
          productSku: line.product.sku,
          categoryName: line.product.categoryName || null,
          unitPrice: line.priced.unitPrice,
          optionsTotal: line.priced.optionsTotal,
          quantity: line.quantity,
          totalPrice: line.priced.totalPrice,
          notes: line.notes,
        });
        for (const option of line.priced.options) {
          options.push({
            ...scope,
            orderItemId: itemId,
            optionId: option.optionId,
            groupName: option.groupName,
            optionName: option.optionName,
            unitPrice: option.unitPrice,
            quantity: option.quantity,
            totalPrice: option.totalPrice,
          });
        }
      }
      if (quote.coupon) {
        await redeemCoupon(db, scope, { rule: quote.coupon.rule, orderId, customerId, discount: quote.coupon.discount });
      }
      await db.orderItem.createMany({ data: items });
      if (options.length) await db.orderItemOption.createMany({ data: options });

      if (input.fulfillmentType === "DELIVERY" && input.address && quote.zone) {
        const address = input.address;
        await db.delivery.create({
          data: {
            ...scope,
            orderId,
            deliveryZoneId: quote.zone.id,
            street: address.street,
            number: address.number,
            complement: address.complement ?? null,
            district: address.district,
            city: address.city,
            state: address.state,
            postalCode: address.postalCode ?? null,
            reference: address.reference ?? null,
            latitude: address.latitude ?? null,
            longitude: address.longitude ?? null,
            distanceKm: quote.distanceKm,
            fee: quote.deliveryFee,
            estimatedMinutes: quote.zone.estimatedMaxMinutes,
          },
        });
      }

      await db.orderStatusHistory.createMany({
        data: [
          { ...scope, orderId, fromStatus: null, toStatus: "PLACED", actorType: "CUSTOMER", createdAt: now },
          ...(status === "CONFIRMED"
            ? [{ ...scope, orderId, fromStatus: "PLACED" as const, toStatus: "CONFIRMED" as const, actorType: "SYSTEM" as const, reason: "Aceite automático", createdAt: new Date(now.getTime() + 1) }]
            : []),
        ],
      });
      await createManualPayment(db, { id: orderId, ...scope, paymentMethod: input.paymentMethod, total: quote.total });
      await db.cart.deleteMany({ where: { storeId: store.id, id: cartId } });
      return { orderId, replayed: false, stockChanged, version: 0 };
    },
    { timeoutMs: 15_000 },
  );

  if (outcome.stockChanged) await invalidateMenu(store.id);
  const order = await readTracking(store, outcome.orderId);
  if (!order) throw new ConflictError("Pedido não encontrado após a criação.");
  if (!outcome.replayed) {
    await publishOrderEvent({
      type: "order.created",
      order: { id: outcome.orderId, storeId: store.id, number: order.number, status: order.status, version: outcome.version },
      courierUserIds: [],
    });
  }
  return { result: { order, trackingToken: trackingTokenFor(outcome.orderId), replayed: outcome.replayed }, cookie: guest.cookie };
}

export async function readTracking(store: PublicStoreRow, orderId: string): Promise<TrackingView | null> {
  return withTenant(store.tenantId, async (db) => {
    const order = await db.order.findFirst({ where: { storeId: store.id, id: orderId }, select: orderSelect });
    if (!order) return null;
    const settings = await loadOrderSettings(db, store.id);
    return buildTrackingView(db, order, trackingStoreInfo(store, settings.pickupInstructions));
  });
}

export function trackingStoreInfo(store: PublicStoreRow, pickupInstructions: string | null) {
  return {
    name: store.name,
    slug: store.slug,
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
    pickupInstructions,
  };
}
