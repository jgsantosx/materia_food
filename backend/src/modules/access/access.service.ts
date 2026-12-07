import type { RoleKey, StoreStatus } from "@/generated/prisma/enums";
import type { AuthContext } from "@/modules/auth/auth.types";
import { getPrisma } from "@/shared/database/prisma";
import { AppError, ErrorCode, ForbiddenError, NotFoundError } from "@/shared/errors";

import type { PermissionKey } from "./permissions";

/**
 * Autorização no servidor (docs/ARCHITECTURE.md §7, camada 1).
 *
 * O tenant NUNCA vem do cliente como fonte de verdade: o tenantId/storeId da URL
 * é só a pergunta "quero acessar X"; a resposta vem da membership ATIVA do
 * usuário da sessão naquele tenant, com as permissões do papel lidas do banco.
 *
 *  • Sem vínculo (ou vínculo revogado) → 404: não revela que o recurso existe.
 *  • Com vínculo, mas sem a permissão → 403.
 *  • Empresa suspensa/cancelada → 403 TENANT_INACTIVE.
 *  • SUPER_ADMIN não ganha acesso implícito às lojas: usa as rotas /platform.
 */

export interface TenantAccess {
  readonly userId: string;
  readonly tenantId: string;
  readonly membershipId: string;
  readonly roleKey: RoleKey;
  /** Unidade à qual o membro está restrito; null = empresa inteira. */
  readonly restrictedStoreId: string | null;
  readonly permissions: ReadonlySet<PermissionKey>;
}

export interface StoreAccess extends TenantAccess {
  readonly storeId: string;
  readonly storeStatus: StoreStatus;
}

export interface PlatformAccess {
  readonly userId: string;
  readonly membershipId: string;
  readonly permissions: ReadonlySet<PermissionKey>;
}

export const TENANT_INACTIVE = "TENANT_INACTIVE";

const membershipSelect = {
  id: true,
  status: true,
  roleKey: true,
  storeId: true,
  tenant: { select: { status: true, deletedAt: true } },
  role: { select: { permissions: { select: { permission: { select: { key: true } } } } } },
} as const;

function permissionSet(role: { permissions: Array<{ permission: { key: string } }> }): ReadonlySet<PermissionKey> {
  return new Set(role.permissions.map(({ permission }) => permission.key as PermissionKey));
}

function tenantNotFound() {
  return new NotFoundError("Empresa não encontrada.");
}

function storeNotFound() {
  return new NotFoundError("Loja não encontrada.");
}

export function assertPermission(access: { permissions: ReadonlySet<PermissionKey> }, permission: PermissionKey): void {
  if (!access.permissions.has(permission)) {
    throw new ForbiddenError("Seu perfil não tem permissão para esta ação.");
  }
}

interface TenantAccessOptions {
  permission?: PermissionKey;
  /** Exige vínculo com a empresa inteira (não restrito a uma unidade). */
  tenantWide?: boolean;
}

export async function requireTenantAccess(
  auth: AuthContext,
  tenantId: string,
  options: TenantAccessOptions = {},
): Promise<TenantAccess> {
  const membership = await getPrisma().membership.findFirst({
    where: { userId: auth.userId, tenantId },
    select: membershipSelect,
  });
  if (!membership || membership.status !== "ACTIVE" || !membership.tenant || membership.tenant.deletedAt) {
    throw tenantNotFound();
  }
  if (membership.tenant.status !== "ACTIVE") {
    throw new AppError(403, TENANT_INACTIVE, "Esta empresa está suspensa ou cancelada. Fale com o suporte da plataforma.");
  }

  const access: TenantAccess = {
    userId: auth.userId,
    tenantId,
    membershipId: membership.id,
    roleKey: membership.roleKey,
    restrictedStoreId: membership.storeId,
    permissions: permissionSet(membership.role),
  };
  if (options.tenantWide && access.restrictedStoreId !== null) {
    throw new ForbiddenError("Esta ação exige acesso à empresa inteira, não a uma única loja.");
  }
  if (options.permission) assertPermission(access, options.permission);
  return access;
}

export async function requireStoreAccess(
  auth: AuthContext,
  storeId: string,
  permission: PermissionKey,
): Promise<StoreAccess> {
  const store = await getPrisma().store.findFirst({
    where: { id: storeId, deletedAt: null },
    select: { id: true, tenantId: true, status: true },
  });
  if (!store) throw storeNotFound();

  let tenantAccess: TenantAccess;
  try {
    tenantAccess = await requireTenantAccess(auth, store.tenantId);
  } catch (error) {
    // Não confirmar que a loja existe para quem não é da empresa.
    if (error instanceof NotFoundError) throw storeNotFound();
    throw error;
  }
  if (tenantAccess.restrictedStoreId !== null && tenantAccess.restrictedStoreId !== store.id) {
    throw storeNotFound();
  }

  const access: StoreAccess = { ...tenantAccess, storeId: store.id, storeStatus: store.status };
  assertPermission(access, permission);
  return access;
}

export async function requirePlatformAccess(auth: AuthContext, permission: PermissionKey): Promise<PlatformAccess> {
  const membership = await getPrisma().membership.findFirst({
    where: { userId: auth.userId, tenantId: null, roleKey: "SUPER_ADMIN", status: "ACTIVE" },
    select: membershipSelect,
  });
  if (!membership) {
    throw new AppError(403, ErrorCode.FORBIDDEN, "Área restrita à administração da plataforma.");
  }
  const access: PlatformAccess = {
    userId: auth.userId,
    membershipId: membership.id,
    permissions: permissionSet(membership.role),
  };
  assertPermission(access, permission);
  return access;
}
