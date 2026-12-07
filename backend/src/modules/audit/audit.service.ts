import type { Prisma } from "@/generated/prisma/client";
import { getPrisma } from "@/shared/database/prisma";
import { withTenant, type PlatformDb, type TenantDb } from "@/shared/database/tenant-context";
import { buildPageMeta, toSkipTake, type PageMeta } from "@/shared/http/pagination";

import type { AuditListQuery } from "./audit.schemas";

/**
 * Trilha de auditoria (LGPD: "registro de operações relevantes").
 *
 * Gravada NA MESMA TRANSAÇÃO da operação auditada: se a operação falha, o
 * registro não existe; se o registro falha, a operação é desfeita.
 *
 * Regras: metadata nunca leva senhas, tokens, e-mails ou documentos; apenas
 * identificadores e os campos alterados. O RLS de audit_logs garante que cada
 * tenant só lê os próprios registros (e a plataforma só os de tenant NULL).
 */

export const AuditAction = {
  AUTH_SIGNUP_REQUESTED: "auth.signup_requested",
  AUTH_LOGIN: "auth.login",
  AUTH_LOGOUT: "auth.logout",
  AUTH_PASSWORD_SET: "auth.password_set",
  AUTH_PASSWORD_CHANGED: "auth.password_changed",
  AUTH_SESSIONS_REVOKED: "auth.sessions_revoked",
  USER_PROFILE_UPDATED: "user.profile_updated",
  TENANT_CREATED: "tenant.created",
  TENANT_UPDATED: "tenant.updated",
  TENANT_STATUS_CHANGED: "tenant.status_changed",
  STORE_CREATED: "store.created",
  STORE_UPDATED: "store.updated",
  STORE_STATUS_CHANGED: "store.status_changed",
  MEMBERSHIP_CREATED: "membership.created",
  MEMBERSHIP_UPDATED: "membership.updated",
  MEMBERSHIP_REVOKED: "membership.revoked",
  MEMBERSHIP_INVITATION_SENT: "membership.invitation_sent",
  CATEGORY_CREATED: "category.created",
  CATEGORY_UPDATED: "category.updated",
  CATEGORY_DELETED: "category.deleted",
  PRODUCT_CREATED: "product.created",
  PRODUCT_UPDATED: "product.updated",
  PRODUCT_DELETED: "product.deleted",
  PRODUCT_AVAILABILITY_CHANGED: "product.availability_changed",
  OPTION_GROUP_CREATED: "option_group.created",
  OPTION_GROUP_UPDATED: "option_group.updated",
  OPTION_GROUP_DELETED: "option_group.deleted",
  OPTION_CREATED: "option.created",
  OPTION_UPDATED: "option.updated",
  OPTION_DELETED: "option.deleted",
  OPTION_AVAILABILITY_CHANGED: "option.availability_changed",
  COUPON_CREATED: "coupon.created",
  COUPON_UPDATED: "coupon.updated",
  COUPON_DELETED: "coupon.deleted",
  COURIER_CREATED: "courier.created",
  COURIER_UPDATED: "courier.updated",
  COURIER_DELETED: "courier.deleted",
  DELIVERY_ASSIGNED: "delivery.assigned",
  CUSTOMER_EXPORTED: "customer.exported",
  CUSTOMER_ANONYMIZED: "customer.anonymized",
} as const;

export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export interface AuditEntry {
  actorUserId: string | null;
  action: AuditAction;
  entityType: "user" | "session" | "tenant" | "store" | "membership" | "category" | "product" | "option_group" | "option" | "coupon" | "courier" | "delivery" | "customer";
  entityId?: string | null;
  metadata?: Prisma.InputJsonObject;
  ipAddress?: string | null;
}

/** Registro no escopo de um tenant (a transação precisa estar vinculada a ele). */
export async function auditTenant(db: TenantDb, tenantId: string, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({ data: toData(tenantId, entry) });
}

/** Registro de plataforma (tenant_id NULL), fora de contexto de tenant. */
export async function auditPlatform(db: PlatformDb, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({ data: toData(null, entry) });
}

function toData(tenantId: string | null, entry: AuditEntry): Prisma.AuditLogUncheckedCreateInput {
  return {
    tenantId,
    actorUserId: entry.actorUserId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    ...(entry.metadata ? { metadata: entry.metadata } : {}),
    ipAddress: entry.ipAddress ?? null,
  };
}

// -----------------------------------------------------------------------------
// Consulta
// -----------------------------------------------------------------------------

const auditSelect = {
  id: true,
  tenantId: true,
  action: true,
  entityType: true,
  entityId: true,
  metadata: true,
  ipAddress: true,
  createdAt: true,
  actorUser: { select: { id: true, name: true, email: true } },
} as const;

type AuditRow = Prisma.AuditLogGetPayload<{ select: typeof auditSelect }>;

export function auditLogDto(row: AuditRow) {
  return {
    id: row.id,
    tenantId: row.tenantId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    metadata: row.metadata ?? null,
    ipAddress: row.ipAddress,
    actor: row.actorUser ? { id: row.actorUser.id, name: row.actorUser.name, email: row.actorUser.email } : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export type AuditLogDto = ReturnType<typeof auditLogDto>;

async function listWith(
  db: Prisma.TransactionClient,
  query: AuditListQuery,
): Promise<{ items: AuditLogDto[]; meta: PageMeta }> {
  const where: Prisma.AuditLogWhereInput = {
    ...(query.action ? { action: query.action } : {}),
    ...(query.entityType ? { entityType: query.entityType } : {}),
    ...(query.entityId ? { entityId: query.entityId } : {}),
  };
  // Sequencial: dentro de uma transação todas as consultas usam a MESMA conexão.
  const total = await db.auditLog.count({ where });
  const rows = await db.auditLog.findMany({
    where,
    select: auditSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...toSkipTake(query),
  });
  return { items: rows.map(auditLogDto), meta: buildPageMeta(total, query) };
}

/** Auditoria de um tenant: o RLS restringe a consulta ao tenant da transação. */
export function listTenantAuditLogs(tenantId: string, query: AuditListQuery) {
  return withTenant(tenantId, (db) => listWith(db, query));
}

/** Auditoria da plataforma: sem contexto de tenant, o RLS só devolve registros de plataforma. */
export function listPlatformAuditLogs(query: AuditListQuery) {
  return getPrisma().$transaction((tx) => listWith(tx, query));
}
