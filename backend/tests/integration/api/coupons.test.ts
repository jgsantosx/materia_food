import { describe, expect, it } from "vitest";

import { DELETE as couponDelete, GET as couponGet, PATCH as couponPatch } from "@/app/api/v1/stores/[storeId]/coupons/[couponId]/route";
import { GET as couponsList } from "@/app/api/v1/stores/[storeId]/coupons/route";
import { GET as orderGet } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/route";
import { POST as statusPost } from "@/app/api/v1/stores/[storeId]/orders/[orderId]/status/route";
import { GET as ordersList } from "@/app/api/v1/stores/[storeId]/orders/route";

import { call } from "../helpers/api";
import { memberWithRole, useApiTestEnvironment } from "../helpers/actors";
import { ADDRESS, burgerWithBacon, createCoupon, CUSTOMER, Guest, openShop, type Shop } from "../helpers/shop";

useApiTestEnvironment();

let ipCounter = 10;
function guestFor(shop: Shop): Guest {
  ipCounter += 1;
  return new Guest(shop.slug, `198.51.100.${ipCounter}`);
}

/** Carrinho padrão: 1 hambúrguer com bacon (37,00) + 2 refrigerantes (12,00) = 49,00. Entrega 7,00. */
async function fillCart(shop: Shop, guest = guestFor(shop)) {
  await guest.add(burgerWithBacon(shop));
  await guest.add({ productId: shop.soda, quantity: 2 });
  return guest;
}

const delivery = { fulfillmentType: "DELIVERY", address: ADDRESS, paymentMethod: "CASH" };

async function placeWith(guest: Guest, couponCode: string, customer = CUSTOMER) {
  const preview = await guest.preview({ ...delivery, couponCode });
  return guest.checkout({ ...delivery, couponCode, customer, expectedTotal: preview.body.data.total });
}

function couponState(shop: Shop, couponId: string) {
  return call(couponGet, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, couponId } });
}

