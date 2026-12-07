import type { Prisma } from "@/generated/prisma/client";
import type { StoreAccess } from "@/modules/access/access.service";
import { normalizePlaceName } from "@/modules/delivery/delivery-fee";
import type { CheckoutAddress } from "@/modules/orders/checkout.schemas";
import { buildPageMeta, toSkipTake, type PageMeta } from "@/shared/http/pagination";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { NotFoundError } from "@/shared/errors";

import type { ListCustomersQuery } from "./customers.schemas";

/**
 * Clientes do tenant (compartilhados entre as unidades da empresa, D2).
 *
 *  • Checkout sem conta: o cliente é encontrado ou criado pelo TELEFONE
 *    (único por empresa). Nenhum endpoint público devolve dados cadastrados a
 *    partir de um telefone digitado; o nome do cadastro não é sobrescrito por
 *    um checkout (o pedido guarda o nome informado, como snapshot).
 *  • Endereços usados na entrega ficam no cadastro para a EQUIPE consultar
 *    (até 20 por cliente; repetidos não duplicam).
 *  • A equipe só enxerga clientes que já pediram NA LOJA autorizada.
 */

const MAX_ADDRESSES_PER_CUSTOMER = 20;
const COUNTED_EXCLUDED_STATUSES = ["CANCELED", "REJECTED"] as const;

export async function findOrCreateCheckoutCustomer(db: TenantDb, tenantId: string, customer: { name: string; phone: string }): Promise<string> {
  // ON CONFLICT DO NOTHING: checkouts simultâneos com o mesmo telefone não colidem.
  await db.customer.createMany({ data: [{ tenantId, name: customer.name, phone: customer.phone }], skipDuplicates: true });
  const row = await db.customer.findFirst({ where: { tenantId, phone: customer.phone }, select: { id: true } });
  if (!row) throw new Error("cliente não encontrado após a criação");
  return row.id;
}

function addressKey(address: { street: string; number: string; complement?: string | null; district: string; city: string; state: string }): string {
  return [address.street, address.number, address.complement ?? "", address.district, address.city, address.state].map(normalizePlaceName).join("|");
}

export async function rememberAddress(db: TenantDb, tenantId: string, customerId: string, address: CheckoutAddress): Promise<void> {
  const existing = await db.address.findMany({
    where: { tenantId, customerId, deletedAt: null },
    select: { id: true, street: true, number: true, complement: true, district: true, city: true, state: true },
  });
  const key = addressKey(address);
  const same = existing.find((candidate) => addressKey(candidate) === key);
  if (same) {
    // Marca como usado agora (ordenação "mais recente primeiro" no painel).
    await db.address.updateMany({ where: { tenantId, id: same.id }, data: { reference: address.reference ?? undefined, postalCode: address.postalCode ?? undefined } });
    return;
  }
  if (existing.length >= MAX_ADDRESSES_PER_CUSTOMER) return;
  await db.address.create({
    data: {
      tenantId,
      customerId,
      street: address.street,
      number: address.number,
      complement: address.complement ?? null,
      district: address.district,
      city: address.city,
      state: address.state,
      postalCode: address.postalCode ?? null,
      reference: address.reference ?? null,
      latitude: address.latitude ?? null,
      longitude: address.longitude ?? null,
    },
  });
}

// -----------------------------------------------------------------------------
// Equipe (customers.read)
// -----------------------------------------------------------------------------

interface CustomerStats {
  ordersCount: number;
  totalSpent: string;
  lastOrderAt: string | null;
}

async function statsFor(db: TenantDb, storeId: string, customerIds: readonly string[]): Promise<Map<string, CustomerStats>> {
  const stats = new Map<string, CustomerStats>();
  if (customerIds.length === 0) return stats;
  const rows = await db.order.groupBy({
    by: ["customerId"],
    where: { storeId, customerId: { in: [...customerIds] }, status: { notIn: [...COUNTED_EXCLUDED_STATUSES] } },
    _count: { _all: true },
    _sum: { total: true },
    _max: { createdAt: true },
  });
  for (const row of rows) {
    stats.set(row.customerId, {
      ordersCount: row._count._all,
      totalSpent: (row._sum.total ?? null)?.toFixed(2) ?? "0.00",
      lastOrderAt: row._max.createdAt?.toISOString() ?? null,
    });
  }
  return stats;
}

const customerSelect = { id: true, name: true, phone: true, anonymizedAt: true, createdAt: true } as const;
type CustomerRow = Prisma.CustomerGetPayload<{ select: typeof customerSelect }>;

function summary(row: CustomerRow, stats: CustomerStats | undefined) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    ordersCount: stats?.ordersCount ?? 0,
    totalSpent: stats?.totalSpent ?? "0.00",
    lastOrderAt: stats?.lastOrderAt ?? null,
    /** LGPD: dados pessoais removidos (Fase 5). */
    anonymizedAt: row.anonymizedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
export type CustomerSummary = ReturnType<typeof summary>;

export async function listCustomers(access: StoreAccess, query: ListCustomersQuery): Promise<{ items: CustomerSummary[]; meta: PageMeta }> {
  return withTenant(access.tenantId, async (db) => {
    const digits = query.q?.replace(/\D/g, "") ?? "";
    const where: Prisma.CustomerWhereInput = {
      tenantId: access.tenantId,
      deletedAt: null,
      orders: { some: { storeId: access.storeId } },
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: "insensitive" } },
              ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
            ],
          }
        : {}),
    };
    const total = await db.customer.count({ where });
    const rows = await db.customer.findMany({ where, select: customerSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...toSkipTake(query) });
    const stats = await statsFor(db, access.storeId, rows.map((row) => row.id));
    return { items: rows.map((row) => summary(row, stats.get(row.id))), meta: buildPageMeta(total, query) };
  });
}

export async function getCustomer(access: StoreAccess, customerId: string) {
  return withTenant(access.tenantId, async (db) => {
    const row = await db.customer.findFirst({
      where: { tenantId: access.tenantId, id: customerId, deletedAt: null, orders: { some: { storeId: access.storeId } } },
      select: customerSelect,
    });
    if (!row) throw new NotFoundError("Cliente não encontrado.");
    const stats = await statsFor(db, access.storeId, [row.id]);
    const addresses = await db.address.findMany({
      where: { tenantId: access.tenantId, customerId: row.id, deletedAt: null },
      select: { id: true, street: true, number: true, complement: true, district: true, city: true, state: true, postalCode: true, reference: true, updatedAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
    const orders = await db.order.findMany({
      where: { storeId: access.storeId, customerId: row.id },
      select: { id: true, number: true, status: true, total: true, fulfillmentType: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 20,
    });
    return {
      ...summary(row, stats.get(row.id)),
      addresses: addresses.map(({ updatedAt, ...address }) => ({ ...address, lastUsedAt: updatedAt.toISOString() })),
      recentOrders: orders.map((order) => ({
        id: order.id,
        number: order.number,
        status: order.status,
        total: order.total.toFixed(2),
        fulfillmentType: order.fulfillmentType,
        createdAt: order.createdAt.toISOString(),
      })),
    };
  });
}
