import type { Prisma } from "@/generated/prisma/client";
import type { OrderStatus } from "@/generated/prisma/enums";
import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { changedFields } from "@/modules/catalog/catalog-shared";
import { courierUserIdsFor, publishOrderEvent, type PendingOrderEvent } from "@/modules/orders/order-events";
import { buildStaffOrderView, orderSelect, type StaffOrderView } from "@/modules/orders/orders.dto";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, BusinessRuleError, NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";

import { COURIERS_PER_TENANT, type AssignCourierInput, type CreateCourierInput, type UpdateCourierInput } from "./couriers.schemas";

/**
 * Entregadores (Fase 5) e atribuição de entregas.
 *
 *  • O entregador é da EMPRESA (serve a todas as lojas dela). Pode ser só um
 *    cadastro (motoboy parceiro: a equipe atualiza as etapas por ele) ou estar
 *    vinculado a um membro com papel Entregador, que então vê no painel SÓ as
 *    entregas atribuídas a ele e marca saída/entrega/não entrega.
 *  • Atribuir/trocar: enquanto o pedido não saiu para entrega. Sair para
 *    entrega exige entregador (409 COURIER_REQUIRED na máquina de estados).
 */

export const COURIER_USER_INVALID = "COURIER_USER_INVALID";
export const COURIER_USER_TAKEN = "COURIER_USER_TAKEN";
export const COURIER_BUSY = "COURIER_BUSY";
export const COURIER_LIMIT = "COURIER_LIMIT";
export const COURIER_UNAVAILABLE = "COURIER_UNAVAILABLE";
export const ASSIGNMENT_NOT_ALLOWED = "ASSIGNMENT_NOT_ALLOWED";

const OPEN_DELIVERY_STATUSES = ["ASSIGNED", "PICKED_UP"] as const;
const ASSIGNABLE_ORDER_STATUSES: readonly OrderStatus[] = ["PLACED", "CONFIRMED", "PREPARING", "READY"];

const courierSelect = {
  id: true,
  name: true,
  phone: true,
  vehicleType: true,
  userId: true,
  isActive: true,
  createdAt: true,
  user: { select: { name: true } },
} as const satisfies Prisma.CourierSelect;
type CourierRow = Prisma.CourierGetPayload<{ select: typeof courierSelect }>;

function courierDto(row: CourierRow, activeDeliveries: number) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    vehicleType: row.vehicleType,
    userId: row.userId,
    userName: row.user?.name ?? null,
    isActive: row.isActive,
    activeDeliveries,
    createdAt: row.createdAt.toISOString(),
  };
}
export type CourierDto = ReturnType<typeof courierDto>;

async function activeDeliveryCounts(db: TenantDb, tenantId: string, courierIds: readonly string[]): Promise<Map<string, number>> {
  if (courierIds.length === 0) return new Map();
  const rows = await db.delivery.groupBy({
    by: ["courierId"],
    where: { tenantId, courierId: { in: [...courierIds] }, status: { in: [...OPEN_DELIVERY_STATUSES] } },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.courierId ?? "", row._count._all]));
}

async function findCourier(db: TenantDb, tenantId: string, courierId: string): Promise<CourierRow> {
  const row = await db.courier.findFirst({ where: { tenantId, id: courierId, deletedAt: null }, select: courierSelect });
  if (!row) throw new NotFoundError("Entregador não encontrado.");
  return row;
}

async function toDto(db: TenantDb, tenantId: string, row: CourierRow): Promise<CourierDto> {
  return courierDto(row, (await activeDeliveryCounts(db, tenantId, [row.id])).get(row.id) ?? 0);
}

/** O vínculo só vale para membro desta empresa, com papel Entregador, que alcance esta loja. */
async function assertLinkableUser(db: TenantDb, access: StoreAccess, userId: string, courierId?: string): Promise<void> {
  const membership = await db.membership.findFirst({
    where: {
      tenantId: access.tenantId,
      userId,
      roleKey: "DELIVERY",
      status: { in: ["ACTIVE", "INVITED"] },
      OR: [{ storeId: null }, { storeId: access.storeId }],
    },
    select: { id: true },
  });
  if (!membership) {
    throw new BusinessRuleError(COURIER_USER_INVALID, "Escolha um membro da equipe com o papel Entregador que tenha acesso a esta loja.");
  }
  const linked = await db.courier.findFirst({ where: { tenantId: access.tenantId, userId, ...(courierId ? { id: { not: courierId } } : {}) }, select: { name: true } });
  if (linked) throw new AppError(409, COURIER_USER_TAKEN, `Este membro já está vinculado ao entregador ${linked.name}.`);
}

export async function listCouriers(access: StoreAccess): Promise<CourierDto[]> {
  return withTenant(access.tenantId, async (db) => {
    const rows = await db.courier.findMany({ where: { tenantId: access.tenantId, deletedAt: null }, select: courierSelect, orderBy: [{ isActive: "desc" }, { name: "asc" }] });
    const counts = await activeDeliveryCounts(db, access.tenantId, rows.map((row) => row.id));
    return rows.map((row) => courierDto(row, counts.get(row.id) ?? 0));
  });
}

