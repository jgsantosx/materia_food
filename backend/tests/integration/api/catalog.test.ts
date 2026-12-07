import { describe, expect, it } from "vitest";

import { PUT as reorderCategoriesRoute } from "@/app/api/v1/stores/[storeId]/categories/order/route";
import { DELETE as categoryDelete, GET as categoryGet, PATCH as categoryPatch } from "@/app/api/v1/stores/[storeId]/categories/[categoryId]/route";
import { PUT as reorderProductsRoute } from "@/app/api/v1/stores/[storeId]/categories/[categoryId]/products/order/route";
import { GET as categoriesGet, POST as categoriesPost } from "@/app/api/v1/stores/[storeId]/categories/route";
import { PUT as reorderOptionsRoute } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/options/order/route";
import { PATCH as optionAvailabilityRoute } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/options/[optionId]/availability/route";
import { DELETE as optionDelete, PATCH as optionPatch } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/options/[optionId]/route";
import { POST as optionsPost } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/options/route";
import { DELETE as groupDelete, GET as groupGet, PATCH as groupPatch } from "@/app/api/v1/stores/[storeId]/option-groups/[groupId]/route";
import { GET as groupsGet, POST as groupsPost } from "@/app/api/v1/stores/[storeId]/option-groups/route";
import { PATCH as productAvailabilityRoute } from "@/app/api/v1/stores/[storeId]/products/[productId]/availability/route";
import { PUT as productGroupsRoute } from "@/app/api/v1/stores/[storeId]/products/[productId]/option-groups/route";
import { DELETE as productDelete, GET as productGet, PATCH as productPatch } from "@/app/api/v1/stores/[storeId]/products/[productId]/route";
import { GET as productsGet, POST as productsPost } from "@/app/api/v1/stores/[storeId]/products/route";
import { POST as tenantStoresPost } from "@/app/api/v1/tenants/[tenantId]/stores/route";
import { getPrisma } from "@/shared/database/prisma";

import { call } from "../helpers/api";
import { createTenantFixture, memberWithRole, useApiTestEnvironment, type TenantFixture } from "../helpers/actors";

useApiTestEnvironment();

// -----------------------------------------------------------------------------
// Atalhos: tudo passa pelas rotas reais.
// -----------------------------------------------------------------------------

async function createCategory(tenant: TenantFixture, name: string, extra: Record<string, unknown> = {}) {
  const response = await call(categoriesPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { name, ...extra } });
  expect(response.status).toBe(201);
  return response.body.data as { id: string; position: number };
}

async function createProduct(tenant: TenantFixture, categoryId: string, body: Record<string, unknown> = {}) {
  const response = await call(productsPost, "POST", "/x", {
    cookie: tenant.cookie,
    params: { storeId: tenant.storeId },
    body: { categoryId, name: "X-Burger", price: "29.90", ...body },
  });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data as { id: string; price: string; position: number };
}

async function createGroup(tenant: TenantFixture, body: Record<string, unknown>) {
  const response = await call(groupsPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data as { id: string };
}

async function createOption(tenant: TenantFixture, groupId: string, body: Record<string, unknown>) {
  const response = await call(optionsPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, groupId }, body });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data as { id: string };
}

async function auditActions(tenantId: string) {
  return getPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return tx.auditLog.findMany({ select: { action: true, metadata: true }, orderBy: { createdAt: "asc" } });
  });
}

// -----------------------------------------------------------------------------

