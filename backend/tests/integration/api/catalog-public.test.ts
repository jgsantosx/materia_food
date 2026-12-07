import { describe, expect, it } from "vitest";

import { GET as menuRoute } from "@/app/api/v1/public/stores/[slug]/menu/route";
import { POST as optionsPost } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/options/route";
import { PATCH as groupPatch } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/route";
import { POST as groupsPost } from "@/app/api/v1/stores/[storeId]/option-groups/route";
import { POST as categoriesPost } from "@/app/api/v1/stores/[storeId]/categories/route";
import { PATCH as categoryPatch } from "@/app/api/v1/stores/[storeId]/categories/[categoryId]/route";
import { PATCH as productAvailabilityRoute } from "@/app/api/v1/stores/[storeId]/products/[productId]/availability/route";
import { PUT as productGroupsRoute } from "@/app/api/v1/stores/[storeId]/products/[productId]/option-groups/route";
import { DELETE as productDelete, PATCH as productPatch } from "@/app/api/v1/stores/[storeId]/products/[productId]/route";
import { POST as productsPost } from "@/app/api/v1/stores/[storeId]/products/route";
import { PATCH as storePatch } from "@/app/api/v1/stores/[storeId]/route";
import { getPrisma } from "@/shared/database/prisma";

import { call } from "../helpers/api";
import { createTenantFixture, memberWithRole, useApiTestEnvironment, type TenantFixture } from "../helpers/actors";

useApiTestEnvironment();

async function post(tenant: TenantFixture, handler: unknown, body: Record<string, unknown>, params: Record<string, string> = {}) {
  const response = await call(handler, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, ...params }, body });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data as { id: string };
}

async function activate(tenant: TenantFixture, status = "ACTIVE") {
  const response = await call(storePatch, "PATCH", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { status } });
  expect(response.status).toBe(200);
}

function menu(slug: string, headers: Record<string, string> = {}) {
  return call(menuRoute, "GET", `/api/v1/public/stores/${slug}/menu`, { params: { slug }, headers });
}

type MenuProduct = { id: string; name: string; isAvailable: boolean; optionGroups: Array<{ name: string; options: unknown[] }> };
type MenuCategory = { name: string; products: MenuProduct[] };

function findProduct(body: { data: { categories: MenuCategory[] } }, name: string): MenuProduct | undefined {
  return body.data.categories.flatMap((category) => category.products).find((product) => product.name === name);
}

