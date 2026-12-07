import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";

import { asTenant, catchPrismaError, createAppClient, createOwnerClient, truncateAll } from "../helpers/db";
import {
  createCategory,
  createCustomer,
  createOrder,
  createProduct,
  createTenantWithStore,
} from "../helpers/fixtures";

/**
 * Isolamento multi-tenant garantido pelo PRÓPRIO BANCO (FKs compostas):
 * mesmo que um service tenha bug e use um ID de outra loja/tenant, o PostgreSQL
 * rejeita a gravação. Executado com o papel da aplicação (food_app).
 */

const app = createAppClient();
const owner = createOwnerClient();

beforeEach(async () => {
  await truncateAll(owner);
});

afterAll(async () => {
  await Promise.all([app.$disconnect(), owner.$disconnect()]);
});

async function twoTenants() {
  const a = await createTenantWithStore(app, "loja-a");
  const b = await createTenantWithStore(app, "loja-b");
  return { a, b };
}

const FK_VIOLATION = "P2003";

describe("FKs compostas — referências cruzadas entre lojas/tenants", () => {
  it("aceita produto com categoria da mesma loja", async () => {
    const { a } = await twoTenants();
    const category = await createCategory(app, a.store);
    await expect(createProduct(app, a.store, category.id)).resolves.toMatchObject({ storeId: a.store.id });
  });

  it("rejeita produto apontando para categoria de outra loja", async () => {
    const { a, b } = await twoTenants();
    const foreignCategory = await createCategory(app, b.store);
    const error = await catchPrismaError(createProduct(app, a.store, foreignCategory.id));
    expect(error.code).toBe(FK_VIOLATION);
  });

  it("rejeita linha cujo tenant_id não corresponde ao tenant da loja", async () => {
    const { a, b } = await twoTenants();
    const error = await catchPrismaError(
      asTenant(app, a.tenant.id).category.create({ data: { tenantId: a.tenant.id, storeId: b.store.id, name: "Intrusa" } }),
    );
    expect(error.code).toBe(FK_VIOLATION);
  });

  it("rejeita item de pedido com produto de outra loja", async () => {
    const { a, b } = await twoTenants();
    const customer = await createCustomer(app, a.tenant.id);
    const order = await createOrder(app, a.store, customer.id);
    const foreignProduct = await createProduct(app, b.store, (await createCategory(app, b.store)).id);

    const error = await catchPrismaError(
      asTenant(app, a.tenant.id).orderItem.create({
        data: {
          tenantId: a.tenant.id,
          storeId: a.store.id,
          orderId: order.id,
          productId: foreignProduct.id,
          productName: foreignProduct.name,
          unitPrice: new Prisma.Decimal("29.90"),
          quantity: 1,
          totalPrice: new Prisma.Decimal("29.90"),
        },
      }),
    );
    expect(error.code).toBe(FK_VIOLATION);
  });

  it("rejeita pedido com cliente de outro tenant", async () => {
    const { a, b } = await twoTenants();
    const foreignCustomer = await createCustomer(app, b.tenant.id);
    const error = await catchPrismaError(createOrder(app, a.store, foreignCustomer.id));
    expect(error.code).toBe(FK_VIOLATION);
  });

  it("rejeita adicional de outra loja no carrinho", async () => {
    const { a, b } = await twoTenants();
    const product = await createProduct(app, a.store, (await createCategory(app, a.store)).id);
    const foreignGroup = await asTenant(app, b.tenant.id).optionGroup.create({
      data: { tenantId: b.tenant.id, storeId: b.store.id, name: "Adicionais" },
    });
    const foreignOption = await asTenant(app, b.tenant.id).productOption.create({
      data: { tenantId: b.tenant.id, storeId: b.store.id, optionGroupId: foreignGroup.id, name: "Bacon" },
    });
    const guest = await app.guestSession.create({
      data: { tokenHash: "a".repeat(64), expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const cart = await asTenant(app, a.tenant.id).cart.create({
      data: {
        tenantId: a.tenant.id,
        storeId: a.store.id,
        guestSessionId: guest.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const item = await asTenant(app, a.tenant.id).cartItem.create({
      data: {
        tenantId: a.tenant.id,
        storeId: a.store.id,
        cartId: cart.id,
        productId: product.id,
        quantity: 1,
        unitPriceSnapshot: new Prisma.Decimal("29.90"),
      },
    });

    const error = await catchPrismaError(
      asTenant(app, a.tenant.id).cartItemOption.create({
        data: { tenantId: a.tenant.id, storeId: a.store.id, cartItemId: item.id, optionId: foreignOption.id },
      }),
    );
    expect(error.code).toBe(FK_VIOLATION);
  });

  it("rejeita vincular grupo de adicionais de outra loja a um produto", async () => {
    const { a, b } = await twoTenants();
    const product = await createProduct(app, a.store, (await createCategory(app, a.store)).id);
    const foreignGroup = await asTenant(app, b.tenant.id).optionGroup.create({
      data: { tenantId: b.tenant.id, storeId: b.store.id, name: "Tamanho" },
    });
    const error = await catchPrismaError(
      asTenant(app, a.tenant.id).productOptionGroup.create({
        data: { tenantId: a.tenant.id, storeId: a.store.id, productId: product.id, optionGroupId: foreignGroup.id },
      }),
    );
    expect(error.code).toBe(FK_VIOLATION);
  });

  it("rejeita cupom de uma loja restrito a produto de outra", async () => {
    const { a, b } = await twoTenants();
    const coupon = await asTenant(app, a.tenant.id).coupon.create({
      data: {
        tenantId: a.tenant.id,
        storeId: a.store.id,
        code: "BEMVINDO10",
        discountType: "PERCENTAGE",
        discountValue: new Prisma.Decimal("10"),
        scope: "ITEMS",
      },
    });
    const foreignProduct = await createProduct(app, b.store, (await createCategory(app, b.store)).id);
    const error = await catchPrismaError(
      asTenant(app, a.tenant.id).couponProduct.create({
        data: { tenantId: a.tenant.id, storeId: a.store.id, couponId: coupon.id, productId: foreignProduct.id },
      }),
    );
    expect(error.code).toBe(FK_VIOLATION);
  });

  it("rejeita membership restrita a uma loja de outro tenant", async () => {
    const { a, b } = await twoTenants();
    const user = await app.user.create({
      data: { email: "dono@loja-a.com", name: "Dono", passwordHash: "argon2id$placeholder" },
    });
    const error = await catchPrismaError(
      app.membership.create({
        data: { userId: user.id, roleKey: "MANAGER", tenantId: a.tenant.id, storeId: b.store.id },
      }),
    );
    expect(error.code).toBe(FK_VIOLATION);
  });
});
