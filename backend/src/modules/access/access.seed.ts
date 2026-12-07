import type { PrismaClient } from "@/generated/prisma/client";

import { PERMISSIONS, ROLE_DEFINITIONS } from "./permissions";

/**
 * Sincroniza roles, permissions e role_permissions com a matriz do código.
 * Idempotente: pode rodar a cada deploy. Remove vínculos e permissões que
 * saíram do código, para que o banco nunca conceda mais do que o definido.
 */
export async function seedAccessControl(prisma: PrismaClient) {
  return prisma.$transaction(async (tx) => {
    const permissionKeys = Object.keys(PERMISSIONS);

    for (const [key, description] of Object.entries(PERMISSIONS)) {
      await tx.permission.upsert({ where: { key }, update: { description }, create: { key, description } });
    }
    await tx.permission.deleteMany({ where: { key: { notIn: permissionKeys } } });

    const permissionIds = new Map(
      (await tx.permission.findMany({ select: { id: true, key: true } })).map((permission) => [permission.key, permission.id]),
    );

    let links = 0;
    for (const role of ROLE_DEFINITIONS) {
      const { id: roleId } = await tx.role.upsert({
        where: { key: role.key },
        update: { name: role.name, description: role.description, scope: role.scope },
        create: { key: role.key, name: role.name, description: role.description, scope: role.scope },
        select: { id: true },
      });

      const wanted = role.permissions.map((key) => {
        const permissionId = permissionIds.get(key);
        if (!permissionId) throw new Error(`Permissão inexistente na matriz: ${key}`);
        return permissionId;
      });
      await tx.rolePermission.deleteMany({ where: { roleId, permissionId: { notIn: wanted } } });
      if (wanted.length > 0) {
        await tx.rolePermission.createMany({
          data: wanted.map((permissionId) => ({ roleId, permissionId })),
          skipDuplicates: true,
        });
      }
      links += wanted.length;
    }

    return { roles: ROLE_DEFINITIONS.length, permissions: permissionKeys.length, links };
  });
}
