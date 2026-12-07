import { AuditAction, auditPlatform } from "@/modules/audit/audit.service";
import { userDto, userDtoSelect } from "@/modules/auth/auth.dto";
import type { AuthContext } from "@/modules/auth/auth.types";
import { storeSummaryDto, storeSummarySelect } from "@/modules/stores/stores.dto";
import { getPrisma } from "@/shared/database/prisma";
import { withPlatform } from "@/shared/database/tenant-context";
import type { ClientInfo } from "@/shared/security/client-info";

import type { UpdateMeInput } from "./users.schemas";

function permissionKeys(role: { permissions: Array<{ permission: { key: string } }> }): string[] {
  return role.permissions.map(({ permission }) => permission.key).sort();
}

/**
 * Dados do usuário logado e de TODOS os seus vínculos ativos: é daqui que o
 * painel decide quais empresas/lojas mostrar e quais ações habilitar. A decisão
 * de autorização, porém, é sempre refeita no servidor a cada requisição.
 */
export async function getMe(auth: AuthContext) {
  const prisma = getPrisma();
  const [user, memberships] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: userDtoSelect }),
    prisma.membership.findMany({
      where: { userId: auth.userId, status: "ACTIVE" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        roleKey: true,
        tenantId: true,
        storeId: true,
        role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } },
        tenant: { select: { id: true, name: true, status: true, deletedAt: true } },
        store: { select: { ...storeSummarySelect, deletedAt: true } },
      },
    }),
  ]);

  const tenantWideIds = memberships.filter((m) => m.tenantId && !m.storeId).map((m) => m.tenantId as string);
  const stores = tenantWideIds.length
    ? await prisma.store.findMany({
        where: { tenantId: { in: tenantWideIds }, deletedAt: null },
        select: { ...storeSummarySelect, tenantId: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      })
    : [];
  const storesByTenant = new Map<string, ReturnType<typeof storeSummaryDto>[]>();
  for (const store of stores) {
    const list = storesByTenant.get(store.tenantId) ?? [];
    list.push(storeSummaryDto(store));
    storesByTenant.set(store.tenantId, list);
  }

  const platform = memberships.find((m) => m.roleKey === "SUPER_ADMIN" && m.tenantId === null);

  return {
    user: userDto(user),
    platform: platform
      ? { membershipId: platform.id, role: { key: platform.roleKey, name: platform.role.name }, permissions: permissionKeys(platform.role) }
      : null,
    memberships: memberships.flatMap((m) => {
      if (!m.tenant || m.tenant.deletedAt) return [];
      const visibleStores = m.storeId
        ? m.store && !m.store.deletedAt
          ? [storeSummaryDto(m.store)]
          : []
        : (storesByTenant.get(m.tenant.id) ?? []);
      return [
        {
          id: m.id,
          role: { key: m.roleKey, name: m.role.name },
          permissions: permissionKeys(m.role),
          tenant: { id: m.tenant.id, name: m.tenant.name, status: m.tenant.status },
          restrictedToStoreId: m.storeId,
          stores: visibleStores,
        },
      ];
    }),
  };
}

export async function updateMe(auth: AuthContext, input: UpdateMeInput, client: ClientInfo) {
  return withPlatform(async (db) => {
    const user = await db.user.update({ where: { id: auth.userId }, data: input, select: userDtoSelect });
    await auditPlatform(db, {
      actorUserId: auth.userId,
      action: AuditAction.USER_PROFILE_UPDATED,
      entityType: "user",
      entityId: auth.userId,
      metadata: { fields: Object.keys(input) },
      ipAddress: client.ipAddress,
    });
    return userDto(user);
  });
}
