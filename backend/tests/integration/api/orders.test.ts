import { describe, expect, it } from "vitest";

import { GET as customerGet } from "@/app/api/v1/stores/[storeId]/customers/[customerId]/route";
import { GET as customersList } from "@/app/api/v1/stores/[storeId]/customers/route";
import { DELETE as zoneDelete, PATCH as zonePatch } from "@/app/api/v1/stores/[storeId]/delivery-zones/[zoneId]/route";
import { GET as zonesList, POST as zonesPost } from "@/app/api/v1/stores/[storeId]/delivery-zones/route";
import { GET as orderGet } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/route";
import { POST as statusPost } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/status/route";
import { GET as ordersList } from "@/app/api/v1/stores/[storeId]/orders/route";
import { GET as settingsGet } from "@/app/api/v1/stores/[storeId]/settings/route";

import { call } from "../helpers/api";
import { memberWithRole, useApiTestEnvironment } from "../helpers/actors";
import { asTenant, createOwnerClient } from "../helpers/db";
import { assignCourier, burgerWithBacon, createCourier, CUSTOMER, Guest, openShop, placeDeliveryOrder, updateSettings, type Shop } from "../helpers/shop";

useApiTestEnvironment();

const owner = createOwnerClient();

async function orderFor(shop: Shop, fulfillment: "DELIVERY" | "PICKUP" = "DELIVERY", ip = "198.51.100.30") {
  const guest = new Guest(shop.slug, ip);
  await guest.add(burgerWithBacon(shop));
  await guest.add({ productId: shop.soda });
  const response =
    fulfillment === "DELIVERY"
      ? await placeDeliveryOrder(guest)
      : await guest.checkout({ fulfillmentType: "PICKUP", paymentMethod: "CARD_IN_PERSON", customer: CUSTOMER, expectedTotal: "43.00" });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  const list = await call(ordersList, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, query: { q: String(response.body.data.order.number) } });
  return { guest, id: list.body.data[0].id as string, token: response.body.data.trackingToken as string };
}

function move(shop: Shop, cookie: string, orderId: string, body: Record<string, unknown>) {
  return call(statusPost, "POST", "/x", { cookie, params: { storeId: shop.tenant.storeId, orderId }, body });
}