describe("categorias", () => {
  it("cria no fim da lista, edita, lista com contagem e reordena com a lista completa", async () => {
    const tenant = await createTenantFixture("categorias");
    const lanches = await createCategory(tenant, "Lanches", { description: "Feitos na hora" });
    const bebidas = await createCategory(tenant, "Bebidas");
    expect([lanches.position, bebidas.position]).toEqual([0, 1]);
    await createProduct(tenant, lanches.id);

    const edited = await call(categoryPatch, "PATCH", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId, categoryId: bebidas.id },
      body: { name: "Bebidas geladas", isActive: false, description: "" },
    });
    expect(edited.body.data).toMatchObject({ name: "Bebidas geladas", isActive: false, description: null });

    const reordered = await call(reorderCategoriesRoute, "PUT", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId },
      body: { categoryIds: [bebidas.id, lanches.id] },
    });
    expect(reordered.status).toBe(200);
    expect(reordered.body.data.map((c: { id: string; position: number }) => [c.id, c.position])).toEqual([
      [bebidas.id, 0],
      [lanches.id, 1],
    ]);

    const list = await call(categoriesGet, "GET", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId } });
    expect(list.body.data.map((c: { productsCount: number }) => c.productsCount)).toEqual([0, 1]);

    // Lista incompleta ou com ID repetido → 422 ORDER_MISMATCH.
    for (const categoryIds of [[lanches.id], [lanches.id, lanches.id], [lanches.id, bebidas.id, tenant.storeId]]) {
      const bad = await call(reorderCategoriesRoute, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { categoryIds } });
      expect(bad.status).toBe(422);
      expect(bad.body.error.code).toBe("ORDER_MISMATCH");
    }
  });

  it("só exclui categoria vazia (409 CATEGORY_NOT_EMPTY); exclusão é lógica e auditada", async () => {
    const tenant = await createTenantFixture("excluir-categoria");
    const category = await createCategory(tenant, "Pizzas");
    const product = await createProduct(tenant, category.id);
    const params = { storeId: tenant.storeId, categoryId: category.id };

    const blocked = await call(categoryDelete, "DELETE", "/x", { cookie: tenant.cookie, params });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatchObject({ code: "CATEGORY_NOT_EMPTY", details: { productsCount: 1 } });

    await call(productDelete, "DELETE", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, productId: product.id } });
    expect((await call(categoryDelete, "DELETE", "/x", { cookie: tenant.cookie, params })).status).toBe(204);
    expect((await call(categoryGet, "GET", "/x", { cookie: tenant.cookie, params })).status).toBe(404);

    const row = await getPrisma().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.tenantId}, true)`;
      return tx.category.findUnique({ where: { id: category.id }, select: { deletedAt: true } });
    });
    expect(row?.deletedAt).not.toBeNull();
    expect((await auditActions(tenant.tenantId)).map((entry) => entry.action)).toEqual(
      expect.arrayContaining(["category.created", "product.deleted", "category.deleted"]),
    );
  });

  it("valida o corpo (400) e campos desconhecidos são ignorados", async () => {
    const tenant = await createTenantFixture("validacao-categoria");
    const empty = await call(categoriesPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { name: "  " } });
    expect(empty.status).toBe(400);
    const smuggled = await call(categoriesPost, "POST", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId },
      body: { name: "Doces", storeId: "00000000-0000-0000-0000-000000000000", tenantId: "x" },
    });
    expect(smuggled.status).toBe(201);
    expect(smuggled.body.data.storeId).toBe(tenant.storeId);
  });
});

describe("produtos", () => {
  it("preços como string decimal; promocional < preço; estoque exige quantidade", async () => {
    const tenant = await createTenantFixture("precos");
    const category = await createCategory(tenant, "Lanches");
    const attempt = (body: Record<string, unknown>) =>
      call(productsPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { categoryId: category.id, name: "X", ...body } });

    const created = await attempt({ price: "32,9", promotionalPrice: "27.90", preparationTimeMinutes: 20 });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ price: "32.90", promotionalPrice: "27.90", inStock: true, sku: null });

    expect((await attempt({ price: 29.9 })).status).toBe(400); // número JSON = float: recusado
    expect((await attempt({ price: "29.999" })).status).toBe(400);
    expect((await attempt({ price: "-1.00" })).status).toBe(400);
    const promo = await attempt({ price: "20.00", promotionalPrice: "20.00" });
    expect(promo.status).toBe(400);
    expect(promo.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path: "promotionalPrice" })]));
    expect((await attempt({ price: "20.00", trackStock: true })).status).toBe(400);
    expect((await attempt({ price: "20.00", trackStock: true, stockQuantity: 0 })).body.data.inStock).toBe(false);
  });

  it("edição parcial valida o estado final e audita a mudança de preço (de/para)", async () => {
    const tenant = await createTenantFixture("edicao-produto");
    const category = await createCategory(tenant, "Lanches");
    const product = await createProduct(tenant, category.id, { price: "30.00", promotionalPrice: "25.00" });
    const params = { storeId: tenant.storeId, productId: product.id };

    // Baixar o preço abaixo da promoção existente viola a regra no estado final.
    const invalid = await call(productPatch, "PATCH", "/x", { cookie: tenant.cookie, params, body: { price: "24.00" } });
    expect(invalid.status).toBe(400);

    const ok = await call(productPatch, "PATCH", "/x", { cookie: tenant.cookie, params, body: { price: "24.00", promotionalPrice: null } });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ price: "24.00", promotionalPrice: null });

    const audit = (await auditActions(tenant.tenantId)).find((entry) => entry.action === "product.updated");
    expect(audit?.metadata).toMatchObject({
      price: { from: "30.00", to: "24.00" },
      promotionalPrice: { from: "25.00", to: null },
      fields: ["price", "promotionalPrice"],
    });
  });

  it("SKU único por loja (409 SKU_TAKEN), liberado ao excluir o produto; outra loja pode repetir", async () => {
    const tenant = await createTenantFixture("sku");
    const other = await createTenantFixture("sku-outra");
    const category = await createCategory(tenant, "Lanches");
    const first = await createProduct(tenant, category.id, { sku: "HB-01" });

    const duplicate = await call(productsPost, "POST", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId },
      body: { categoryId: category.id, name: "Outro", price: "10.00", sku: "HB-01" },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("SKU_TAKEN");

    await createProduct(other, (await createCategory(other, "Lanches")).id, { sku: "HB-01" });
    await call(productDelete, "DELETE", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, productId: first.id } });
    await createProduct(tenant, category.id, { sku: "HB-01" });
  });

  it("lista paginada com filtros, busca e ordenação", async () => {
    const tenant = await createTenantFixture("lista-produtos");
    const lanches = await createCategory(tenant, "Lanches");
    const bebidas = await createCategory(tenant, "Bebidas");
    await createProduct(tenant, lanches.id, { name: "X-Salada", price: "25.00", isFeatured: true });
    await createProduct(tenant, lanches.id, { name: "X-Bacon", price: "28.00", sku: "XB" });
    await createProduct(tenant, bebidas.id, { name: "Suco de laranja", price: "9.00", isAvailable: false });
    const list = (query: Record<string, string>) =>
      call(productsGet, "GET", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, query });
    const names = (response: { body: { data: Array<{ name: string }> } }) => response.body.data.map((p) => p.name);

    const page = await list({ pageSize: "2" });
    expect(page.body.meta).toMatchObject({ total: 3, totalPages: 2, page: 1 });
    expect(names(page)).toEqual(["X-Salada", "X-Bacon"]); // ordem do cardápio
    expect(names(await list({ categoryId: bebidas.id }))).toEqual(["Suco de laranja"]);
    expect(names(await list({ q: "bacon" }))).toEqual(["X-Bacon"]);
    expect(names(await list({ q: "xb" }))).toEqual(["X-Bacon"]); // SKU exato, sem diferenciar maiúsculas
    expect(names(await list({ isAvailable: "false" }))).toEqual(["Suco de laranja"]);
    expect(names(await list({ isFeatured: "true" }))).toEqual(["X-Salada"]);
    expect(names(await list({ sort: "-price" }))).toEqual(["X-Bacon", "X-Salada", "Suco de laranja"]);
    expect((await list({ sort: "custo" })).status).toBe(400);
  });

  it("mudar de categoria coloca o produto no fim da nova; reordenação dentro da categoria", async () => {
    const tenant = await createTenantFixture("mover-produto");
    const a = await createCategory(tenant, "A");
    const b = await createCategory(tenant, "B");
    const p1 = await createProduct(tenant, a.id, { name: "P1" });
    const p2 = await createProduct(tenant, a.id, { name: "P2" });
    const p3 = await createProduct(tenant, b.id, { name: "P3" });

    const moved = await call(productPatch, "PATCH", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId, productId: p1.id },
      body: { categoryId: b.id },
    });
    expect(moved.body.data).toMatchObject({ categoryId: b.id, position: 1 });

    const reordered = await call(reorderProductsRoute, "PUT", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId, categoryId: b.id },
      body: { productIds: [p1.id, p3.id] },
    });
    expect(reordered.body.data.map((p: { name: string }) => p.name)).toEqual(["P1", "P3"]);
    const mismatch = await call(reorderProductsRoute, "PUT", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId, categoryId: b.id },
      body: { productIds: [p1.id, p2.id] },
    });
    expect(mismatch.body.error.code).toBe("ORDER_MISMATCH");
  });

  it("disponibilidade: equipe operacional esgota e ajusta estoque, mas não edita o produto", async () => {
    const tenant = await createTenantFixture("disponibilidade");
    const category = await createCategory(tenant, "Lanches");
    const tracked = await createProduct(tenant, category.id, { trackStock: true, stockQuantity: 5 });
    const simple = await createProduct(tenant, category.id, { name: "Sem estoque" });
    const kitchen = await memberWithRole(tenant.tenantId, "KITCHEN", tenant.storeId);
    const delivery = await memberWithRole(tenant.tenantId, "DELIVERY", tenant.storeId);

    const params = { storeId: tenant.storeId, productId: tracked.id };
    const soldOut = await call(productAvailabilityRoute, "PATCH", "/x", { cookie: kitchen.cookie, params, body: { stockQuantity: 0 } });
    expect(soldOut.status).toBe(200);
    expect(soldOut.body.data).toMatchObject({ stockQuantity: 0, inStock: false, isAvailable: true });

    const off = await call(productAvailabilityRoute, "PATCH", "/x", {
      cookie: kitchen.cookie,
      params: { storeId: tenant.storeId, productId: simple.id },
      body: { isAvailable: false },
    });
    expect(off.body.data.isAvailable).toBe(false);

    const notTracked = await call(productAvailabilityRoute, "PATCH", "/x", {
      cookie: kitchen.cookie,
      params: { storeId: tenant.storeId, productId: simple.id },
      body: { stockQuantity: 3 },
    });
    expect(notTracked.status).toBe(422);
    expect(notTracked.body.error.code).toBe("STOCK_NOT_TRACKED");

    expect((await call(productPatch, "PATCH", "/x", { cookie: kitchen.cookie, params, body: { price: "1.00" } })).status).toBe(403);
    expect((await call(productAvailabilityRoute, "PATCH", "/x", { cookie: delivery.cookie, params, body: { isAvailable: true } })).status).toBe(403);

    const audit = (await auditActions(tenant.tenantId)).find((entry) => entry.action === "product.availability_changed");
    expect(audit?.metadata).toMatchObject({ stockQuantity: { from: 5, to: 0 } });
  });
});

describe("grupos de adicionais", () => {
  it("regras de mínimo/máximo, opções com preço decimal, reordenação e atendibilidade", async () => {
    const tenant = await createTenantFixture("adicionais");
    expect(
      (await call(groupsPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { name: "Pão", minSelections: 2, maxSelections: 1 } })).status,
    ).toBe(400);

    const group = await createGroup(tenant, { name: "Escolha o pão", minSelections: 1, maxSelections: 1 });
    const fetched = await call(groupGet, "GET", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, groupId: group.id } });
    expect(fetched.body.data).toMatchObject({ isRequired: true, isSatisfiable: false, options: [] });

    const brioche = await createOption(tenant, group.id, { name: "Brioche", additionalPrice: "2.5" });
    const australiano = await createOption(tenant, group.id, { name: "Australiano" });
    const params = { storeId: tenant.storeId, groupId: group.id };

    const reordered = await call(reorderOptionsRoute, "PUT", "/x", { cookie: tenant.cookie, params, body: { optionIds: [australiano.id, brioche.id] } });
    expect(reordered.body.data).toMatchObject({
      isSatisfiable: true,
      options: [
        { name: "Australiano", additionalPrice: "0.00", position: 0 },
        { name: "Brioche", additionalPrice: "2.50", position: 1 },
      ],
    });

    // Edição parcial: mínimo acima do máximo atual → 400.
    expect((await call(groupPatch, "PATCH", "/x", { cookie: tenant.cookie, params, body: { minSelections: 3 } })).status).toBe(400);

    const priced = await call(optionPatch, "PATCH", "/x", {
      cookie: tenant.cookie,
      params: { ...params, optionId: brioche.id },
      body: { additionalPrice: "3.00" },
    });
    expect(priced.body.data.additionalPrice).toBe("3.00");
    const audit = (await auditActions(tenant.tenantId)).find((entry) => entry.action === "option.updated");
    expect(audit?.metadata).toMatchObject({ additionalPrice: { from: "2.50", to: "3.00" } });

    // A cozinha esgota opções; sem nenhuma disponível o grupo obrigatório deixa de ser atendível.
    const kitchen = await memberWithRole(tenant.tenantId, "KITCHEN", tenant.storeId);
    for (const optionId of [brioche.id, australiano.id]) {
      const response = await call(optionAvailabilityRoute, "PATCH", "/x", { cookie: kitchen.cookie, params: { ...params, optionId }, body: { isAvailable: false } });
      expect(response.status).toBe(200);
    }
    expect((await call(groupGet, "GET", "/x", { cookie: tenant.cookie, params })).body.data.isSatisfiable).toBe(false);
    expect((await call(optionDelete, "DELETE", "/x", { cookie: kitchen.cookie, params: { ...params, optionId: brioche.id } })).status).toBe(403);
  });

  it("vínculo com produtos: ordem, grupo de outra loja recusado, exclusão do grupo desvincula", async () => {
    const tenant = await createTenantFixture("vinculos");
    const other = await createTenantFixture("vinculos-outra");
    const category = await createCategory(tenant, "Lanches");
    const product = await createProduct(tenant, category.id);
    const ponto = await createGroup(tenant, { name: "Ponto da carne", minSelections: 1, maxSelections: 1 });
    const extras = await createGroup(tenant, { name: "Adicionais", maxSelections: 5 });
    const foreign = await createGroup(other, { name: "Grupo alheio" });
    const params = { storeId: tenant.storeId, productId: product.id };

    const linked = await call(productGroupsRoute, "PUT", "/x", { cookie: tenant.cookie, params, body: { optionGroupIds: [extras.id, ponto.id] } });
    expect(linked.status).toBe(200);
    expect(linked.body.data.optionGroups.map((g: { name: string }) => g.name)).toEqual(["Adicionais", "Ponto da carne"]);

    const cross = await call(productGroupsRoute, "PUT", "/x", { cookie: tenant.cookie, params, body: { optionGroupIds: [foreign.id] } });
    expect(cross.status).toBe(422);
    expect(cross.body.error.code).toBe("OPTION_GROUP_NOT_IN_STORE");
    expect((await call(productGroupsRoute, "PUT", "/x", { cookie: tenant.cookie, params, body: { optionGroupIds: [ponto.id, ponto.id] } })).status).toBe(400);

    const list = await call(groupsGet, "GET", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId } });
    expect(list.body.data.map((g: { productsCount: number }) => g.productsCount)).toEqual([1, 1]);

    expect((await call(groupDelete, "DELETE", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, groupId: extras.id } })).status).toBe(204);
    const after = await call(productGet, "GET", "/x", { cookie: tenant.cookie, params });
    expect(after.body.data.optionGroups.map((g: { name: string }) => g.name)).toEqual(["Ponto da carne"]);
  });
});

describe("isolamento e autorização do catálogo", () => {
  it("nenhuma rota alcança dados de outra empresa (404), mesmo com IDs válidos", async () => {
    const a = await createTenantFixture("isolamento-a");
    const b = await createTenantFixture("isolamento-b");
    const category = await createCategory(a, "Lanches");
    const product = await createProduct(a, category.id);
    const group = await createGroup(a, { name: "Adicionais" });

    // B usando a PRÓPRIA loja com IDs de A.
    const own = { storeId: b.storeId };
    expect((await call(categoryGet, "GET", "/x", { cookie: b.cookie, params: { ...own, categoryId: category.id } })).status).toBe(404);
    expect((await call(productGet, "GET", "/x", { cookie: b.cookie, params: { ...own, productId: product.id } })).status).toBe(404);
    expect((await call(productPatch, "PATCH", "/x", { cookie: b.cookie, params: { ...own, productId: product.id }, body: { price: "0.01" } })).status).toBe(404);
    expect((await call(groupDelete, "DELETE", "/x", { cookie: b.cookie, params: { ...own, groupId: group.id } })).status).toBe(404);
    const crossCategory = await call(productsPost, "POST", "/x", { cookie: b.cookie, params: own, body: { categoryId: category.id, name: "Intruso", price: "1.00" } });
    expect(crossCategory.status).toBe(422);
    expect(crossCategory.body.error.code).toBe("CATEGORY_NOT_IN_STORE");

    // B usando a loja de A.
    const foreign = { storeId: a.storeId };
    expect((await call(categoriesGet, "GET", "/x", { cookie: b.cookie, params: foreign })).status).toBe(404);
    expect((await call(categoriesPost, "POST", "/x", { cookie: b.cookie, params: foreign, body: { name: "Intrusa" } })).status).toBe(404);
    expect((await call(productsGet, "GET", "/x", { cookie: b.cookie, params: foreign })).status).toBe(404);

    // Nada mudou em A.
    const still = await call(productGet, "GET", "/x", { cookie: a.cookie, params: { storeId: a.storeId, productId: product.id } });
    expect(still.body.data.price).toBe("29.90");
  });

  it("matriz de papéis: gestão só OWNER/MANAGER; leitura para a equipe da loja; membro de outra loja não vê", async () => {
    const tenant = await createTenantFixture("papeis-catalogo");
    const params = { storeId: tenant.storeId };
    const body = { name: "Nova" };

    for (const role of ["MANAGER"] as const) {
      const member = await memberWithRole(tenant.tenantId, role, tenant.storeId);
      expect((await call(categoriesPost, "POST", "/x", { cookie: member.cookie, params, body })).status).toBe(201);
    }
    for (const role of ["ATTENDANT", "KITCHEN", "DELIVERY"] as const) {
      const member = await memberWithRole(tenant.tenantId, role, tenant.storeId);
      expect((await call(categoriesPost, "POST", "/x", { cookie: member.cookie, params, body })).status, role).toBe(403);
      expect((await call(categoriesGet, "GET", "/x", { cookie: member.cookie, params })).status, role).toBe(200);
    }
    expect((await call(categoriesGet, "GET", "/x", { params })).status).toBe(401);

    // Gerente de OUTRA loja da mesma empresa não enxerga esta.
    const second = await call(tenantStoresPost, "POST", "/x", {
      cookie: tenant.cookie,
      params: { tenantId: tenant.tenantId },
      body: { name: "Filial", slug: "papeis-catalogo-filial" },
    });
    expect(second.status).toBe(201);
    const branchManager = await memberWithRole(tenant.tenantId, "MANAGER", second.body.data.id);
    expect((await call(categoriesGet, "GET", "/x", { cookie: branchManager.cookie, params })).status).toBe(404);
    expect((await call(categoriesGet, "GET", "/x", { cookie: branchManager.cookie, params: { storeId: second.body.data.id } })).status).toBe(200);
  });
});