describe("cardápio público", () => {
  it("só aparece para loja ACTIVE/PAUSED de empresa ativa; nos demais casos 404", async () => {
    const tenant = await createTenantFixture("visivel");
    expect((await menu("visivel")).status).toBe(404); // DRAFT
    expect((await menu("nao-existe")).status).toBe(404);

    await activate(tenant);
    const open = await menu("visivel");
    expect(open.status).toBe(200);
    expect(open.body.data.store).toMatchObject({ slug: "visivel", status: "ACTIVE", isAcceptingOrders: true, minimumOrderAmount: "0.00" });

    await activate(tenant, "PAUSED");
    expect((await menu("visivel")).body.data.store).toMatchObject({ status: "PAUSED", isAcceptingOrders: false });

    await getPrisma().tenant.update({ where: { id: tenant.tenantId }, data: { status: "SUSPENDED" } });
    expect((await menu("visivel")).status).toBe(404);
  });

  it("monta categorias → produtos → adicionais na ordem, com disponibilidade calculada no servidor", async () => {
    const tenant = await createTenantFixture("cardapio");
    await activate(tenant);
    const lanches = await post(tenant, categoriesPost, { name: "Lanches" });
    const bebidas = await post(tenant, categoriesPost, { name: "Bebidas" });
    const vazia = await post(tenant, categoriesPost, { name: "Sobremesas" });
    const inativa = await post(tenant, categoriesPost, { name: "Secreta", isActive: false });

    const classico = await post(tenant, productsPost, { categoryId: lanches.id, name: "Clássico", price: "30.00", promotionalPrice: "26.00", sku: "SECRETO-1", isBestSeller: true });
    const semPao = await post(tenant, productsPost, { categoryId: lanches.id, name: "Sem pão disponível", price: "30.00" });
    await post(tenant, productsPost, { categoryId: bebidas.id, name: "Refrigerante", price: "6.00", trackStock: true, stockQuantity: 0 });
    await post(tenant, productsPost, { categoryId: bebidas.id, name: "Suco", price: "8.00", isAvailable: false });
    await post(tenant, productsPost, { categoryId: inativa.id, name: "Escondido", price: "1.00" });
    const excluido = await post(tenant, productsPost, { categoryId: lanches.id, name: "Excluído", price: "1.00" });
    await call(productDelete, "DELETE", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, productId: excluido.id } });
    void vazia;

    // Grupo obrigatório atendível, grupo obrigatório sem opção disponível e grupo inativo.
    const pao = await post(tenant, groupsPost, { name: "Pão", minSelections: 1, maxSelections: 1 });
    await post(tenant, optionsPost, { name: "Brioche", additionalPrice: "2.00" }, { groupId: pao.id });
    await post(tenant, optionsPost, { name: "Integral", isAvailable: false }, { groupId: pao.id });
    const paoEsgotado = await post(tenant, groupsPost, { name: "Pão especial", minSelections: 1, maxSelections: 1 });
    await post(tenant, optionsPost, { name: "Australiano", isAvailable: false }, { groupId: paoEsgotado.id });
    const oculto = await post(tenant, groupsPost, { name: "Oculto", isActive: false });

    const link = (productId: string, optionGroupIds: string[]) =>
      call(productGroupsRoute, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, productId }, body: { optionGroupIds } });
    expect((await link(classico.id, [pao.id, oculto.id])).status).toBe(200);
    expect((await link(semPao.id, [paoEsgotado.id])).status).toBe(200);

    const response = await menu("cardapio");
    expect(response.status).toBe(200);
    const categories = response.body.data.categories as MenuCategory[];
    expect(categories.map((category) => category.name)).toEqual(["Lanches", "Bebidas"]); // vazia e inativa somem
    expect(categories[0]?.products.map((product) => product.name)).toEqual(["Clássico", "Sem pão disponível"]);

    const product = findProduct(response.body, "Clássico");
    expect(product).toMatchObject({ isAvailable: true, price: "30.00", promotionalPrice: "26.00", isBestSeller: true });
    expect(product?.optionGroups.map((group) => group.name)).toEqual(["Pão"]); // grupo inativo some
    expect(product?.optionGroups[0]).toMatchObject({
      isRequired: true,
      options: [
        { name: "Brioche", additionalPrice: "2.00", isAvailable: true },
        { name: "Integral", additionalPrice: "0.00", isAvailable: false },
      ],
    });
    expect(findProduct(response.body, "Sem pão disponível")?.isAvailable).toBe(false);
    expect(findProduct(response.body, "Refrigerante")?.isAvailable).toBe(false); // estoque zerado
    expect(findProduct(response.body, "Suco")?.isAvailable).toBe(false);

    // Nada interno vaza.
    const raw = JSON.stringify(response.body);
    for (const secret of ["SECRETO-1", "sku", "stockQuantity", "trackStock", "tenantId", "position", "deletedAt"]) {
      expect(raw).not.toContain(secret);
    }
  });

  it("toda escrita no catálogo invalida o cache na hora", async () => {
    const tenant = await createTenantFixture("cache");
    await activate(tenant);
    const category = await post(tenant, categoriesPost, { name: "Lanches" });
    const product = await post(tenant, productsPost, { categoryId: category.id, name: "Clássico", price: "30.00" });
    const params = { storeId: tenant.storeId, productId: product.id };

    expect(findProduct((await menu("cache")).body, "Clássico")?.isAvailable).toBe(true); // popula o cache

    // Prova de que o cache é usado: alteração direta no banco (sem passar pelo service) não aparece.
    await getPrisma().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.tenantId}, true)`;
      await tx.product.update({ where: { id: product.id }, data: { name: "Renomeado por fora" } });
    });
    expect(findProduct((await menu("cache")).body, "Clássico")).toBeDefined();

    const kitchen = await memberWithRole(tenant.tenantId, "KITCHEN", tenant.storeId);
    await call(productAvailabilityRoute, "PATCH", "/x", { cookie: kitchen.cookie, params, body: { isAvailable: false } });
    // Invalidado: agora aparecem o esgotamento E a alteração feita por fora.
    expect(findProduct((await menu("cache")).body, "Renomeado por fora")?.isAvailable).toBe(false);

    await call(productPatch, "PATCH", "/x", { cookie: tenant.cookie, params, body: { name: "Clássico", price: "35.00", isAvailable: true } });
    expect(findProduct((await menu("cache")).body, "Clássico")).toMatchObject({ price: "35.00", isAvailable: true });

    await call(categoryPatch, "PATCH", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, categoryId: category.id }, body: { isActive: false } });
    expect((await menu("cache")).body.data.categories).toEqual([]);

    // A situação da loja não passa pelo cache.
    await activate(tenant, "PAUSED");
    expect((await menu("cache")).body.data.store.isAcceptingOrders).toBe(false);
  });

  it("mudança no grupo de adicionais reflete na disponibilidade dos produtos", async () => {
    const tenant = await createTenantFixture("cache-grupo");
    await activate(tenant);
    const category = await post(tenant, categoriesPost, { name: "Lanches" });
    const product = await post(tenant, productsPost, { categoryId: category.id, name: "Clássico", price: "30.00" });
    const group = await post(tenant, groupsPost, { name: "Molhos", maxSelections: 3 });
    await post(tenant, optionsPost, { name: "Barbecue", maxQuantity: 2 }, { groupId: group.id });
    await call(productGroupsRoute, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, productId: product.id }, body: { optionGroupIds: [group.id] } });
    expect(findProduct((await menu("cache-grupo")).body, "Clássico")?.isAvailable).toBe(true);

    // Exigir 3 escolhas com só 2 possíveis (1 opção × maxQuantity 2) torna o produto indisponível.
    await call(groupPatch, "PATCH", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, groupId: group.id }, body: { minSelections: 3 } });
    expect(findProduct((await menu("cache-grupo")).body, "Clássico")?.isAvailable).toBe(false);
  });

  it("ETag: 304 sem corpo quando nada mudou; novo ETag depois de uma alteração", async () => {
    const tenant = await createTenantFixture("etag");
    await activate(tenant);
    const category = await post(tenant, categoriesPost, { name: "Lanches" });
    await post(tenant, productsPost, { categoryId: category.id, name: "Clássico", price: "30.00" });

    const first = await menu("etag");
    const etag = first.headers.get("etag") ?? "";
    expect(etag).toMatch(/^".+"$/);
    expect(first.headers.get("cache-control")).toBe("no-cache");

    const unchanged = await menu("etag", { "if-none-match": etag });
    expect(unchanged.status).toBe(304);
    expect(unchanged.bytes.length).toBe(0);

    await call(categoryPatch, "PATCH", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, categoryId: category.id }, body: { name: "Hambúrgueres" } });
    const changed = await menu("etag", { "if-none-match": etag });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("etag")).not.toBe(etag);
  });
});