/** Membros com papel Entregador que podem ser vinculados (só id e nome). */
export async function listCourierCandidates(access: StoreAccess): Promise<Array<{ userId: string; name: string }>> {
  return withTenant(access.tenantId, async (db) => {
    const memberships = await db.membership.findMany({
      where: { tenantId: access.tenantId, roleKey: "DELIVERY", status: { in: ["ACTIVE", "INVITED"] }, OR: [{ storeId: null }, { storeId: access.storeId }] },
      select: { userId: true, user: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });
    return memberships.map((membership) => ({ userId: membership.userId, name: membership.user.name }));
  });
}

export async function createCourier(access: StoreAccess, input: CreateCourierInput, client: ClientInfo): Promise<CourierDto> {
  return withTenant(access.tenantId, async (db) => {
    const count = await db.courier.count({ where: { tenantId: access.tenantId, deletedAt: null } });
    if (count >= COURIERS_PER_TENANT) throw new BusinessRuleError(COURIER_LIMIT, `Limite de ${COURIERS_PER_TENANT} entregadores.`);
    if (input.userId) await assertLinkableUser(db, access, input.userId);
    const row = await db.courier.create({
      data: { tenantId: access.tenantId, name: input.name, phone: input.phone, vehicleType: input.vehicleType, userId: input.userId, isActive: input.isActive },
      select: courierSelect,
    });
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.COURIER_CREATED,
      entityType: "courier",
      entityId: row.id,
      metadata: { linkedUser: Boolean(input.userId) },
      ipAddress: client.ipAddress,
    });
    return toDto(db, access.tenantId, row);
  });
}

export async function updateCourier(access: StoreAccess, courierId: string, input: UpdateCourierInput, client: ClientInfo): Promise<CourierDto> {
  return withTenant(access.tenantId, async (db) => {
    await findCourier(db, access.tenantId, courierId);
    if (input.userId) await assertLinkableUser(db, access, input.userId, courierId);
    await db.courier.updateMany({ where: { tenantId: access.tenantId, id: courierId, deletedAt: null }, data: input });
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.COURIER_UPDATED,
      entityType: "courier",
      entityId: courierId,
      metadata: { fields: changedFields(input) },
      ipAddress: client.ipAddress,
    });
    return toDto(db, access.tenantId, await findCourier(db, access.tenantId, courierId));
  });
}

/** Remove (arquiva) o entregador. Com entrega em andamento → 409; o vínculo com o usuário é liberado. */
export async function deleteCourier(access: StoreAccess, courierId: string, client: ClientInfo): Promise<void> {
  await withTenant(access.tenantId, async (db) => {
    await findCourier(db, access.tenantId, courierId);
    const open = (await activeDeliveryCounts(db, access.tenantId, [courierId])).get(courierId) ?? 0;
    if (open > 0) throw new AppError(409, COURIER_BUSY, `Este entregador tem ${open} entrega(s) em andamento. Reatribua ou conclua antes de remover.`);
    await db.courier.updateMany({ where: { tenantId: access.tenantId, id: courierId }, data: { deletedAt: new Date(), isActive: false, userId: null } });
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.COURIER_DELETED,
      entityType: "courier",
      entityId: courierId,
      ipAddress: client.ipAddress,
    });
  });
}

/** Atribui, troca ou remove o entregador de um pedido de entrega. */
export async function assignCourier(access: StoreAccess, orderId: string, input: AssignCourierInput, client: ClientInfo): Promise<StaffOrderView> {
  const { view, event } = await withTenant(access.tenantId, async (db) => {
    const order = await db.order.findFirst({ where: { storeId: access.storeId, id: orderId }, select: orderSelect });
    if (!order) throw new NotFoundError("Pedido não encontrado.");
    if (order.fulfillmentType !== "DELIVERY") throw new BusinessRuleError(ASSIGNMENT_NOT_ALLOWED, "Pedido para retirada não tem entregador.");
    if (!ASSIGNABLE_ORDER_STATUSES.includes(order.status)) {
      throw new BusinessRuleError(ASSIGNMENT_NOT_ALLOWED, "O entregador só pode ser trocado antes de o pedido sair para entrega.");
    }
    if (input.courierId) {
      const courier = await db.courier.findFirst({ where: { tenantId: access.tenantId, id: input.courierId, deletedAt: null }, select: { isActive: true } });
      if (!courier) throw new NotFoundError("Entregador não encontrado.");
      if (!courier.isActive) throw new BusinessRuleError(COURIER_UNAVAILABLE, "Este entregador está inativo.");
    }
    const previousCourierUsers = await courierUserIdsFor(db, access.storeId, orderId);
    const now = new Date();
    // Condicional: se o pedido acabou de sair para entrega (outra tela), nada muda.
    const updated = await db.delivery.updateMany({
      where: { storeId: access.storeId, orderId, status: { in: ["PENDING", "ASSIGNED", "FAILED"] } },
      data: input.courierId
        ? { courierId: input.courierId, status: "ASSIGNED", assignedAt: now }
        : { courierId: null, status: "PENDING", assignedAt: null },
    });
    if (updated.count === 0) throw new BusinessRuleError(ASSIGNMENT_NOT_ALLOWED, "O entregador só pode ser trocado antes de o pedido sair para entrega.");
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.DELIVERY_ASSIGNED,
      entityType: "delivery",
      entityId: orderId,
      metadata: { storeId: access.storeId, courierId: input.courierId },
      ipAddress: client.ipAddress,
    });
    const courierUserIds = [...new Set([...previousCourierUsers, ...(await courierUserIdsFor(db, access.storeId, orderId))])];
    const event: PendingOrderEvent = { type: "order.updated", order, courierUserIds };
    return { view: await buildStaffOrderView(db, order, access.permissions), event };
  });
  await publishOrderEvent(event);
  return view;
}
