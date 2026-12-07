import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { DELETE as courierDelete, PATCH as courierPatch } from "@/app/api/v1/stores/[storeId]/couriers/[courierId]/route";
import { GET as candidatesGet } from "@/app/api/v1/stores/[storeId]/couriers/candidates/route";
import { GET as couriersList } from "@/app/api/v1/stores/[storeId]/couriers/route";
import { GET as eventsGet } from "@/app/api/v1/stores/[storeId]/events/route";
import { GET as orderGet } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/route";
import { POST as statusPost } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/status/route";
import { GET as ordersList } from "@/app/api/v1/stores/[storeId]/orders/route";

import { call, TEST_IP } from "../helpers/api";
import { memberWithRole, useApiTestEnvironment } from "../helpers/actors";
import { assignCourier, burgerWithBacon, createCourier, CUSTOMER, Guest, openShop, placeDeliveryOrder, type Shop } from "../helpers/shop";

useApiTestEnvironment();

let ipCounter = 40;
async function newOrder(shop: Shop, fulfillment: "DELIVERY" | "PICKUP" = "DELIVERY") {
  ipCounter += 1;
  const guest = new Guest(shop.slug, `198.51.100.${ipCounter}`);
  await guest.add(burgerWithBacon(shop));
  const placed =
    fulfillment === "DELIVERY"
      ? await placeDeliveryOrder(guest)
      : await guest.checkout({ fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: "37.00" });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  const list = await call(ordersList, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, query: { q: String(placed.body.data.order.number) } });
  return { id: list.body.data[0].id as string, token: placed.body.data.trackingToken as string, guest };
}

function move(shop: Shop, cookie: string, orderId: string, body: Record<string, unknown>) {
  return call(statusPost, "POST", "/x", { cookie, params: { storeId: shop.tenant.storeId, orderId }, body });
}

async function toReady(shop: Shop, orderId: string) {
  for (const status of ["CONFIRMED", "PREPARING", "READY"]) expect((await move(shop, shop.tenant.cookie, orderId, { status })).status).toBe(200);
}

