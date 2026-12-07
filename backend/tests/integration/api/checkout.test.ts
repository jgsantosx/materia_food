import { describe, expect, it } from "vitest";

import { GET as menuRoute } from "@/app/api/v1/public/stores/[slug]/menu/route";
import { POST as zonesPost } from "@/app/api/v1/stores/[storeId]/delivery-zones/route";
import { PATCH as productPatch } from "@/app/api/v1/stores/[storeId]/products/[productId]/route";
import { PATCH as storePatch } from "@/app/api/v1/stores/[storeId]/route";
import { getPrisma } from "@/shared/database/prisma";

import { call } from "../helpers/api";
import { useApiTestEnvironment } from "../helpers/actors";
import { asTenant, createOwnerClient } from "../helpers/db";
import { ADDRESS, burgerWithBacon, CUSTOMER, Guest, openShop, placeDeliveryOrder, updateSettings, type Shop } from "../helpers/shop";

useApiTestEnvironment();

const owner = createOwnerClient();

async function stockOf(shop: Shop, productId: string): Promise<number | null> {
  const product = await asTenant(owner, shop.tenant.tenantId).product.findUnique({ where: { id: productId }, select: { stockQuantity: true } });
  return product?.stockQuantity ?? null;
}

describe("checkout sem conta", () => {
  it("revisão: valores calculados no servidor, taxa por bairro (sem acento/caixa), frete grátis e impedimentos", async () => {
    const shop = await openShop("revisao");
    const guest = new Guest(shop.slug);
    await guest.add(burgerWithBacon(shop, 2)); // 74,00
    await guest.add({ productId: shop.soda }); // 6,00

    const delivery = await guest.preview({ fulfillmentType: "DELIVERY", address: { ...ADDRESS, district: "LARANJEIRAS" }, paymentMethod: "CASH" });
    expect(delivery.body.data).toMatchObject({
      subtotal: "80.00",
      deliveryFee: "7.00",
      discountTotal: "0.00",
      total: "87.00",
      estimatedMinutes: 30 + 45,
      deliveryZone: { name: "Zona Sul", estimatedMinMinutes: 30, estimatedMaxMinutes: 45 },
      canPlaceOrder: true,
      issues: [],
    });
    const accents = await guest.preview({ fulfillmentType: "DELIVERY", address: { ...ADDRESS, district: "sao cristovao" } });
    expect(accents.body.data.deliveryFee).toBe("7.00");

    const pickup = await guest.preview({ fulfillmentType: "PICKUP" });
    expect(pickup.body.data).toMatchObject({ deliveryFee: "0.00", total: "80.00", deliveryZone: null, issues: [] });

    const outside = await guest.preview({ fulfillmentType: "DELIVERY", address: { ...ADDRESS, district: "Centro" } });
    expect(outside.body.data.issues).toEqual([{ code: "OUT_OF_DELIVERY_AREA", message: "A loja não entrega neste endereço." }]);
    expect(outside.body.data.canPlaceOrder).toBe(false);

    const online = await guest.preview({ fulfillmentType: "PICKUP", paymentMethod: "PIX_ONLINE" });
    expect(online.body.data.issues[0].code).toBe("PAYMENT_METHOD_UNAVAILABLE");
    const change = await guest.preview({ fulfillmentType: "PICKUP", paymentMethod: "CASH", changeFor: "50.00" });
    expect(change.body.data.issues[0].code).toBe("CHANGE_TOO_LOW");
    expect((await guest.preview({ fulfillmentType: "PICKUP", paymentMethod: "CARD_IN_PERSON", changeFor: "100.00" })).status).toBe(400);
    expect((await guest.preview({ fulfillmentType: "DELIVERY" })).status).toBe(400); // endereço obrigatório

    // Frete grátis a partir de 150,00.
    await guest.add(burgerWithBacon(shop, 2)); // +74,00 = 154,00
    const free = await guest.preview({ fulfillmentType: "DELIVERY", address: ADDRESS });
    expect(free.body.data).toMatchObject({ subtotal: "154.00", deliveryFee: "0.00", total: "154.00" });

    // Pedido mínimo da loja e loja pausada.
    expect((await updateSettings(shop, { minimumOrderAmount: "200.00" })).status).toBe(200);
    expect((await guest.preview({ fulfillmentType: "PICKUP" })).body.data.issues[0]).toEqual({
      code: "MINIMUM_ORDER_NOT_MET",
      message: "O pedido mínimo é de R$ 200,00 (sem a taxa de entrega).",
    });
    await updateSettings(shop, { minimumOrderAmount: "0", isOrderingEnabled: false });
    expect((await guest.preview({ fulfillmentType: "PICKUP" })).body.data.issues[0].code).toBe("STORE_CLOSED");
    await updateSettings(shop, { isOrderingEnabled: true, acceptsPickup: false });
    expect((await guest.preview({ fulfillmentType: "PICKUP" })).body.data.issues[0].code).toBe("FULFILLMENT_UNAVAILABLE");
  });

  it("cria o pedido com snapshot, cliente por telefone, endereço, pagamento presencial e histórico; o carrinho é consumido", async () => {
    const shop = await openShop("pedido");
    const guest = new Guest(shop.slug);
    await guest.add(burgerWithBacon(shop, 2, "sem cebola"));
    await guest.add({ productId: shop.soda, quantity: 2 });

    const response = await placeDeliveryOrder(guest, { paymentMethod: "CASH", changeFor: "100.00", notes: "Interfone 301" });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const { order, trackingToken, replayed } = response.body.data;
    expect(replayed).toBe(false);
    expect(trackingToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(order).toMatchObject({
      number: 1,
      status: "PLACED",
      fulfillmentType: "DELIVERY",
      paymentMethod: "CASH",
      paymentStatus: "PENDING",
      customerFirstName: "Maria",
      subtotal: "86.00",
      deliveryFee: "7.00",
      total: "93.00",
      changeFor: "100.00",
      notes: "Interfone 301",
      deliveryArea: { district: "laranjeiras", city: "Rio de Janeiro" },
      canCancel: true,
    });
    expect(order.items[0]).toMatchObject({ name: "X-Burger", quantity: 2, unitPrice: "28.00", optionsTotal: "9.00", totalPrice: "74.00", notes: "sem cebola" });
    // Acompanhamento público sem dados pessoais.
    const raw = JSON.stringify(order);
    for (const secret of ["99999", "Souza", "Rua das Laranjeiras", "apto 301", "padaria", "XB-1"]) expect(raw).not.toContain(secret);

    // Carrinho consumido, estoque baixado, cliente e endereço registrados.
    expect((await guest.cart()).body.data.items).toEqual([]);
    expect(await stockOf(shop, shop.soda)).toBe(1);
    const db = asTenant(owner, shop.tenant.tenantId);
    const customers = await db.customer.findMany();
    expect(customers).toHaveLength(1);
    expect(customers[0]).toMatchObject({ name: "Maria Souza", phone: "+5521999998888" });
    expect(await db.address.count()).toBe(1);
    const saved = await db.order.findFirstOrThrow({ include: { items: { include: { options: true } }, statusHistory: true, payments: true, delivery: true } });
    expect(saved.customerPhone).toBe("+5521999998888");
    expect(saved.items.find((item) => item.productName === "X-Burger")?.options.map((option) => [option.groupName, option.optionName, option.unitPrice.toFixed(2), option.quantity])).toEqual([
      ["Ponto da carne", "Ao ponto", "0.00", 1],
      ["Adicionais", "Bacon", "4.50", 2],
    ]);
    expect(saved.statusHistory.map((entry) => [entry.fromStatus, entry.toStatus, entry.actorType])).toEqual([[null, "PLACED", "CUSTOMER"]]);
    expect(saved.payments.map((payment) => [payment.provider, payment.method, payment.status, payment.amount.toFixed(2)])).toEqual([["MANUAL", "CASH", "PENDING", "93.00"]]);
    expect(saved.delivery).toMatchObject({ district: "laranjeiras", state: "RJ", postalCode: "22240003", deliveryZoneId: shop.zoneId });

    // Snapshot: mudar o catálogo depois não altera o pedido.
    await call(productPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, productId: shop.burger }, body: { name: "Burger Novo", price: "99.00", promotionalPrice: null } });
    const tracked = await guest.track(trackingToken);
    expect(tracked.body.data.items[0]).toMatchObject({ name: "X-Burger", unitPrice: "28.00" });

    // Segundo pedido com o mesmo telefone em outro formato: mesmo cliente, número sequencial.
    const second = new Guest(shop.slug, "198.51.100.77");
    await second.add({ productId: shop.soda });
    const again = await second.checkout({ fulfillmentType: "PICKUP", paymentMethod: "PIX_IN_PERSON", customer: { name: "Outro Nome", phone: "+55 21 99999-8888" }, expectedTotal: "6.00" });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.data.order.number).toBe(2);
    expect(await db.customer.count()).toBe(1);
    expect((await db.customer.findFirstOrThrow()).name).toBe("Maria Souza"); // cadastro não é sobrescrito
  });

  it("total divergente do servidor → 409 TOTAL_CHANGED, sem criar pedido", async () => {
    const shop = await openShop("total");
    const guest = new Guest(shop.slug);
    await guest.add({ productId: shop.soda });
    const response = await guest.checkout({ fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: "1.00" });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("TOTAL_CHANGED");
    expect(response.body.error.details).toMatchObject({ expectedTotal: "1.00", total: "6.00" });
    expect(await asTenant(owner, shop.tenant.tenantId).order.count()).toBe(0);
    expect((await guest.cart()).body.data.items).toHaveLength(1);
    expect(await stockOf(shop, shop.soda)).toBe(3);
  });

  it("idempotência: mesma chave devolve o mesmo pedido e token; chave reaproveitada com outro corpo → 409; chave ausente → 400", async () => {
    const shop = await openShop("idempotente");
    const guest = new Guest(shop.slug);
    await guest.add({ productId: shop.soda });
    const key = crypto.randomUUID();
    const body = { fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: "6.00" };

    expect((await guest.checkout(body, null)).status).toBe(400);
    expect((await guest.checkout(body, "curta")).status).toBe(400);

    const first = await guest.checkout(body, key);
    expect(first.status).toBe(201);
    const retry = await guest.checkout(body, key);
    expect(retry.status).toBe(200);
    expect(retry.headers.get("idempotent-replayed")).toBe("true");
    expect(retry.body.data).toMatchObject({ replayed: true, trackingToken: first.body.data.trackingToken });
    expect(retry.body.data.order.number).toBe(first.body.data.order.number);

    const different = await guest.checkout({ ...body, notes: "outra coisa" }, key);
    expect(different.status).toBe(409);
    expect(different.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");

    // Outro visitante com a mesma chave não recupera o pedido alheio.
    const stranger = new Guest(shop.slug, "198.51.100.99");
    await stranger.add({ productId: shop.soda });
    expect((await stranger.checkout(body, key)).status).toBe(409);

    expect(await asTenant(owner, shop.tenant.tenantId).order.count()).toBe(1);
  });

  it("concorrência: envios simultâneos (mesma chave ou chaves diferentes) do mesmo carrinho geram UM pedido", async () => {
    const shop = await openShop("concorrente");
    const guest = new Guest(shop.slug);
    await guest.add({ productId: shop.soda });
    const body = { fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: "6.00" };

    const key = crypto.randomUUID();
    const sameKey = await Promise.all([guest.checkout(body, key), guest.checkout(body, key), guest.checkout(body, key)]);
    expect(sameKey.map((response) => response.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(sameKey.map((response) => response.body.data.trackingToken)).size).toBe(1);

    await guest.add({ productId: shop.soda });
    const differentKeys = await Promise.all([guest.checkout(body), guest.checkout(body)]);
    expect(differentKeys.map((response) => response.status).sort()).toEqual([201, 422]);
    expect(differentKeys.find((response) => response.status === 422)?.body.error.code).toBe("CART_EMPTY");
    expect(await asTenant(owner, shop.tenant.tenantId).order.count()).toBe(2);
  });

  it("estoque: dois visitantes disputando a última unidade → um pedido; o cardápio público reflete a baixa na hora", async () => {
    const shop = await openShop("ultima-unidade");
    await call(productPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, productId: shop.soda }, body: { stockQuantity: 1 } });
    const menuSoda = async () => {
      const menu = await call(menuRoute, "GET", "/x", { params: { slug: shop.slug } });
      return menu.body.data.categories[0].products.find((product: { name: string }) => product.name === "Refrigerante");
    };
    expect((await menuSoda()).isAvailable).toBe(true); // popula o cache

    const ana = new Guest(shop.slug, "198.51.100.1");
    const bia = new Guest(shop.slug, "198.51.100.2");
    await ana.add({ productId: shop.soda });
    await bia.add({ productId: shop.soda });
    const body = { fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: "6.00" };
    const results = await Promise.all([ana.checkout(body), bia.checkout(body)]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 422]);
    expect(results.find((response) => response.status === 422)?.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(await stockOf(shop, shop.soda)).toBe(0);
    expect((await menuSoda()).isAvailable).toBe(false); // cache invalidado pela baixa de estoque
  });

  it("taxa por distância: usa a localização do cliente e a menor zona que cobre; aceite automático confirma o pedido", async () => {
    const shop = await openShop("distancia");
    await call(storePatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, body: { latitude: "-22.906847", longitude: "-43.172897" } });
    const zone = (body: Record<string, unknown>) =>
      call(zonesPost, "POST", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, body: { type: "RADIUS", estimatedMinMinutes: 20, estimatedMaxMinutes: 40, ...body } });
    expect((await zone({ name: "Até 3 km", maxDistanceKm: "3", fee: "5.00" })).status).toBe(201);
    expect((await zone({ name: "Até 8 km", maxDistanceKm: "8", fee: "10.00" })).status).toBe(201);
    expect((await updateSettings(shop, { deliveryFeeMode: "DISTANCE", autoAcceptOrders: true })).status).toBe(200);

    const guest = new Guest(shop.slug);
    await guest.add({ productId: shop.soda });
    const noLocation = await guest.preview({ fulfillmentType: "DELIVERY", address: ADDRESS });
    expect(noLocation.body.data.issues[0].code).toBe("LOCATION_REQUIRED");
    // ~2 km do ponto da loja.
    const near = await guest.preview({ fulfillmentType: "DELIVERY", address: { ...ADDRESS, latitude: "-22.925000", longitude: "-43.175000" } });
    expect(near.body.data).toMatchObject({ deliveryFee: "5.00", deliveryZone: { name: "Até 3 km" } });
    // ~5,5 km.
    const mid = await guest.preview({ fulfillmentType: "DELIVERY", address: { ...ADDRESS, latitude: "-22.956000", longitude: "-43.175000" } });
    expect(mid.body.data).toMatchObject({ deliveryFee: "10.00", deliveryZone: { name: "Até 8 km" } });
    const far = await guest.preview({ fulfillmentType: "DELIVERY", address: { ...ADDRESS, latitude: "-23.100000", longitude: "-43.175000" } });
    expect(far.body.data.issues[0].code).toBe("OUT_OF_DELIVERY_AREA");

    const placed = await placeDeliveryOrder(guest, { address: { ...ADDRESS, latitude: "-22.925000", longitude: "-43.175000" } });
    expect(placed.status).toBe(201);
    expect(placed.body.data.order.status).toBe("CONFIRMED");
    const history = await asTenant(owner, shop.tenant.tenantId).orderStatusHistory.findMany({ orderBy: { createdAt: "asc" } });
    expect(history.map((entry) => [entry.toStatus, entry.actorType, entry.reason])).toEqual([
      ["PLACED", "CUSTOMER", null],
      ["CONFIRMED", "SYSTEM", "Aceite automático"],
    ]);
    const delivery = await asTenant(owner, shop.tenant.tenantId).delivery.findFirstOrThrow();
    expect(Number(delivery.distanceKm)).toBeGreaterThan(1.5);
    expect(Number(delivery.distanceKm)).toBeLessThan(2.5);
  });

  it("acompanhamento: token de outra loja ou inválido → 404; cliente cancela antes do aceite e o estoque volta", async () => {
    const shop = await openShop("acompanha");
    const other = await openShop("outra-acompanha");
    const guest = new Guest(shop.slug);
    await guest.add({ productId: shop.soda, quantity: 2 });
    const placed = await guest.checkout({ fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: "12.00" });
    const token = placed.body.data.trackingToken as string;
    expect(await stockOf(shop, shop.soda)).toBe(1);

    expect((await new Guest(other.slug).track(token)).status).toBe(404);
    expect((await guest.track("x".repeat(43))).status).toBe(404);
    expect((await guest.track("curto")).status).toBe(400);

    // Qualquer aparelho com o token acompanha (link compartilhado), sem dados pessoais.
    const elsewhere = await new Guest(shop.slug, "198.51.100.200").track(token);
    expect(elsewhere.body.data).toMatchObject({ number: 1, status: "PLACED", canCancel: true });

    const canceled = await guest.cancel(token, "Pedi errado");
    expect(canceled.status).toBe(200);
    expect(canceled.body.data).toMatchObject({ status: "CANCELED", canCancel: false, cancellationReason: "Pedi errado", paymentStatus: "CANCELED" });
    expect(await stockOf(shop, shop.soda)).toBe(3);
    expect((await guest.cancel(token)).status).toBe(409);
    const payment = await asTenant(owner, shop.tenant.tenantId).payment.findFirstOrThrow({ include: { events: { orderBy: { createdAt: "asc" } } } });
    expect(payment.status).toBe("CANCELED");
    expect(payment.events.map((event) => event.type)).toEqual(["payment.created", "payment.canceled"]);
  });

  it("guest session expirada não fecha pedido; produto que esgotou entre a revisão e o envio → 422 com o carrinho atualizado", async () => {
    const shop = await openShop("esgotou");
    const guest = new Guest(shop.slug);
    await guest.add({ productId: shop.soda });
    const preview = await guest.preview({ fulfillmentType: "PICKUP" });
    await call(productPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, productId: shop.soda }, body: { isAvailable: false } });
    const response = await guest.checkout({ fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: preview.body.data.total });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("CART_INVALID");
    expect(response.body.error.details.cart.items[0].issues[0].code).toBe("PRODUCT_UNAVAILABLE");

    await getPrisma().guestSession.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await guest.checkout({ fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: "6.00" });
    expect(expired.status).toBe(422);
    expect(expired.body.error.code).toBe("CART_EMPTY");
  });
});
