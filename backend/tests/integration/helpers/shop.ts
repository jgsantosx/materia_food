import { expect } from "vitest";

import { DELETE as cartDelete, GET as cartGet } from "@/app/api/v1/public/stores/[slug]/cart/route";
import { POST as cartItemsPost } from "@/app/api/v1/public/stores/[slug]/cart/items/route";
import { DELETE as cartItemDelete, PATCH as cartItemPatch } from "@/app/api/v1/public/stores/[slug]/cart/items/[itemId]/route";
import { POST as previewPost } from "@/app/api/v1/public/stores/[slug]/checkout/preview/route";
import { POST as cancelPost } from "@/app/api/v1/public/stores/[slug]/orders/cancel/route";
import { POST as ordersPost } from "@/app/api/v1/public/stores/[slug]/orders/route";
import { POST as trackPost } from "@/app/api/v1/public/stores/[slug]/orders/track/route";
import { POST as categoriesPost } from "@/app/api/v1/stores/[storeId]/categories/route";
import { POST as couponsPost } from "@/app/api/v1/stores/[storeId]/coupons/route";
import { POST as couriersPost } from "@/app/api/v1/stores/[storeId]/couriers/route";
import { POST as zonesPost } from "@/app/api/v1/stores/[storeId]/delivery-zones/route";
import { POST as optionsPost } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/options/route";
import { PUT as orderCourierPut } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/courier/route";
import { POST as groupsPost } from "@/app/api/v1/stores/[storeId]/option-groups/route";
import { PUT as productGroupsRoute } from "@/app/api/v1/stores/[storeId]/products/[productId]/option-groups/route";
import { POST as productsPost } from "@/app/api/v1/stores/[storeId]/products/route";
import { PATCH as storePatch } from "@/app/api/v1/stores/[storeId]/route";
import { PATCH as settingsPatch } from "@/app/api/v1/stores/[storeId]/settings/route";

import { call, type CallResult } from "./api";
import { createTenantFixture, type TenantFixture } from "./actors";

/**
 * Loja de testes montada pelas APIs reais: aberta, com hambúrguer + grupos de
 * adicionais, refrigerante com estoque e uma zona de entrega por bairro.
 */

export interface Shop {
  tenant: TenantFixture;
  slug: string;
  categoryId: string;
  burger: string;
  soda: string;
  /** "Ponto da carne": obrigatório, escolher 1. */
  doneness: { groupId: string; medium: string; wellDone: string };
  /** "Adicionais": opcional, até 3; bacon +4,50 (até 2×), cheddar +3,00. */
  extras: { groupId: string; bacon: string; cheddar: string };
  zoneId: string;
}

async function created(response: Promise<CallResult>): Promise<string> {
  const result = await response;
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body.data.id as string;
}

export async function openShop(slug: string): Promise<Shop> {
  const tenant = await createTenantFixture(slug);
  const auth = { cookie: tenant.cookie, params: { storeId: tenant.storeId } };
  expect((await call(storePatch, "PATCH", "/x", { ...auth, body: { status: "ACTIVE" } })).status).toBe(200);

  const categoryId = await created(call(categoriesPost, "POST", "/x", { ...auth, body: { name: "Lanches" } }));
  const burger = await created(call(productsPost, "POST", "/x", { ...auth, body: { categoryId, name: "X-Burger", price: "30.00", promotionalPrice: "28.00", sku: "XB-1" } }));
  const soda = await created(call(productsPost, "POST", "/x", { ...auth, body: { categoryId, name: "Refrigerante", price: "6.00", trackStock: true, stockQuantity: 3 } }));

  const donenessGroup = await created(call(groupsPost, "POST", "/x", { ...auth, body: { name: "Ponto da carne", minSelections: 1, maxSelections: 1 } }));
  const option = (groupId: string, body: Record<string, unknown>) =>
    created(call(optionsPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, groupId }, body }));
  const medium = await option(donenessGroup, { name: "Ao ponto" });
  const wellDone = await option(donenessGroup, { name: "Bem passado" });
  const extrasGroup = await created(call(groupsPost, "POST", "/x", { ...auth, body: { name: "Adicionais", minSelections: 0, maxSelections: 3 } }));
  const bacon = await option(extrasGroup, { name: "Bacon", additionalPrice: "4.50", maxQuantity: 2 });
  const cheddar = await option(extrasGroup, { name: "Cheddar", additionalPrice: "3.00" });
  const link = await call(productGroupsRoute, "PUT", "/x", {
    cookie: tenant.cookie,
    params: { storeId: tenant.storeId, productId: burger },
    body: { optionGroupIds: [donenessGroup, extrasGroup] },
  });
  expect(link.status).toBe(200);

  const zoneId = await created(
    call(zonesPost, "POST", "/x", {
      ...auth,
      body: { type: "NEIGHBORHOOD", name: "Zona Sul", neighborhoods: ["Laranjeiras", "São Cristóvão"], city: "Rio de Janeiro", fee: "7.00", freeDeliveryFrom: "150.00", estimatedMinMinutes: 30, estimatedMaxMinutes: 45 },
    }),
  );
  return { tenant, slug, categoryId, burger, soda, doneness: { groupId: donenessGroup, medium, wellDone }, extras: { groupId: extrasGroup, bacon, cheddar }, zoneId };
}

