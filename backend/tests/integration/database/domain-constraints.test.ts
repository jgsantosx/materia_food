import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { toAppError } from "@/shared/errors";

import { asTenant, catchPrismaError, createAppClient, createOwnerClient, truncateAll } from "../helpers/db";
import {
  createCategory,
  createCustomer,
  createOrder,
  createProduct,
  createTenantWithStore,
} from "../helpers/fixtures";

/**
 * Regras de integridade (CHECK / índices únicos) definidas na migration.
 * Também validam o mapeamento dos erros reais do PostgreSQL → resposta HTTP.
 */

const app = createAppClient();
const owner = createOwnerClient();
const D = (value: string) => new Prisma.Decimal(value);

beforeEach(async () => {
  await truncateAll(owner);
});

afterAll(async () => {
  await Promise.all([app.$disconnect(), owner.$disconnect()]);
});

async function expectRejected(operation: Promise<unknown>, status: number) {
  const error = await catchPrismaError(operation);
  expect(toAppError(error).status).toBe(status);
}

describe("lojas", () => {
  it("rejeita slug fora do formato de subdomínio (422)", async () => {
    const { tenant } = await createTenantWithStore(app, "valida");
    await expectRejected(app.store.create({ data: { tenantId: tenant.id, name: "x", slug: "Loja Inválida!" } }), 422);
    await expectRejected(app.store.create({ data: { tenantId: tenant.id, name: "x", slug: "-comeca-com-hifen" } }), 422);
  });

  it("rejeita slug duplicado (409 com a constraint)", async () => {
    const { tenant } = await createTenantWithStore(app, "unica");
    const error = await catchPrismaError(app.store.create({ data: { tenantId: tenant.id, name: "x", slug: "unica" } }));
    const appError = toAppError(error);
    expect(appError.status).toBe(409);
    expect(appError.details).toEqual({ constraint: "stores_slug_key" });
  });
});

describe("catálogo", () => {
  it("rejeita preço promocional maior ou igual ao preço", async () => {
    const { store } = await createTenantWithStore(app, "catalogo");
    const category = await createCategory(app, store);
    await expectRejected(createProduct(app, store, category.id, { price: D("20.00"), promotionalPrice: D("20.00") }), 422);
    await expect(
      createProduct(app, store, category.id, { price: D("20.00"), promotionalPrice: D("17.90") }),
    ).resolves.toBeTruthy();
  });

  it("rejeita preço negativo e estoque controlado sem quantidade", async () => {
    const { store } = await createTenantWithStore(app, "estoque");
    const category = await createCategory(app, store);
    await expectRejected(createProduct(app, store, category.id, { price: D("-1.00") }), 422);
    await expectRejected(createProduct(app, store, category.id, { trackStock: true }), 422);
  });

  it("rejeita grupo de adicionais com mínimo maior que o máximo", async () => {
    const { store } = await createTenantWithStore(app, "grupos");
    await expectRejected(
      asTenant(app, store.tenantId).optionGroup.create({
        data: { tenantId: store.tenantId, storeId: store.id, name: "Frutas", minSelections: 3, maxSelections: 2 },
      }),
      422,
    );
  });
});

describe("pedidos", () => {
  it("rejeita total inconsistente com subtotal − desconto + taxa", async () => {
    const { tenant, store } = await createTenantWithStore(app, "pedidos");
    const customer = await createCustomer(app, tenant.id);
    await expectRejected(createOrder(app, store, customer.id, { total: D("1.00") }), 422);
    await expect(
      createOrder(app, store, customer.id, {
        fulfillmentType: "DELIVERY",
        subtotal: D("50.00"),
        discountTotal: D("5.00"),
        deliveryFee: D("7.50"),
        total: D("52.50"),
      }),
    ).resolves.toBeTruthy();
  });

  it("rejeita desconto maior que o subtotal e taxa de entrega em retirada", async () => {
    const { tenant, store } = await createTenantWithStore(app, "descontos");
    const customer = await createCustomer(app, tenant.id);
    await expectRejected(
      createOrder(app, store, customer.id, { subtotal: D("10.00"), discountTotal: D("11.00"), total: D("-1.00") }),
      422,
    );
    await expectRejected(
      createOrder(app, store, customer.id, {
        fulfillmentType: "PICKUP",
        deliveryFee: D("5.00"),
        subtotal: D("10.00"),
        total: D("15.00"),
      }),
      422,
    );
  });

  it("rejeita chave de idempotência repetida na mesma loja (409)", async () => {
    const { tenant, store } = await createTenantWithStore(app, "idempotencia");
    const customer = await createCustomer(app, tenant.id);
    await createOrder(app, store, customer.id, { idempotencyKey: "checkout-123" });
    await expectRejected(createOrder(app, store, customer.id, { idempotencyKey: "checkout-123" }), 409);
  });

  it("rejeita item cujo total não fecha com (preço + adicionais) × quantidade", async () => {
    const { tenant, store } = await createTenantWithStore(app, "itens");
    const customer = await createCustomer(app, tenant.id);
    const order = await createOrder(app, store, customer.id);
    const product = await createProduct(app, store, (await createCategory(app, store)).id);
    const item = {
      tenantId: tenant.id,
      storeId: store.id,
      orderId: order.id,
      productId: product.id,
      productName: product.name,
      unitPrice: D("29.90"),
      optionsTotal: D("4.00"),
      quantity: 2,
    };
    await expectRejected(asTenant(app, tenant.id).orderItem.create({ data: { ...item, totalPrice: D("59.80") } }), 422);
    await expect(asTenant(app, tenant.id).orderItem.create({ data: { ...item, totalPrice: D("67.80") } })).resolves.toBeTruthy();
  });

  it("permite no máximo um pagamento liquidado por pedido", async () => {
    const { tenant, store } = await createTenantWithStore(app, "pagamentos");
    const customer = await createCustomer(app, tenant.id);
    const order = await createOrder(app, store, customer.id);
    const payment = (key: string, status: "APPROVED" | "DECLINED") =>
      asTenant(app, tenant.id).payment.create({
        data: {
          tenantId: tenant.id,
          storeId: store.id,
          orderId: order.id,
          provider: "MANUAL",
          method: "CASH",
          status,
          amount: D("29.90"),
          idempotencyKey: key,
        },
      });

    await payment("p1", "DECLINED");
    await payment("p2", "APPROVED");
    await expectRejected(payment("p3", "APPROVED"), 409);
  });
});

describe("memberships", () => {
  it("só SUPER_ADMIN pode existir sem tenant, e CUSTOMER não é membership", async () => {
    const { tenant } = await createTenantWithStore(app, "membros");
    const user = await app.user.create({ data: { email: "ana@exemplo.com", name: "Ana", passwordHash: "x" } });

    await expectRejected(app.membership.create({ data: { userId: user.id, roleKey: "OWNER" } }), 422);
    await expectRejected(
      app.membership.create({ data: { userId: user.id, roleKey: "SUPER_ADMIN", tenantId: tenant.id } }),
      422,
    );
    await expectRejected(
      app.membership.create({ data: { userId: user.id, roleKey: "CUSTOMER", tenantId: tenant.id } }),
      422,
    );
    await expect(
      app.membership.create({ data: { userId: user.id, roleKey: "OWNER", tenantId: tenant.id } }),
    ).resolves.toBeTruthy();
  });

  it("e-mail de usuário sempre em minúsculas", async () => {
    await expectRejected(app.user.create({ data: { email: "Ana@Exemplo.com", name: "Ana", passwordHash: "x" } }), 422);
  });
});
