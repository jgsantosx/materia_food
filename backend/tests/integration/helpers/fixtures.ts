import { randomBytes, randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";

import { asTenant } from "./db";

/**
 * Fábricas mínimas para montar cenários de teste. Valores determinísticos e
 * explícitos; nada aqui é usado fora da suíte de testes. Tabelas sob RLS são
 * gravadas no contexto do tenant dono da linha (asTenant).
 */

export async function createTenantWithStore(db: PrismaClient, slug: string) {
  const tenant = await db.tenant.create({ data: { name: `Tenant ${slug}` } });
  const store = await db.store.create({ data: { tenantId: tenant.id, name: `Loja ${slug}`, slug } });
  return { tenant, store };
}

type StoreRef = { tenantId: string; id: string };

export function createCategory(db: PrismaClient, store: StoreRef, name = "Lanches") {
  return asTenant(db, store.tenantId).category.create({ data: { tenantId: store.tenantId, storeId: store.id, name } });
}

export function createProduct(
  db: PrismaClient,
  store: StoreRef,
  categoryId: string,
  overrides: Partial<Prisma.ProductUncheckedCreateInput> = {},
) {
  return asTenant(db, store.tenantId).product.create({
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
  return asTenant(db, tenantId).customer.create({ data: { tenantId, name: "Cliente Teste", phone } });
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
  return asTenant(db, store.tenantId).order.create({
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
