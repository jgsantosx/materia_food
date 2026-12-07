import { describe, expect, it } from "vitest";

import { PATCH as optionAvailabilityRoute } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/options/[optionId]/availability/route";
import { PATCH as productPatch } from "@/app/api/v1/stores/[storeId]/products/[productId]/route";
import { getPrisma } from "@/shared/database/prisma";

import { call } from "../helpers/api";
import { useApiTestEnvironment } from "../helpers/actors";
import { burgerWithBacon, Guest, openShop } from "../helpers/shop";

useApiTestEnvironment();

describe("carrinho do visitante", () => {
  it("sem sessão: carrinho vazio e nenhum registro criado; o primeiro item cria a sessão (cookie HttpOnly)", async () => {
    const shop = await openShop("carrinho");
    const guest = new Guest(shop.slug);

    const empty = await guest.cart();
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual({ items: [], itemsCount: 0, subtotal: "0.00", isValid: false });
    expect(empty.guestCookie).toBeNull();
    expect(await getPrisma().guestSession.count()).toBe(0);

    const added = await guest.add(burgerWithBacon(shop, 2, "sem cebola"));
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const setCookie = added.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/fc_guest=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax/);
    expect(await getPrisma().guestSession.count()).toBe(1);

    const [item] = added.body.data.items;
    expect(item).toMatchObject({
      productName: "X-Burger",
      quantity: 2,
      notes: "sem cebola",
      unitPrice: "37.00", // promocional 28,00 + 2 × bacon 4,50
      totalPrice: "74.00",
      previousUnitPrice: null,
      issues: [],
    });
    expect(item.options.map((option: { name: string; quantity: number }) => `${option.quantity}× ${option.name}`)).toEqual(["1× Ao ponto", "2× Bacon"]);
    expect(added.body.data).toMatchObject({ itemsCount: 2, subtotal: "74.00", isValid: true });

    // Mesmo item (mesmos adicionais e observação) soma; outra observação vira outra linha.
    const merged = await guest.add(burgerWithBacon(shop, 1, "sem cebola"));
    expect(merged.body.data.items).toHaveLength(1);
    expect(merged.body.data.items[0].quantity).toBe(3);
    const other = await guest.add(burgerWithBacon(shop, 1));
    expect(other.body.data.items).toHaveLength(2);
    expect(other.body.data.subtotal).toBe("148.00");

    // Outro navegador (sem o cookie) não vê nada.
    expect((await new Guest(shop.slug).cart()).body.data.items).toEqual([]);
  });

  it("valida no servidor: grupo obrigatório, máximo do grupo e da opção, adicional de outro produto, produto de outra loja", async () => {
    const shop = await openShop("regras-carrinho");
    const otherShop = await openShop("outra-loja");
    const guest = new Guest(shop.slug);
    const expectInvalid = async (body: Record<string, unknown>, code: string) => {
      const response = await guest.add(body);
      expect(response.status, JSON.stringify(response.body)).toBe(422);
      expect(response.body.error.details.issues.map((issue: { code: string }) => issue.code)).toContain(code);
    };

    await expectInvalid({ productId: shop.burger }, "GROUP_MIN_NOT_MET");
    await expectInvalid(
      { productId: shop.burger, options: [{ optionId: shop.doneness.medium }, { optionId: shop.doneness.wellDone }] },
      "GROUP_MAX_EXCEEDED",
    );
    await expectInvalid({ productId: shop.burger, options: [{ optionId: shop.doneness.medium }, { optionId: shop.extras.bacon, quantity: 3 }] }, "OPTION_QUANTITY_EXCEEDED");
    await expectInvalid({ productId: shop.soda, options: [{ optionId: shop.extras.cheddar }] }, "OPTION_NOT_ALLOWED");
    await expectInvalid({ productId: shop.burger, options: [{ optionId: otherShop.doneness.medium }] }, "OPTION_NOT_ALLOWED");
    await expectInvalid({ productId: otherShop.soda }, "PRODUCT_UNAVAILABLE");

    // Preço enviado pelo cliente é ignorado (campo desconhecido descartado).
    const tampered = await guest.add({ productId: shop.soda, price: "0.01", unitPrice: "0.01" });
    expect(tampered.body.data.items[0].unitPrice).toBe("6.00");

    // Esgotar um adicional escolhido: o item não entra.
    await call(optionAvailabilityRoute, "PATCH", "/x", {
      cookie: shop.tenant.cookie,
      params: { storeId: shop.tenant.storeId, groupId: shop.extras.groupId, optionId: shop.extras.cheddar },
      body: { isAvailable: false },
    });
    await expectInvalid({ productId: shop.burger, options: [{ optionId: shop.doneness.medium }, { optionId: shop.extras.cheddar }] }, "OPTION_UNAVAILABLE");
  });

  it("estoque: soma as linhas do mesmo produto e recusa além do disponível", async () => {
    const shop = await openShop("estoque");
    const guest = new Guest(shop.slug);
    expect((await guest.add({ productId: shop.soda, quantity: 2 })).status).toBe(200);
    const tooMany = await guest.add({ productId: shop.soda, quantity: 2, notes: "gelado" });
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error).toMatchObject({ code: "INSUFFICIENT_STOCK", message: "Só temos 3 unidade(s) de Refrigerante." });
    expect((await guest.add({ productId: shop.soda, quantity: 1, notes: "gelado" })).status).toBe(200);
  });

  it("revalida a cada leitura: preço que mudou e produto que esgotou aparecem por item", async () => {
    const shop = await openShop("revalida");
    const guest = new Guest(shop.slug);
    await guest.add(burgerWithBacon(shop));
    await guest.add({ productId: shop.soda });

    const params = (productId: string) => ({ storeId: shop.tenant.storeId, productId });
    await call(productPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: params(shop.burger), body: { promotionalPrice: null } });
    await call(productPatch, "PATCH", "/x", { cookie: shop.tenant.cookie, params: params(shop.soda), body: { isAvailable: false } });

    const cart = (await guest.cart()).body.data;
    expect(cart.items[0]).toMatchObject({ unitPrice: "39.00", previousUnitPrice: "37.00", issues: [] });
    expect(cart.items[1]).toMatchObject({ unitPrice: null, totalPrice: null });
    expect(cart.items[1].issues[0].code).toBe("PRODUCT_UNAVAILABLE");
    expect(cart).toMatchObject({ subtotal: "39.00", isValid: false });

    // Atualizar o item renova a referência de preço.
    const updated = await guest.update(cart.items[0].id, { quantity: 2 });
    expect(updated.body.data.items[0]).toMatchObject({ quantity: 2, previousUnitPrice: null, totalPrice: "78.00" });

    // Trocar adicionais revalida as regras; remover tira a linha; limpar esvazia.
    const bad = await guest.update(cart.items[0].id, { options: [] });
    expect(bad.status).toBe(422);
    expect((await guest.remove(cart.items[1].id)).body.data.items).toHaveLength(1);
    expect((await guest.remove(cart.items[1].id)).status).toBe(404);
    expect((await guest.clear()).body.data.items).toEqual([]);
  });

  it("carrinho é por loja: o mesmo visitante tem carrinhos separados e não altera item de outra loja", async () => {
    const lojaA = await openShop("loja-a");
    const lojaB = await openShop("loja-b");
    const inA = new Guest(lojaA.slug);
    const added = await inA.add({ productId: lojaA.soda });
    const itemId = added.body.data.items[0].id as string;

    const inB = new Guest(lojaB.slug);
    inB.cookie = inA.cookie; // mesmo navegador
    expect((await inB.cart()).body.data.items).toEqual([]);
    expect((await inB.remove(itemId)).status).toBe(404);
    expect((await inB.update(itemId, { quantity: 2 })).status).toBe(404);
    expect((await inA.cart()).body.data.items[0].quantity).toBe(1);
  });

  it("loja em rascunho ou inexistente: 404; cookie forjado é ignorado", async () => {
    const shop = await openShop("rascunho");
    await call((await import("@/app/api/v1/stores/[storeId]/route")).PATCH, "PATCH", "/x", {
      cookie: shop.tenant.cookie,
      params: { storeId: shop.tenant.storeId },
      body: { status: "DRAFT" },
    });
    expect((await new Guest(shop.slug).add({ productId: shop.soda })).status).toBe(404);
    expect((await new Guest("nao-existe").cart()).status).toBe(404);

    const open = await openShop("forjado");
    const forged = new Guest(open.slug);
    forged.cookie = `fc_guest=${"A".repeat(43)}`;
    expect((await forged.cart()).body.data.items).toEqual([]);
  });
});