describe("cupons: cálculo no servidor", () => {
  it("percentual com teto e valor mínimo: revisão, pedido, uso contado e devolvido no cancelamento", async () => {
    const shop = await openShop("cupom-percentual");
    const coupon = await createCoupon(shop, { code: " bem vindo10 ", discountType: "PERCENTAGE", discountValue: "10", maxDiscountAmount: "4.00", minimumOrderAmount: "30.00" });
    expect(coupon.status, JSON.stringify(coupon.body)).toBe(201);
    expect(coupon.body.data).toMatchObject({ code: "BEMVINDO10", state: "ACTIVE", usageCount: 0 });

    const guest = await fillCart(shop);
    // 10% de 49,00 = 4,90 → teto 4,00. Total = 49,00 − 4,00 + 7,00.
    const preview = await guest.preview({ ...delivery, couponCode: "bemvindo10" });
    expect(preview.body.data).toMatchObject({ subtotal: "49.00", discountTotal: "4.00", deliveryFee: "7.00", total: "52.00", coupon: { code: "BEMVINDO10", discount: "4.00" }, issues: [] });

    // O cliente não consegue impor desconto: o total enviado só serve para conferir.
    const forged = await guest.checkout({ ...delivery, couponCode: "BEMVINDO10", customer: CUSTOMER, expectedTotal: "10.00" });
    expect(forged.status).toBe(409);
    expect(forged.body.error.code).toBe("TOTAL_CHANGED");

    const placed = await guest.checkout({ ...delivery, couponCode: "BEMVINDO10", customer: CUSTOMER, expectedTotal: "52.00" });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    expect(placed.body.data.order).toMatchObject({ subtotal: "49.00", discountTotal: "4.00", total: "52.00", couponCode: "BEMVINDO10" });
    expect((await couponState(shop, coupon.body.data.id)).body.data.usageCount).toBe(1);

    const cancel = await guest.cancel(placed.body.data.trackingToken, "Desisti");
    expect(cancel.status).toBe(200);
    expect((await couponState(shop, coupon.body.data.id)).body.data.usageCount).toBe(0);
    // O pedido cancelado mantém o desconto registrado (histórico financeiro).
    expect(cancel.body.data).toMatchObject({ status: "CANCELED", discountTotal: "4.00", couponCode: "BEMVINDO10" });
  });

  it("valor fixo nunca passa do subtotal elegível; escopo por produto só desconta os itens escolhidos", async () => {
    const shop = await openShop("cupom-itens");
    await createCoupon(shop, { code: "REFRI5", discountType: "FIXED_AMOUNT", discountValue: "50.00", scope: "ITEMS", productIds: [shop.soda] });
    await createCoupon(shop, { code: "LANCHES20", discountType: "PERCENTAGE", discountValue: "20", scope: "ITEMS", categoryIds: [shop.categoryId] });
    const guest = await fillCart(shop);
    // Fixo de 50,00 em produto que soma 12,00 → desconto 12,00.
    expect((await guest.preview({ ...delivery, couponCode: "REFRI5" })).body.data).toMatchObject({ discountTotal: "12.00", total: "44.00" });
    // 20% da categoria inteira (49,00) = 9,80.
    expect((await guest.preview({ ...delivery, couponCode: "LANCHES20" })).body.data).toMatchObject({ discountTotal: "9.80", total: "46.20" });

    const onlyBurger = guestFor(shop);
    await onlyBurger.add(burgerWithBacon(shop));
    const notApplicable = await onlyBurger.preview({ ...delivery, couponCode: "REFRI5" });
    expect(notApplicable.body.data).toMatchObject({ discountTotal: "0.00", coupon: null, canPlaceOrder: false });
    expect(notApplicable.body.data.issues).toEqual([expect.objectContaining({ code: "COUPON_NOT_APPLICABLE" })]);
  });

  it("cupom inexistente, de outra loja, inativo, vencido, ainda não válido e abaixo do mínimo", async () => {
    const shop = await openShop("cupom-invalidos");
    const other = await openShop("cupom-outra-loja");
    await createCoupon(other, { code: "OUTRALOJA", discountType: "PERCENTAGE", discountValue: "50" });
    await createCoupon(shop, { code: "INATIVO", discountType: "PERCENTAGE", discountValue: "10", isActive: false });
    await createCoupon(shop, { code: "VENCIDO", discountType: "PERCENTAGE", discountValue: "10", startsAt: "2026-01-01T00:00:00-03:00", expiresAt: "2026-02-01T00:00:00-03:00" });
    await createCoupon(shop, { code: "FUTURO", discountType: "PERCENTAGE", discountValue: "10", startsAt: "2099-01-01T00:00:00-03:00" });
    await createCoupon(shop, { code: "MINIMO100", discountType: "FIXED_AMOUNT", discountValue: "10.00", minimumOrderAmount: "100.00" });
    const guest = await fillCart(shop);
    const issue = async (couponCode: string) => (await guest.preview({ ...delivery, couponCode })).body.data.issues.map((entry: { code: string }) => entry.code);
    expect(await issue("NAOEXISTE")).toEqual(["COUPON_NOT_FOUND"]);
    expect(await issue("OUTRALOJA")).toEqual(["COUPON_NOT_FOUND"]);
    expect(await issue("INATIVO")).toEqual(["COUPON_INACTIVE"]);
    expect(await issue("VENCIDO")).toEqual(["COUPON_EXPIRED"]);
    expect(await issue("FUTURO")).toEqual(["COUPON_NOT_STARTED"]);
    expect(await issue("MINIMO100")).toEqual(["COUPON_MINIMUM_NOT_MET"]);
    const blocked = await guest.checkout({ ...delivery, couponCode: "VENCIDO", customer: CUSTOMER, expectedTotal: "56.00" });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe("COUPON_EXPIRED");
  });
});

