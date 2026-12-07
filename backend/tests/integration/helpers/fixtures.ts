import { randomBytes, randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";

/**
 * Fábricas mínimas para montar cenários de teste. Valores determinísticos e
 * explícitos; nada aqui é usado fora da suíte de testes.
 */

export async function createTenantWithStore(db: PrismaClient, slug: string) {
  const tenant = await db.tenant.create({ data: { name: `Tenant ${slug}` } });
  const store = await db.store.create({ data: { tenantId: tenant.id, name: `Loja ${slug}`, slug } });
  return { tenant, store };
}

type StoreRef = { tenantId: string; id: string };

export function createCategory(db: PrismaClient, store: StoreRef, name = "Lanches") {
  return db.category.create({ data: { tenantId: store.tenantId, storeId: store.id, name } });
}

export function createProduct(
  db: PrismaClient,
  store: StoreRef,
  categoryId: string,
  overrides: Partial<Prisma.ProductUncheckedCreateInput> = {},
) {
  return db.product.create({
    data: {
      tenantId: store.tenantId,
      storeId: store.id,
      categoryId,
      name: "X-Burger",
      price: new Prisma.Decimal("29.90"),
      ...overrides,
    },
  });
}

export function createCustomer(db: PrismaClient, tenantId: string, phone = "+5521999990000") {
  return db.customer.create({ data: { tenantId, name: "Cliente Teste", phone } });
}

/** Pedido mínimo consistente (subtotal 29.90, sem desconto/taxa). */
export async function createOrder(
  db: PrismaClient,
  store: StoreRef,
  customerId: string,
  overrides: Partial<Prisma.OrderUncheckedCreateInput> = {},
) {
  const sequence = await db.store.update({
    where: { id: store.id },
    data: { orderSequence: { increment: 1 } },
    select: { orderSequence: true },
  });
  return db.order.create({
    data: {
      tenantId: store.tenantId,
      storeId: store.id,
      number: sequence.orderSequence,
      customerId,
      status: "PLACED",
      fulfillmentType: "PICKUP",
      paymentMethod: "CASH",
      customerName: "Cliente Teste",
      customerPhone: "+5521999990000",
      subtotal: new Prisma.Decimal("29.90"),
      total: new Prisma.Decimal("29.90"),
      idempotencyKey: randomUUID(),
      requestHash: randomBytes(32).toString("hex"),
      trackingTokenHash: randomBytes(32).toString("hex"),
      ...overrides,
    },
  });
}

export async function ensureRoles(db: PrismaClient) {
  const roles = [
    { key: "SUPER_ADMIN", name: "Super administrador", scope: "PLATFORM" },
    { key: "OWNER", name: "Proprietário", scope: "TENANT" },
    { key: "CUSTOMER", name: "Cliente", scope: "CUSTOMER" },
  ] as const;
  for (const role of roles) {
    await db.role.upsert({ where: { key: role.key }, update: {}, create: role });
  }
}