describe("entregas: entregadores e atribuição", () => {
  it("fluxo completo com entregador vinculado: vê só o que é dele, sai, não entrega, volta, sai de novo e conclui", async () => {
    const shop = await openShop("entregas-fluxo");
    const rider = await memberWithRole(shop.tenant.tenantId, "DELIVERY", shop.tenant.storeId);
    const candidates = await call(candidatesGet, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId } });
    expect(candidates.body.data).toEqual([{ userId: rider.user.id, name: "Membro DELIVERY" }]);
    const riderCourier = await createCourier(shop, { name: "Rafa", userId: rider.user.id });
    const partner = await createCourier(shop, { name: "Parceiro", phone: "+5521977776666" });

    const mine = await newOrder(shop);
    const other = await newOrder(shop);
    const riderAuth = { cookie: rider.cookie, params: { storeId: shop.tenant.storeId } };
    expect((await call(ordersList, "GET", "/x", { ...riderAuth, query: { status: "active" } })).body.data).toEqual([]);

    await toReady(shop, mine.id);
    expect((await assignCourier(shop, mine.id, riderCourier)).body.data.delivery).toMatchObject({ status: "ASSIGNED", courier: { id: riderCourier, name: "Rafa" } });
    expect((await assignCourier(shop, other.id, partner)).status).toBe(200);

    // O entregador vê só o pedido dele, com endereço e telefone para entregar.
    const riderList = await call(ordersList, "GET", "/x", { ...riderAuth, query: { status: "active" } });
    expect(riderList.body.data.map((order: { id: string }) => order.id)).toEqual([mine.id]);
    expect(riderList.body.data[0]).toMatchObject({ allowedTransitions: ["OUT_FOR_DELIVERY"], delivery: { status: "ASSIGNED", courierName: "Rafa" } });
    const riderView = await call(orderGet, "GET", "/x", { cookie: rider.cookie, params: { storeId: shop.tenant.storeId, orderId: mine.id } });
    expect(riderView.body.data.customer.phone).toBe("+5521999998888");
    expect(riderView.body.data.delivery.address).toMatchObject({ street: "Rua das Laranjeiras", number: "120" });
    expect((await call(orderGet, "GET", "/x", { cookie: rider.cookie, params: { storeId: shop.tenant.storeId, orderId: other.id } })).status).toBe(404);
    expect((await move(shop, rider.cookie, other.id, { status: "OUT_FOR_DELIVERY" })).status).toBe(404);
    // Entregador não atribui nem cancela.
    expect((await assignCourier(shop, mine.id, partner, rider.cookie)).status).toBe(403);

    const out = await move(shop, rider.cookie, mine.id, { status: "OUT_FOR_DELIVERY" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.data.delivery).toMatchObject({ status: "PICKED_UP" });
    expect(out.body.data.allowedTransitions.sort()).toEqual(["DELIVERED", "READY"]);
    expect((await assignCourier(shop, mine.id, partner)).body.error.code).toBe("ASSIGNMENT_NOT_ALLOWED");

    // Não entregue: motivo obrigatório; o pedido volta à loja e a entrega fica FALHA.
    expect((await move(shop, rider.cookie, mine.id, { status: "READY" })).status).toBe(400);
    const back = await move(shop, rider.cookie, mine.id, { status: "READY", reason: "Cliente não atendeu" });
    expect(back.status).toBe(200);
    expect(back.body.data).toMatchObject({ status: "READY", delivery: { status: "FAILED", failureReason: "Cliente não atendeu" } });

    // Reatribui ao parceiro: o entregador vinculado deixa de ver o pedido.
    expect((await assignCourier(shop, mine.id, partner)).body.data.delivery).toMatchObject({ status: "ASSIGNED", courier: { name: "Parceiro" } });
    expect((await call(ordersList, "GET", "/x", { ...riderAuth, query: { status: "active" } })).body.data).toEqual([]);
    expect((await move(shop, shop.tenant.cookie, mine.id, { status: "OUT_FOR_DELIVERY" })).status).toBe(200);
    const done = await move(shop, shop.tenant.cookie, mine.id, { status: "DELIVERED" });
    expect(done.body.data).toMatchObject({ status: "DELIVERED", delivery: { status: "DELIVERED" } });
    expect(done.body.data.history.map((entry: { toStatus: string; reason: string | null }) => entry.toStatus)).toEqual([
      "PLACED",
      "CONFIRMED",
      "PREPARING",
      "READY",
      "OUT_FOR_DELIVERY",
      "READY",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
    const tracked = await mine.guest.track(mine.token);
    expect(tracked.body.data.status).toBe("DELIVERED");
  });

  it("regras de cadastro e atribuição", async () => {
    const shop = await openShop("entregas-regras");
    const attendant = await memberWithRole(shop.tenant.tenantId, "ATTENDANT", shop.tenant.storeId);
    const rider = await memberWithRole(shop.tenant.tenantId, "DELIVERY", shop.tenant.storeId);
    const auth = { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId } };

    // Vínculo só com membro de papel Entregador, uma vez.
    const wrongRole = await call(couriersList, "GET", "/x", auth);
    expect(wrongRole.status).toBe(200);
    const notRider = await createCourierRaw(shop, { name: "Errado", userId: attendant.user.id });
    expect(notRider.body.error.code).toBe("COURIER_USER_INVALID");
    const linked = await createCourier(shop, { name: "Rafa", userId: rider.user.id });
    expect((await createCourierRaw(shop, { name: "Rafa 2", userId: rider.user.id })).body.error.code).toBe("COURIER_USER_TAKEN");
    expect((await createCourierRaw(shop, { name: "Sem telefone", phone: "123" })).status).toBe(400);

    // Retirada não tem entregador; entregador inativo não recebe pedido; de outra empresa não existe.
    const pickup = await newOrder(shop, "PICKUP");
    expect((await assignCourier(shop, pickup.id, linked)).body.error.code).toBe("ASSIGNMENT_NOT_ALLOWED");
    const order = await newOrder(shop);
    expect((await call(courierPatch, "PATCH", "/x", { ...auth, params: { storeId: shop.tenant.storeId, courierId: linked }, body: { isActive: false } })).body.data.isActive).toBe(false);
    expect((await assignCourier(shop, order.id, linked)).body.error.code).toBe("COURIER_UNAVAILABLE");
    const foreign = await openShop("entregas-outra");
    const foreignCourier = await createCourier(foreign);
    expect((await assignCourier(shop, order.id, foreignCourier)).status).toBe(404);
    expect((await call(couriersList, "GET", "/x", { cookie: foreign.tenant.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(404);

    // Atendente atribui; com entrega em andamento o entregador não pode ser removido.
    await call(courierPatch, "PATCH", "/x", { ...auth, params: { storeId: shop.tenant.storeId, courierId: linked }, body: { isActive: true } });
    expect((await assignCourier(shop, order.id, linked, attendant.cookie)).status).toBe(200);
    const busy = await call(courierDelete, "DELETE", "/x", { ...auth, params: { storeId: shop.tenant.storeId, courierId: linked } });
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe("COURIER_BUSY");
    expect((await assignCourier(shop, order.id, null, attendant.cookie)).body.data.delivery).toMatchObject({ status: "PENDING", courier: null });
    expect((await call(courierDelete, "DELETE", "/x", { ...auth, params: { storeId: shop.tenant.storeId, courierId: linked } })).status).toBe(204);
    // O vínculo foi liberado: o mesmo membro pode ser cadastrado de novo.
    expect((await createCourierRaw(shop, { name: "Rafa de novo", userId: rider.user.id })).status).toBe(201);
    // Cozinha não vê entregadores.
    const kitchen = await memberWithRole(shop.tenant.tenantId, "KITCHEN", shop.tenant.storeId);
    expect((await call(couriersList, "GET", "/x", { cookie: kitchen.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(403);
  });
});

async function createCourierRaw(shop: Shop, body: Record<string, unknown>) {
  const { POST } = await import("@/app/api/v1/stores/[storeId]/couriers/route");
  return call(POST, "POST", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, body: { phone: "(21) 98888-1111", ...body } });
}

// -----------------------------------------------------------------------------
// Tempo real (SSE)
// -----------------------------------------------------------------------------

/** Abre o fluxo SSE como o navegador e coleta os eventos até `stop()`. */
async function openStream(shop: Shop, cookie: string) {
  const abort = new AbortController();
  const request = new NextRequest(new URL(`http://localhost:4000/api/v1/stores/${shop.tenant.storeId}/events`), {
    headers: { cookie, "x-forwarded-for": TEST_IP },
    signal: abort.signal,
  });
  const response = await eventsGet(request, { params: Promise.resolve({ storeId: shop.tenant.storeId }) });
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
  let buffer = "";
  const reader = response.body?.getReader();
  const pump = (async () => {
    if (!reader) return;
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let index: number;
      while ((index = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const event = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (event && data) events.push({ event, data: JSON.parse(data) as Record<string, unknown> });
      }
    }
  })();
  const waitFor = async (predicate: (entry: { event: string; data: Record<string, unknown> }) => boolean, timeoutMs = 3000) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const found = events.find(predicate);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return null;
  };
  return {
    response,
    events,
    waitFor,
    stop: async () => {
      abort.abort();
      await reader?.cancel().catch(() => undefined);
      await pump;
    },
  };
}

describe("entregas: tempo real (SSE)", () => {
  it("equipe recebe pedido novo e mudanças; entregador só os pedidos dele; sem dados do cliente no evento", async () => {
    const shop = await openShop("sse");
    const rider = await memberWithRole(shop.tenant.tenantId, "DELIVERY", shop.tenant.storeId);
    const courier = await createCourier(shop, { userId: rider.user.id });
    const staff = await openStream(shop, shop.tenant.cookie);
    const riderStream = await openStream(shop, rider.cookie);
    try {
      expect(staff.response.status).toBe(200);
      expect(staff.response.headers.get("content-type")).toContain("text/event-stream");
      expect(await staff.waitFor((entry) => entry.event === "ready")).not.toBeNull();

      const order = await newOrder(shop);
      const created = await staff.waitFor((entry) => entry.event === "order.created" && entry.data.orderId === order.id);
      expect(created?.data).toMatchObject({ type: "order.created", status: "PLACED", version: 0 });
      expect(Object.keys(created?.data ?? {}).sort()).toEqual(["at", "number", "orderId", "status", "storeId", "type", "version"]);

      await toReady(shop, order.id);
      expect(await staff.waitFor((entry) => entry.event === "order.updated" && entry.data.status === "READY")).not.toBeNull();
      // Antes da atribuição o entregador não recebe nada deste pedido.
      expect(riderStream.events.filter((entry) => entry.event.startsWith("order."))).toEqual([]);

      await assignCourier(shop, order.id, courier);
      expect(await riderStream.waitFor((entry) => entry.event === "order.updated" && entry.data.orderId === order.id)).not.toBeNull();
    } finally {
      await staff.stop();
      await riderStream.stop();
    }
  });

  it("exige sessão e acesso à loja", async () => {
    const shop = await openShop("sse-acesso");
    const outsider = await openShop("sse-intruso");
    const anonymous = await call(eventsGet, "GET", "/x", { params: { storeId: shop.tenant.storeId } });
    expect(anonymous.status).toBe(401);
    const foreign = await call(eventsGet, "GET", "/x", { cookie: outsider.tenant.cookie, params: { storeId: shop.tenant.storeId } });
    expect(foreign.status).toBe(404);
  });
});