describe("cupons: limites de uso", () => {
  it("limite por cliente (telefone): segunda compra é recusada na criação do pedido", async () => {
    const shop = await openShop("cupom-por-cliente");
    await createCoupon(shop, { code: "PRIMEIRACOMPRA", discountType: "FIXED_AMOUNT", discountValue: "5.00", usageLimitPerCustomer: 1 });
    expect((await placeWith(await fillCart(shop), "PRIMEIRACOMPRA")).status).toBe(201);

    const again = await fillCart(shop);
    // A revisão não consulta histórico por telefone (não revela quem já comprou)...
    expect((await again.preview({ ...delivery, couponCode: "PRIMEIRACOMPRA" })).body.data.issues).toEqual([]);
    // ...mas o pedido confere com o cliente identificado.
    const second = await placeWith(again, "PRIMEIRACOMPRA", { name: "Maria S.", phone: "+55 21 99999-8888" });
    expect(second.status).toBe(422);
    expect(second.body.error.code).toBe("COUPON_CUSTOMER_LIMIT");
    // Outro telefone pode usar.
    expect((await placeWith(again, "PRIMEIRACOMPRA", { name: "João", phone: "(21) 97777-6666" })).status).toBe(201);
  });

  it("último uso disputado por dois pedidos simultâneos: só um leva", async () => {
    const shop = await openShop("cupom-corrida");
    const coupon = await createCoupon(shop, { code: "ULTIMO", discountType: "FIXED_AMOUNT", discountValue: "5.00", usageLimit: 1 });
    // Só hambúrguer: o estoque do refrigerante (3) não pode decidir a disputa.
    const [a, b] = [guestFor(shop), guestFor(shop)];
    await a.add(burgerWithBacon(shop));
    await b.add(burgerWithBacon(shop));
    const [previewA, previewB] = await Promise.all([a.preview({ ...delivery, couponCode: "ULTIMO" }), b.preview({ ...delivery, couponCode: "ULTIMO" })]);
    const results = await Promise.all([
      a.checkout({ ...delivery, couponCode: "ULTIMO", customer: { name: "Ana", phone: "(21) 91111-1111" }, expectedTotal: previewA.body.data.total }),
      b.checkout({ ...delivery, couponCode: "ULTIMO", customer: { name: "Bia", phone: "(21) 92222-2222" }, expectedTotal: previewB.body.data.total }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 422]);
    expect(results.find((result) => result.status === 422)?.body.error.code).toBe("COUPON_USAGE_LIMIT");
    const state = await couponState(shop, coupon.body.data.id);
    expect(state.body.data).toMatchObject({ usageCount: 1, state: "EXHAUSTED" });
  });

  it("recusa do pedido pela loja também devolve o uso", async () => {
    const shop = await openShop("cupom-recusa");
    const coupon = await createCoupon(shop, { code: "VOLTA", discountType: "FIXED_AMOUNT", discountValue: "5.00", usageLimit: 1 });
    const placed = await placeWith(await fillCart(shop), "VOLTA");
    expect(placed.status).toBe(201);
    const list = await call(ordersList, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId }, query: { status: "active" } });
    const orderId = list.body.data[0].id as string;
    expect(list.body.data[0]).toMatchObject({ couponCode: "VOLTA", discountTotal: "5.00" });
    const rejected = await call(statusPost, "POST", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, orderId }, body: { status: "REJECTED", reason: "Sem entregador" } });
    expect(rejected.status).toBe(200);
    expect((await couponState(shop, coupon.body.data.id)).body.data).toMatchObject({ usageCount: 0, state: "ACTIVE" });
    expect((await call(orderGet, "GET", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, orderId } })).body.data.couponCode).toBe("VOLTA");
  });
});