export async function updateSettings(shop: Shop, body: Record<string, unknown>): Promise<CallResult> {
  return call(settingsPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, body });
}

/** Visitante da loja: guarda o cookie de sessão de visitante entre as chamadas, como o navegador. */
export class Guest {
  cookie: string | null = null;

  constructor(
    readonly slug: string,
    readonly ip = "198.51.100.20",
  ) {}

  private async send(handler: unknown, method: string, options: { body?: unknown; params?: Record<string, string>; headers?: Record<string, string> } = {}) {
    const result = await call(handler, method, "/x", {
      cookie: this.cookie,
      ip: this.ip,
      params: { slug: this.slug, ...options.params },
      body: options.body,
      headers: options.headers,
    });
    if (result.guestCookie) this.cookie = result.guestCookie;
    return result;
  }

  cart() {
    return this.send(cartGet, "GET");
  }
  clear() {
    return this.send(cartDelete, "DELETE");
  }
  add(body: Record<string, unknown>) {
    return this.send(cartItemsPost, "POST", { body });
  }
  update(itemId: string, body: Record<string, unknown>) {
    return this.send(cartItemPatch, "PATCH", { body, params: { itemId } });
  }
  remove(itemId: string) {
    return this.send(cartItemDelete, "DELETE", { params: { itemId } });
  }
  preview(body: Record<string, unknown>) {
    return this.send(previewPost, "POST", { body });
  }
  checkout(body: Record<string, unknown>, idempotencyKey: string | null = crypto.randomUUID()) {
    return this.send(ordersPost, "POST", { body, headers: idempotencyKey ? { "idempotency-key": idempotencyKey } : {} });
  }
  track(token: string) {
    return this.send(trackPost, "POST", { body: { token } });
  }
  cancel(token: string, reason?: string) {
    return this.send(cancelPost, "POST", { body: { token, ...(reason ? { reason } : {}) } });
  }
}

export const ADDRESS = {
  street: "Rua das Laranjeiras",
  number: "120",
  complement: "apto 301",
  district: "laranjeiras",
  city: "Rio de Janeiro",
  state: "rj",
  postalCode: "22240-003",
  reference: "Em frente à padaria",
};

export const CUSTOMER = { name: "Maria Souza", phone: "(21) 99999-8888" };

/** Hambúrguer ao ponto com 2× bacon: 28,00 + 9,00 = 37,00 por unidade. */
export function burgerWithBacon(shop: Shop, quantity = 1, notes?: string) {
  return {
    productId: shop.burger,
    quantity,
    options: [
      { optionId: shop.doneness.medium, quantity: 1 },
      { optionId: shop.extras.bacon, quantity: 2 },
    ],
    ...(notes ? { notes } : {}),
  };
}

/** Checkout completo de um pedido com o total já conferido na revisão. */
export async function placeDeliveryOrder(guest: Guest, overrides: Record<string, unknown> = {}, idempotencyKey?: string) {
  const base = { fulfillmentType: "DELIVERY", address: ADDRESS, paymentMethod: "CASH", ...overrides };
  const preview = await guest.preview(base);
  expect(preview.status, JSON.stringify(preview.body)).toBe(200);
  expect(preview.body.data.issues).toEqual([]);
  return guest.checkout({ ...base, customer: CUSTOMER, expectedTotal: preview.body.data.total }, idempotencyKey);
}

/** Entregador da empresa (Fase 5). */
export async function createCourier(shop: Shop, body: Record<string, unknown> = {}): Promise<string> {
  return created(
    call(couriersPost, "POST", "/x", {
      cookie: shop.tenant.cookie,
      params: { storeId: shop.tenant.storeId },
      body: { name: "Carlos Entregador", phone: "(21) 98888-7777", vehicleType: "Moto", ...body },
    }),
  );
}

export function assignCourier(shop: Shop, orderId: string, courierId: string | null, cookie = shop.tenant.cookie): Promise<CallResult> {
  return call(orderCourierPut, "PUT", "/x", { cookie, params: { storeId: shop.tenant.storeId, orderId }, body: { courierId } });
}

export function createCoupon(shop: Shop, body: Record<string, unknown>): Promise<CallResult> {
  return call(couponsPost, "POST", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, body });
}
