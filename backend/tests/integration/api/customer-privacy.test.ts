import { describe, expect, it } from "vitest";

import { POST as anonymizePost } from "@/app/api/v1/stores/[storeId]/customers/[customerId]/anonymize/route";
import { GET as exportGet } from "@/app/api/v1/stores/[storeId]/customers/[customerId]/export/route";
import { GET as customerGet } from "@/app/api/v1/stores/[storeId]/customers/[customerId]/route";
import { GET as customersList } from "@/app/api/v1/stores/[storeId]/customers/route";
import { GET as orderGet } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/route";
import { POST as statusPost } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/status/route";
import { GET as ordersList } from "@/app/api/v1/stores/[storeId]/orders/route";

import { call } from "../helpers/api";
import { memberWithRole, useApiTestEnvironment } from "../helpers/actors";
import { asTenant, createAppClient } from "../helpers/db";
import { burgerWithBacon, Guest, openShop, placeDeliveryOrder, type Shop } from "../helpers/shop";

useApiTestEnvironment();

const app = createAppClient();

async function orderAndCustomer(shop: Shop, ip: string) {
  const guest = new Guest(shop.slug, ip);
  await guest.add(burgerWithBacon(shop, 1, "sem cebola"));
  const placed = await placeDeliveryOrder(guest, { notes: "Interfone 301, falar com a Maria" });
  expect(placed.status).toBe(201);
  const list = await call(ordersList, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, query: { q: String(placed.body.data.order.number) } });
  const orderId = list.body.data[0].id as string;
  const order = await call(orderGet, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, orderId } });
  return { orderId, customerId: order.body.data.customer.id as string, guest, token: placed.body.data.trackingToken as string };
}

describe("LGPD: exportação e anonimização do cliente", () => {
  it("exporta os dados, recusa com pedido em andamento e anonimiza mantendo valores e bairro", async () => {
    const shop = await openShop("lgpd");
    const { orderId, customerId, guest, token } = await orderAndCustomer(shop, "198.51.100.90");
    const params = { storeId: shop.tenant.storeId, customerId };

    const exported = await call(exportGet, "GET", "/x", { cookie: shop.tenant.cookie, params });
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-disposition")).toContain(`cliente-${customerId}.json`);
    expect(exported.body.data.customer).toMatchObject({ name: "Maria Souza", phone: "+5521999998888" });
    expect(exported.body.data.addresses[0]).toMatchObject({ street: "Rua das Laranjeiras", number: "120" });
    expect(exported.body.data.orders[0]).toMatchObject({ store: "Loja lgpd", notes: "Interfone 301, falar com a Maria", total: "44.00" });
    expect(exported.body.data.orders[0].items[0]).toMatchObject({ name: "X-Burger", notes: "sem cebola" });

    // Confirmação explícita; pedido em andamento bloqueia.
    expect((await call(anonymizePost, "POST", "/x", { cookie: shop.tenant.cookie, params, body: {} })).status).toBe(400);
    const active = await call(anonymizePost, "POST", "/x", { cookie: shop.tenant.cookie, params, body: { confirmation: "ANONIMIZAR" } });
    expect(active.status).toBe(409);
    expect(active.body.error.code).toBe("CUSTOMER_HAS_ACTIVE_ORDERS");

    expect((await guest.cancel(token, "Teste")).status).toBe(200);
    const done = await call(anonymizePost, "POST", "/x", { cookie: shop.tenant.cookie, params, body: { confirmation: "ANONIMIZAR" } });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data.orders).toBe(1);

    const customer = await call(customerGet, "GET", "/x", { cookie: shop.tenant.cookie, params });
    expect(customer.body.data).toMatchObject({ name: "Cliente anonimizado", phone: null, addresses: [] });
    expect(customer.body.data.anonymizedAt).not.toBeNull();
    const order = await call(orderGet, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, orderId } });
    expect(order.body.data).toMatchObject({ customer: { name: "Cliente anonimizado", phone: "" }, notes: null, total: "44.00" });
    expect(order.body.data.items[0]).toMatchObject({ name: "X-Burger", notes: null });
    expect(order.body.data.delivery.address).toMatchObject({ street: "Endereço anonimizado", number: "s/n", complement: null, reference: null, district: "laranjeiras" });

    // Repetir é recusado; a auditoria registra quem e quando, sem dados pessoais.
    expect((await call(anonymizePost, "POST", "/x", { cookie: shop.tenant.cookie, params, body: { confirmation: "ANONIMIZAR" } })).body.error.code).toBe("CUSTOMER_ALREADY_ANONYMIZED");
    const audit = await asTenant(app, shop.tenant.tenantId).auditLog.findMany({ where: { entityType: "customer" }, select: { action: true, metadata: true } });
    expect(audit.map((entry) => entry.action).sort()).toEqual(["customer.anonymized", "customer.exported"]);
    expect(JSON.stringify(audit)).not.toMatch(/Maria|99999|Laranjeiras|Interfone/);

    // O telefone ficou livre: um pedido novo gera um cliente novo.
    const again = await orderAndCustomer(shop, "198.51.100.91");
    expect(again.customerId).not.toBe(customerId);
    const list = await call(customersList, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId } });
    expect(list.body.data.map((entry: { name: string }) => entry.name).sort()).toEqual(["Cliente anonimizado", "Maria Souza"]);
  });

  it("só o proprietário exporta e anonimiza; cliente de outra empresa não existe", async () => {
    const shop = await openShop("lgpd-acesso");
    const { customerId, orderId } = await orderAndCustomer(shop, "198.51.100.92");
    const params = { storeId: shop.tenant.storeId, customerId };
    const manager = await memberWithRole(shop.tenant.tenantId, "MANAGER", shop.tenant.storeId);
    expect((await call(exportGet, "GET", "/x", { cookie: manager.cookie, params })).status).toBe(403);
    expect((await call(anonymizePost, "POST", "/x", { cookie: manager.cookie, params, body: { confirmation: "ANONIMIZAR" } })).status).toBe(403);
    const other = await openShop("lgpd-outra");
    expect((await call(exportGet, "GET", "/x", { cookie: other.tenant.cookie, params })).status).toBe(404);
    expect((await call(exportGet, "GET", "/x", { cookie: other.tenant.cookie, params: { storeId: other.tenant.storeId, customerId } })).status).toBe(404);
    // O pedido ainda está em andamento: concluir e então anonimizar funciona.
    for (const status of ["REJECTED"]) {
      expect((await call(statusPost, "POST", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, orderId }, body: { status, reason: "Teste" } })).status).toBe(200);
    }
    expect((await call(anonymizePost, "POST", "/x", { cookie: shop.tenant.cookie, params, body: { confirmation: "ANONIMIZAR" } })).status).toBe(200);
  });
});
