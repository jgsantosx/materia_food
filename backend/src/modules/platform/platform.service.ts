import type { Prisma } from "@/generated/prisma/client";
import type { PlatformAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { addMember, type Actor } from "@/modules/members/members.service";
import { storeDto, storeSummaryDto, storeSummarySelect } from "@/modules/stores/stores.dto";
import {
  createTenantWithStore,
  rethrowTenantConflict,
  tenantDto,
  tenantSelect,
} from "@/modules/tenants/tenants.service";
import { getPrisma } from "@/shared/database/prisma";
import { withPlatform, withTenant } from "@/shared/database/tenant-context";
import { NotFoundError } from "@/shared/errors";
import { buildPageMeta, toOrderBy, toSkipTake } from "@/shared/http/pagination";
import type { ClientInfo } from "@/shared/security/client-info";

import type { ListTenantsQuery, PlatformCreateTenantInput, PlatformUpdateTenantInput } from "./platform.schemas";

/**
 * Painel SaaS (SUPER_ADMIN): empresas e status de lojas.
 * A plataforma administra o cadastro; não lê dados operacionais das lojas
 * (pedidos, clientes) — isso exigiria um fluxo de suporte auditado próprio.
 */

export async function listTenants(query: ListTenantsQuery) {
  const digits = query.q?.replace(/\D/g, "") ?? "";
  const where: Prisma.TenantWhereInput = {
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { legalName: { contains: query.q, mode: "insensitive" } },
            ...(digits.length >= 3 ? [{ document: { startsWith: digits } }] : []),
          ],
        }
      : {}),
  };
  const prisma = getPrisma();
  const [total, rows] = await Promise.all([
    prisma.tenant.count({ where }),
    prisma.tenant.findMany({
      where,
      select: { ...tenantSelect, _count: { select: { stores: { where: { deletedAt: null } } } } },
      orderBy: [...toOrderBy(query.sort), { id: "asc" }],
      ...toSkipTake(query),
    }),
  ]);
  return {
    items: rows.map((row) => ({ ...tenantDto(row, { includeDocument: true }), storesCount: row._count.stores })),
    meta: buildPageMeta(total, query),
  };
}

export async function getTenantDetails(tenantId: string) {
  const prisma = getPrisma();
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId, deletedAt: null }, select: tenantSelect });
  if (!tenant) throw new NotFoundError("Empresa não encontrada.");
  const [stores, owners] = await Promise.all([
    prisma.store.findMany({
      where: { tenantId, deletedAt: null },
      select: storeSummarySelect,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.membership.findMany({
      where: { tenantId, roleKey: "OWNER", status: { not: "REVOKED" } },
      select: { id: true, status: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return {
    ...tenantDto(tenant, { includeDocument: true }),
    stores: stores.map(storeSummaryDto),
    owners: owners.map((owner) => ({ membershipId: owner.id, status: owner.status, user: owner.user })),
  };
}

/** Cria empresa + loja e convida o proprietário (conta nova ou existente). */
export async function createTenantWithOwner(
  platform: PlatformAccess,
  actor: Actor,
  input: PlatformCreateTenantInput,
  client: ClientInfo,
) {
  let created;
  try {
    created = await withPlatform(async (tx) => {
      const { db, tenant, store } = await createTenantWithStore(tx, input, platform.userId, client);
      const { member, notify } = await addMember(db, {
        tenantId: tenant.id,
        tenantName: tenant.name,
        actor,
        email: input.owner.email,
        name: input.owner.name,
        roleKey: "OWNER",
        storeId: null,
        client,
        via: "platform",
      });
      return {
        notify,
        result: { tenant: tenantDto(tenant, { includeDocument: true }), store: storeDto(store), owner: member },
      };
    });
  } catch (error) {
    rethrowTenantConflict(error);
  }
  created.notify();
  return created.result;
}

export async function platformUpdateTenant(
  platform: PlatformAccess,
  tenantId: string,
  input: PlatformUpdateTenantInput,
  client: ClientInfo,
) {
  try {
    return await withTenant(tenantId, async (db) => {
      const current = await db.tenant.findFirst({ where: { id: tenantId, deletedAt: null }, select: { status: true } });
      if (!current) throw new NotFoundError("Empresa não encontrada.");
      const tenant = await db.tenant.update({ where: { id: tenantId }, data: input, select: tenantSelect });

      await auditTenant(db, tenantId, {
        actorUserId: platform.userId,
        action: AuditAction.TENANT_UPDATED,
        entityType: "tenant",
        entityId: tenantId,
        metadata: { fields: Object.keys(input), by: "platform" },
        ipAddress: client.ipAddress,
      });
      if (input.status && input.status !== current.status) {
        await auditTenant(db, tenantId, {
          actorUserId: platform.userId,
          action: AuditAction.TENANT_STATUS_CHANGED,
          entityType: "tenant",
          entityId: tenantId,
          metadata: { from: current.status, to: input.status },
          ipAddress: client.ipAddress,
        });
      }
      return tenantDto(tenant, { includeDocument: true });
    });
  } catch (error) {
    rethrowTenantConflict(error);
  }
}