describe("cupons: cadastro", () => {
  it("código único, regras entre campos, limite abaixo do uso, exclusão com e sem uso; só quem gerencia cupons", async () => {
    const shop = await openShop("cupom-cadastro");
    const auth = { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId } };
    const first = await createCoupon(shop, { code: "PROMO", discountType: "FIXED_AMOUNT", discountValue: "5.00" });
    expect((await createCoupon(shop, { code: "promo", discountType: "PERCENTAGE", discountValue: "10" })).body.error.code).toBe("COUPON_CODE_TAKEN");
    expect((await createCoupon(shop, { code: "X", discountType: "PERCENTAGE", discountValue: "10" })).status).toBe(400);
    expect((await createCoupon(shop, { code: "MUITO", discountType: "PERCENTAGE", discountValue: "150" })).status).toBe(400);
    expect((await createCoupon(shop, { code: "TETOFIXO", discountType: "FIXED_AMOUNT", discountValue: "5.00", maxDiscountAmount: "3.00" })).status).toBe(400);
    expect((await createCoupon(shop, { code: "SEMITENS", discountType: "PERCENTAGE", discountValue: "10", scope: "ITEMS" })).status).toBe(400);
    expect((await createCoupon(shop, { code: "DATAS", discountType: "PERCENTAGE", discountValue: "10", startsAt: "2026-05-01T00:00:00Z", expiresAt: "2026-04-01T00:00:00Z" })).status).toBe(400);
    const foreign = await openShop("cupom-cadastro-outra");
    const foreignProduct = await createCoupon(shop, { code: "ALHEIO", discountType: "PERCENTAGE", discountValue: "10", scope: "ITEMS", productIds: [foreign.soda] });
    expect(foreignProduct.status).toBe(422);
    expect(foreignProduct.body.error.code).toBe("COUPON_TARGET_INVALID");

    // Usado uma vez: limite total não pode ficar abaixo de 1; excluir arquiva.
    expect((await placeWith(await fillCart(shop), "PROMO")).status).toBe(201);
    const couponId = first.body.data.id as string;
    const below = await call(couponPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, couponId }, body: { usageLimit: 1 } });
    expect(below.status).toBe(200);
    expect((await call(couponPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, couponId }, body: { isActive: false } })).body.data.state).toBe("INACTIVE");
    const archived = await call(couponDelete, "DELETE", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, couponId } });
    expect(archived.body.data).toEqual({ deleted: true, archived: true });
    expect((await call(couponsList, "GET", "/x", auth)).body.data).toEqual([]);
    expect((await createCoupon(shop, { code: "PROMO", discountType: "FIXED_AMOUNT", discountValue: "5.00" })).body.error.message).toContain("excluído");

    // Nunca usado: apagado e o código fica livre.
    const unused = await createCoupon(shop, { code: "NOVO", discountType: "FIXED_AMOUNT", discountValue: "5.00" });
    const removed = await call(couponDelete, "DELETE", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, couponId: unused.body.data.id } });
    expect(removed.body.data).toEqual({ deleted: true, archived: false });
    expect((await createCoupon(shop, { code: "NOVO", discountType: "FIXED_AMOUNT", discountValue: "5.00" })).status).toBe(201);

    const attendant = await memberWithRole(shop.tenant.tenantId, "ATTENDANT", shop.tenant.storeId);
    expect((await call(couponsList, "GET", "/x", { cookie: attendant.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(403);
    expect((await call(couponsList, "GET", "/x", { cookie: foreign.tenant.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(404);
  });

  it("limite total abaixo dos usos já feitos é recusado", async () => {
    const shop = await openShop("cupom-limite");
    const coupon = await createCoupon(shop, { code: "DOIS", discountType: "FIXED_AMOUNT", discountValue: "5.00" });
    expect((await placeWith(await fillCart(shop), "DOIS", { name: "Ana", phone: "(21) 91111-1111" })).status).toBe(201);
    expect((await placeWith(await fillCart(shop), "DOIS", { name: "Bia", phone: "(21) 92222-2222" })).status).toBe(201);
    const below = await call(couponPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId, couponId: coupon.body.data.id }, body: { usageLimit: 1 } });
    expect(below.status).toBe(422);
    expect(below.body.error.code).toBe("COUPON_LIMIT_BELOW_USAGE");
  });
});
