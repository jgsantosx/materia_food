import type { Prisma } from "@/generated/prisma/client";
import type { TenantAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import type { AuthContext } from "@/modules/auth/auth.types";
import { storeDto } from "@/modules/stores/stores.dto";
import { createStoreRecords, rethrowStoreConflict } from "@/modules/stores/stores.service";
import { getPrisma } from "@/shared/database/prisma";
import { bindTenant, withPlatform, withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, getUniqueViolation, NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";

import type { CreateTenantInput, UpdateTenantInput } from "./tenants.schemas";

/**
 * Empresas (tenants). Criação self-service (onboarding de quem tem conta) ou
 * pela plataforma (modules/platform). Quem cria pelo onboarding vira OWNER.
 */

export const DOCUMENT_TAKEN = "DOCUMENT_TAKEN";

/** Novas empresas por usuário por dia (onboarding self-service). */
const TENANT_CREATION_LIMIT = { name: "tenant-create:user", limit: 5, windowSeconds: 24 * 60 * 60 } as const;

export const tenantSelect = {
  id: true,
  name: true,
  legalName: true,
  document: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.TenantSelect;

type TenantRow = Prisma.TenantGetPayload<{ select: typeof tenantSelect }>;

/** O documento (CPF/CNPJ) só é exibido a quem pode editar a empresa. */
export function tenantDto(tenant: TenantRow, options: { includeDocument: boolean }) {
  return {
    id: tenant.id,
    name: tenant.name,
    legalName: tenant.legalName,
    document: options.includeDocument ? tenant.document : null,
    status: tenant.status,
    createdAt: tenant.createdAt.toISOString(),
    updatedAt: tenant.updatedAt.toISOString(),
  };
}

export function rethrowTenantConflict(error: unknown): never {
  const violation = getUniqueViolation(error);
  if (violation?.constraint === "tenants_document_key" || violation?.fields?.includes("document")) {
    throw new AppError(409, DOCUMENT_TAKEN, "Já existe uma empresa cadastrada com este CPF/CNPJ.", {
      details: [{ location: "body", path: "document", message: "documento em uso", code: DOCUMENT_TAKEN }],
    });
  }
  rethrowStoreConflict(error);
}

/**
 * Cria empresa + primeira loja (rascunho) + configurações numa transação já
 * aberta, e a vincula ao novo tenant (RLS) para os passos seguintes.
 */
export async function createTenantWithStore(
  tx: Prisma.TransactionClient,
  input: CreateTenantInput,
  actorUserId: string,
  client: ClientInfo,
): Promise<{ db: TenantDb; tenant: TenantRow; store: Awaited<ReturnType<typeof createStoreRecords>> }> {
  const tenant = await tx.tenant.create({
    data: { name: input.name, legalName: input.legalName ?? null, document: input.document ?? null },
    select: tenantSelect,
  });
  const db = await bindTenant(tx, tenant.id);
  const store = await createStoreRecords(db, tenant.id, input.store);

  await auditTenant(db, tenant.id, {
    actorUserId,
    action: AuditAction.TENANT_CREATED,
    entityType: "tenant",
    entityId: tenant.id,
    ipAddress: client.ipAddress,
  });
  await auditTenant(db, tenant.id, {
    actorUserId,
    action: AuditAction.STORE_CREATED,
    entityType: "store",
    entityId: store.id,
    metadata: { slug: store.slug },
    ipAddress: client.ipAddress,
  });
  return { db, tenant, store };
}

/** Onboarding self-service: o usuário logado cria sua empresa e vira OWNER. */
export async function createTenantForUser(auth: AuthContext, input: CreateTenantInput, client: ClientInfo) {
  await enforceRateLimit(TENANT_CREATION_LIMIT, auth.userId, "Limite diário de novas empresas atingido.");
  try {
    return await withPlatform(async (tx) => {
      const { db, tenant, store } = await createTenantWithStore(tx, input, auth.userId, client);
      const membership = await db.membership.create({
        data: { userId: auth.userId, tenantId: tenant.id, roleKey: "OWNER", status: "ACTIVE" },
        select: { id: true },
      });
      await auditTenant(db, tenant.id, {
        actorUserId: auth.userId,
        action: AuditAction.MEMBERSHIP_CREATED,
        entityType: "membership",
        entityId: membership.id,
        metadata: { userId: auth.userId, roleKey: "OWNER", storeId: null, status: "ACTIVE", via: "onboarding" },
        ipAddress: client.ipAddress,
      });
      return {
        tenant: tenantDto(tenant, { includeDocument: true }),
        store: storeDto(store),
        membership: { id: membership.id, roleKey: "OWNER" as const },
      };
    });
  } catch (error) {
    rethrowTenantConflict(error);
  }
}

export async function getTenant(access: TenantAccess) {
  const tenant = await getPrisma().tenant.findFirst({
    where: { id: access.tenantId, deletedAt: null },
    select: tenantSelect,
  });
  if (!tenant) throw new NotFoundError("Empresa não encontrada.");
  return tenantDto(tenant, { includeDocument: access.permissions.has("tenant.manage") });
}

export async function updateTenant(access: TenantAccess, input: UpdateTenantInput, client: ClientInfo) {
  try {
    return await withTenant(access.tenantId, async (db) => {
      const tenant = await db.tenant.update({ where: { id: access.tenantId }, data: input, select: tenantSelect });
      await auditTenant(db, access.tenantId, {
        actorUserId: access.userId,
        action: AuditAction.TENANT_UPDATED,
        entityType: "tenant",
        entityId: tenant.id,
        metadata: { fields: Object.keys(input) },
        ipAddress: client.ipAddress,
      });
      return tenantDto(tenant, { includeDocument: true });
    });
  } catch (error) {
    rethrowTenantConflict(error);
  }
}