describe("pedidos: máquina de estados", () => {
  it("entrega do início ao fim, cada etapa pela função certa; pagamento presencial recebido na conclusão", async () => {
    const shop = await openShop("fluxo");
    const { id, guest, token } = await orderFor(shop);
    const attendant = await memberWithRole(shop.tenant.tenantId, "ATTENDANT", shop.tenant.storeId);
    const kitchen = await memberWithRole(shop.tenant.tenantId, "KITCHEN", shop.tenant.storeId);

    // Cozinha não aceita; atendente aceita.
    expect((await move(shop, kitchen.cookie, id, { status: "CONFIRMED" })).status).toBe(403);
    const confirmed = await move(shop, attendant.cookie, id, { status: "CONFIRMED", expectedVersion: 0 });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(confirmed.body.data).toMatchObject({ status: "CONFIRMED", version: 1 });
    expect((await guest.cancel(token)).status).toBe(409); // cliente não cancela depois do aceite

    // Pular etapas e voltar não é permitido.
    const skip = await move(shop, attendant.cookie, id, { status: "READY" });
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe("INVALID_STATUS_TRANSITION");

    // Cozinha prepara; versão antiga é recusada.
    expect((await move(shop, kitchen.cookie, id, { status: "PREPARING", expectedVersion: 1 })).status).toBe(200);
    const stale = await move(shop, kitchen.cookie, id, { status: "READY", expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("ORDER_VERSION_CONFLICT");
    expect((await move(shop, kitchen.cookie, id, { status: "READY", expectedVersion: 2 })).status).toBe(200);

    // Entrega não é "retirada": precisa sair para entrega antes.
    expect((await move(shop, kitchen.cookie, id, { status: "OUT_FOR_DELIVERY" })).status).toBe(403);
    expect((await move(shop, attendant.cookie, id, { status: "DELIVERED" })).status).toBe(409);
    // Fase 5: sair para entrega exige entregador atribuído.
    const noCourier = await move(shop, attendant.cookie, id, { status: "OUT_FOR_DELIVERY" });
    expect(noCourier.status).toBe(409);
    expect(noCourier.body.error.code).toBe("COURIER_REQUIRED");
    expect((await assignCourier(shop, id, await createCourier(shop), attendant.cookie)).status).toBe(200);
    expect((await move(shop, attendant.cookie, id, { status: "OUT_FOR_DELIVERY" })).status).toBe(200);
    const delivered = await move(shop, attendant.cookie, id, { status: "DELIVERED" });
    expect(delivered.body.data).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID", allowedTransitions: [] });
    expect(delivered.body.data.history.map((entry: { toStatus: string; actorName: string }) => `${entry.toStatus}:${entry.actorName}`)).toEqual([
      "PLACED:Cliente",
      `CONFIRMED:Membro ATTENDANT`,
      `PREPARING:Membro KITCHEN`,
      `READY:Membro KITCHEN`,
      `OUT_FOR_DELIVERY:Membro ATTENDANT`,
      `DELIVERED:Membro ATTENDANT`,
    ]);
    expect(delivered.body.data.payments).toEqual([expect.objectContaining({ provider: "MANUAL", method: "CASH", status: "APPROVED", amount: "50.00" })]);
    expect(delivered.body.data.delivery).toMatchObject({ status: "DELIVERED", zoneName: "Zona Sul", fee: "7.00" });

    // Estado final: nada mais muda.
    expect((await move(shop, shop.tenant.cookie, id, { status: "CANCELED", reason: "teste" })).status).toBe(409);
    const tracked = await guest.track(token);
    expect(tracked.body.data.timeline.map((entry: { status: string }) => entry.status)).toEqual(["PLACED", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });

  it("retirada: READY → DELIVERED; recusa e cancelamento exigem motivo e devolvem o estoque", async () => {
    const shop = await openShop("retirada");
    const pickup = await orderFor(shop, "PICKUP");
    for (const status of ["CONFIRMED", "PREPARING", "READY"]) {
      expect((await move(shop, shop.tenant.cookie, pickup.id, { status })).status).toBe(200);
    }
    expect((await move(shop, shop.tenant.cookie, pickup.id, { status: "OUT_FOR_DELIVERY" })).status).toBe(409);
    expect((await move(shop, shop.tenant.cookie, pickup.id, { status: "DELIVERED" })).body.data.status).toBe("DELIVERED");

    const rejected = await orderFor(shop, "PICKUP", "198.51.100.31");
    const stock = async () => (await asTenant(owner, shop.tenant.tenantId).product.findUniqueOrThrow({ where: { id: shop.soda } })).stockQuantity;
    expect(await stock()).toBe(1);
    expect((await move(shop, shop.tenant.cookie, rejected.id, { status: "REJECTED" })).status).toBe(400);
    const done = await move(shop, shop.tenant.cookie, rejected.id, { status: "REJECTED", reason: "Fora do horário" });
    expect(done.body.data).toMatchObject({ status: "REJECTED", cancellationReason: "Fora do horário", paymentStatus: "CANCELED" });
    expect(await stock()).toBe(2);

    const canceled = await orderFor(shop, "DELIVERY", "198.51.100.32");
    await move(shop, shop.tenant.cookie, canceled.id, { status: "CONFIRMED" });
    const result = await move(shop, shop.tenant.cookie, canceled.id, { status: "CANCELED", reason: "Cliente desistiu por telefone" });
    expect(result.body.data).toMatchObject({ status: "CANCELED", delivery: { status: "CANCELED" } });
    expect(await stock()).toBe(2);
  });

  it("visibilidade: cozinha vê o pedido sem telefone/endereço; entregador não vê pedidos não atribuídos; outra empresa → 404", async () => {
    const shop = await openShop("visibilidade");
    const other = await openShop("outra-empresa");
    const { id } = await orderFor(shop);

    const full = await call(orderGet, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, orderId: id } });
    expect(full.body.data.customer).toMatchObject({ name: "Maria Souza", phone: "+5521999998888" });
    expect(full.body.data.delivery.address).toMatchObject({ street: "Rua das Laranjeiras", number: "120", reference: "Em frente à padaria" });

    const kitchen = await memberWithRole(shop.tenant.tenantId, "KITCHEN", shop.tenant.storeId);
    const kitchenView = await call(orderGet, "GET", "/x", { cookie: kitchen.cookie, params: { storeId: shop.tenant.storeId, orderId: id } });
    expect(kitchenView.body.data.customer.phone).toBeNull();
    expect(kitchenView.body.data.delivery).toMatchObject({ district: "laranjeiras", address: null });
    expect(kitchenView.body.data.payments).toEqual([]); // sem payments.read
    expect(kitchenView.body.data.allowedTransitions).toEqual([]); // PLACED: cozinha ainda não atua

    const courier = await memberWithRole(shop.tenant.tenantId, "DELIVERY", shop.tenant.storeId);
    expect((await call(ordersList, "GET", "/x", { cookie: courier.cookie, params: { storeId: shop.tenant.storeId } })).body.data).toEqual([]);
    expect((await call(orderGet, "GET", "/x", { cookie: courier.cookie, params: { storeId: shop.tenant.storeId, orderId: id } })).status).toBe(404);

    // Dono de outra empresa: nem na loja alheia, nem com o ID na própria loja.
    expect((await call(orderGet, "GET", "/x", { cookie: other.tenant.cookie, params: { storeId: shop.tenant.storeId, orderId: id } })).status).toBe(404);
    expect((await call(orderGet, "GET", "/x", { cookie: other.tenant.cookie, params: { storeId: other.tenant.storeId, orderId: id } })).status).toBe(404);
    expect((await move(other, other.tenant.cookie, id, { status: "CONFIRMED" })).status).toBe(404);
    expect((await call(ordersList, "GET", "/x", { cookie: other.tenant.cookie, params: { storeId: other.tenant.storeId } })).body.data).toEqual([]);
  });

  it("lista com filtros, ações permitidas por papel e paginação", async () => {
    const shop = await openShop("lista");
    const first = await orderFor(shop, "PICKUP", "198.51.100.41");
    await orderFor(shop, "DELIVERY", "198.51.100.42");
    await move(shop, shop.tenant.cookie, first.id, { status: "REJECTED", reason: "teste" });
    const list = (query: Record<string, string>, cookie = shop.tenant.cookie) =>
      call(ordersList, "GET", "/x", { cookie, params: { storeId: shop.tenant.storeId }, query });

    const active = await list({ status: "active" });
    expect(active.body.data.map((order: { number: number }) => order.number)).toEqual([2]);
    expect(active.body.data[0]).toMatchObject({ customerName: "Maria Souza", district: "laranjeiras", itemsCount: 2, total: "50.00", allowedTransitions: ["CONFIRMED", "REJECTED", "CANCELED"] });
    expect((await list({ status: "finished" })).body.data.map((order: { number: number }) => order.number)).toEqual([1]);
    expect((await list({ fulfillmentType: "PICKUP" })).body.meta.total).toBe(1);
    expect((await list({ q: "maria", sort: "number", pageSize: "1" })).body).toMatchObject({ meta: { total: 2, totalPages: 2 }, data: [{ number: 1 }] });
    expect((await list({ status: "QUALQUER" })).status).toBe(400);

    const kitchen = await memberWithRole(shop.tenant.tenantId, "KITCHEN", shop.tenant.storeId);
    expect((await list({ status: "active" }, kitchen.cookie)).body.data[0].allowedTransitions).toEqual([]);
  });
});

describe("clientes, configurações e zonas de entrega", () => {
  it("clientes: só quem pediu na loja; busca por nome/telefone; detalhe com endereços e pedidos; cozinha sem acesso", async () => {
    const shop = await openShop("clientes");
    await orderFor(shop);
    const list = await call(customersList, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, query: { q: "99999" } });
    expect(list.body.data).toEqual([expect.objectContaining({ name: "Maria Souza", phone: "+5521999998888", ordersCount: 1, totalSpent: "50.00" })]);
    const detail = await call(customerGet, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, customerId: list.body.data[0].id } });
    expect(detail.body.data.addresses).toEqual([expect.objectContaining({ street: "Rua das Laranjeiras", district: "laranjeiras" })]);
    expect(detail.body.data.recentOrders).toHaveLength(1);

    const kitchen = await memberWithRole(shop.tenant.tenantId, "KITCHEN", shop.tenant.storeId);
    expect((await call(customersList, "GET", "/x", { cookie: kitchen.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(403);

    // Outra loja da mesma empresa não lista o cliente (nenhum pedido lá).
    const other = await openShop("clientes-outra");
    expect((await call(customerGet, "GET", "/x", { cookie: other.tenant.cookie, params: { storeId: other.tenant.storeId, customerId: list.body.data[0].id } })).status).toBe(404);
  });

  it("configurações: entrega ou retirada obrigatória, só pagamentos presenciais, avisos de configuração", async () => {
    const shop = await openShop("config");
    expect((await updateSettings(shop, { acceptsDelivery: false, acceptsPickup: false })).body.error.code).toBe("FULFILLMENT_REQUIRED");
    expect((await updateSettings(shop, { acceptedPaymentMethods: ["PIX_ONLINE"] })).status).toBe(400);
    expect((await updateSettings(shop, { acceptedPaymentMethods: [] })).status).toBe(400);
    const updated = await updateSettings(shop, { deliveryFeeMode: "DISTANCE", minimumOrderAmount: "25,50", pickupInstructions: "Balcão lateral" });
    expect(updated.body.data).toMatchObject({ deliveryFeeMode: "DISTANCE", minimumOrderAmount: "25.50", pickupInstructions: "Balcão lateral" });
    expect(updated.body.data.warnings).toEqual([
      "Nenhuma zona de entrega por raio ativa: os clientes não conseguirão pedir entrega.",
      "Cobrança por distância exige as coordenadas da loja (edite os dados da loja).",
    ]);
    const attendant = await memberWithRole(shop.tenant.tenantId, "ATTENDANT", shop.tenant.storeId);
    expect((await call(settingsGet, "GET", "/x", { cookie: attendant.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(200);
    expect((await call((await import("@/app/api/v1/stores/[storeId]/settings/route")).PATCH, "PATCH", "/x", { cookie: attendant.cookie, params: { storeId: shop.tenant.storeId }, body: { autoAcceptOrders: true } })).status).toBe(403);
  });

  it("zonas: bairro repetido em outra zona ativa → 409; edição revalida; exclusão lógica tira a zona do checkout", async () => {
    const shop = await openShop("zonas");
    const auth = { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId } };
    const conflict = await call(zonesPost, "POST", "/x", {
      ...auth,
      body: { type: "NEIGHBORHOOD", name: "Outra", neighborhoods: ["LARANJEIRAS"], fee: "3.00", estimatedMinMinutes: 10, estimatedMaxMinutes: 20 },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("NEIGHBORHOOD_CONFLICT");
    const otherCity = await call(zonesPost, "POST", "/x", {
      ...auth,
      body: { type: "NEIGHBORHOOD", name: "Niterói", neighborhoods: ["Laranjeiras", "Icaraí", "icarai"], city: "Niterói", fee: "9.00", estimatedMinMinutes: 40, estimatedMaxMinutes: 60 },
    });
    expect(otherCity.status).toBe(201);
    expect(otherCity.body.data.neighborhoods).toEqual(["Laranjeiras", "Icaraí"]);
    expect((await call(zonesPost, "POST", "/x", { ...auth, body: { type: "RADIUS", name: "Raio", fee: "5.00", estimatedMinMinutes: 10, estimatedMaxMinutes: 20 } })).status).toBe(400);

    const zoneParams = { storeId: shop.tenant.storeId, zoneId: shop.zoneId };
    expect((await call(zonePatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: zoneParams, body: { estimatedMaxMinutes: 5 } })).status).toBe(400);
    expect((await call(zonePatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: zoneParams, body: { maxDistanceKm: "3" } })).status).toBe(400);
    expect((await call(zonePatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: zoneParams, body: { fee: "8.50" } })).body.data.fee).toBe("8.50");

    const kitchen = await memberWithRole(shop.tenant.tenantId, "KITCHEN", shop.tenant.storeId);
    expect((await call(zoneDelete, "DELETE", "/x", { cookie: kitchen.cookie, params: zoneParams })).status).toBe(403);
    expect((await call(zoneDelete, "DELETE", "/x", { cookie: shop.tenant.cookie, params: zoneParams })).status).toBe(204);
    expect((await call(zonesList, "GET", "/x", auth)).body.data.map((zone: { name: string }) => zone.name)).toEqual(["Niterói"]);

    const guest = new Guest(shop.slug);
    await guest.add({ productId: shop.soda });
    const preview = await guest.preview({ fulfillmentType: "DELIVERY", address: { street: "Rua X", number: "1", district: "Laranjeiras", city: "Rio de Janeiro", state: "RJ" } });
    expect(preview.body.data.issues[0].code).toBe("OUT_OF_DELIVERY_AREA");
  });
});
