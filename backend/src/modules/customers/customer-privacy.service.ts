import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { ACTIVE_STATUSES } from "@/modules/orders/order-state";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";

/**
 * Direitos do titular (LGPD, art. 18) — Fase 5. Permissão `customers.manage`
 * (só o proprietário). O cliente é da EMPRESA: a operação vale para todas as
 * lojas dela, e a loja do painel serve só para localizá-lo.
 *
 *  • Exportar: JSON com cadastro, endereços e pedidos (portabilidade/acesso).
 *  • Anonimizar: remove nome, telefone, e-mail, endereços salvos e o endereço
 *    exato/observações dos pedidos. Mantém o que a loja precisa para contas e
 *    estatística: valores, itens, datas e bairro/cidade. Irreversível; recusada
 *    com pedido em andamento. O telefone fica livre: um pedido novo com ele
 *    gera um cliente novo.
 *  • Auditoria registra QUEM fez e QUANDO — sem copiar os dados pessoais.
 */

export const CUSTOMER_HAS_ACTIVE_ORDERS = "CUSTOMER_HAS_ACTIVE_ORDERS";
export const CUSTOMER_ALREADY_ANONYMIZED = "CUSTOMER_ALREADY_ANONYMIZED";
export const ANONYMIZED_NAME = "Cliente anonimizado";

async function findTenantCustomer(db: TenantDb, access: StoreAccess, customerId: string) {
  const customer = await db.customer.findFirst({
    where: { tenantId: access.tenantId, id: customerId, deletedAt: null, orders: { some: { storeId: access.storeId } } },
    select: { id: true, name: true, phone: true, email: true, marketingOptIn: true, anonymizedAt: true, createdAt: true },
  });
  if (!customer) throw new NotFoundError("Cliente não encontrado.");
  return customer;
}

export async function exportCustomerData(access: StoreAccess, customerId: string, client: ClientInfo) {
  return withTenant(access.tenantId, async (db) => {
    const customer = await findTenantCustomer(db, access, customerId);
    const addresses = await db.address.findMany({
      where: { tenantId: access.tenantId, customerId, deletedAt: null },
      select: { street: true, number: true, complement: true, district: true, city: true, state: true, postalCode: true, reference: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    const orders = await db.order.findMany({
      where: { tenantId: access.tenantId, customerId },
      select: {
        id: true,
        number: true,
        status: true,
        fulfillmentType: true,
        paymentMethod: true,
        customerName: true,
        customerPhone: true,
        notes: true,
        subtotal: true,
        discountTotal: true,
        deliveryFee: true,
        total: true,
        couponCode: true,
        createdAt: true,
        store: { select: { name: true } },
        items: { select: { productName: true, quantity: true, totalPrice: true, notes: true }, orderBy: { createdAt: "asc" } },
        delivery: { select: { street: true, number: true, complement: true, district: true, city: true, state: true, postalCode: true, reference: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.CUSTOMER_EXPORTED,
      entityType: "customer",
      entityId: customerId,
      metadata: { storeId: access.storeId, orders: orders.length },
      ipAddress: client.ipAddress,
    });
    return {
      exportedAt: new Date().toISOString(),
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        marketingOptIn: customer.marketingOptIn,
        anonymizedAt: customer.anonymizedAt?.toISOString() ?? null,
        createdAt: customer.createdAt.toISOString(),
      },
      addresses: addresses.map((address) => ({ ...address, createdAt: address.createdAt.toISOString() })),
      orders: orders.map((order) => ({
        number: order.number,
        store: order.store.name,
        status: order.status,
        fulfillmentType: order.fulfillmentType,
        paymentMethod: order.paymentMethod,
        customerName: order.customerName,
        customerPhone: order.customerPhone || null,
        notes: order.notes,
        subtotal: order.subtotal.toFixed(2),
        discountTotal: order.discountTotal.toFixed(2),
        deliveryFee: order.deliveryFee.toFixed(2),
        total: order.total.toFixed(2),
        couponCode: order.couponCode,
        createdAt: order.createdAt.toISOString(),
        items: order.items.map((item) => ({ name: item.productName, quantity: item.quantity, total: item.totalPrice.toFixed(2), notes: item.notes })),
        deliveryAddress: order.delivery,
      })),
    };
  });
}
export type CustomerExport = Awaited<ReturnType<typeof exportCustomerData>>;

export async function anonymizeCustomer(access: StoreAccess, customerId: string, client: ClientInfo): Promise<{ anonymizedAt: string; orders: number }> {
  return withTenant(access.tenantId, async (db) => {
    // Trava o cliente: um checkout simultâneo com o mesmo telefone espera o fim.
    await db.$queryRaw`SELECT id FROM customers WHERE tenant_id = ${access.tenantId}::uuid AND id = ${customerId}::uuid FOR UPDATE`;
    const customer = await findTenantCustomer(db, access, customerId);
    if (customer.anonymizedAt) throw new AppError(409, CUSTOMER_ALREADY_ANONYMIZED, "Este cliente já foi anonimizado.");
    const active = await db.order.count({ where: { tenantId: access.tenantId, customerId, status: { in: [...ACTIVE_STATUSES] } } });
    if (active > 0) {
      throw new AppError(409, CUSTOMER_HAS_ACTIVE_ORDERS, `O cliente tem ${active} pedido(s) em andamento. Conclua ou cancele antes de anonimizar.`);
    }
    const now = new Date();
    const orders = await db.order.findMany({ where: { tenantId: access.tenantId, customerId }, select: { id: true, storeId: true } });
    const orderIds = orders.map((order) => order.id);

    await db.customer.updateMany({
      where: { tenantId: access.tenantId, id: customerId },
      data: { name: ANONYMIZED_NAME, phone: null, email: null, marketingOptIn: false, userId: null, anonymizedAt: now },
    });
    await db.address.deleteMany({ where: { tenantId: access.tenantId, customerId } });
    await db.cart.deleteMany({ where: { tenantId: access.tenantId, customerId } });
    if (orderIds.length > 0) {
      await db.order.updateMany({
        where: { tenantId: access.tenantId, id: { in: orderIds } },
        data: { customerName: ANONYMIZED_NAME, customerPhone: "", notes: null },
      });
      await db.orderItem.updateMany({ where: { tenantId: access.tenantId, orderId: { in: orderIds } }, data: { notes: null } });
      await db.delivery.updateMany({
        where: { tenantId: access.tenantId, orderId: { in: orderIds } },
        data: { street: "Endereço anonimizado", number: "s/n", complement: null, reference: null, postalCode: null, latitude: null, longitude: null },
      });
    }
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.CUSTOMER_ANONYMIZED,
      entityType: "customer",
      entityId: customerId,
      metadata: { storeId: access.storeId, orders: orderIds.length },
      ipAddress: client.ipAddress,
    });
    return { anonymizedAt: now.toISOString(), orders: orderIds.length };
  });
}
