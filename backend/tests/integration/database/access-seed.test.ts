import { afterAll, describe, expect, it } from "vitest";

import { seedAccessControl } from "@/modules/access/access.seed";
import { PERMISSIONS, ROLE_DEFINITIONS } from "@/modules/access/permissions";

import { createOwnerClient } from "../helpers/db";

/** A matriz RBAC do banco é exatamente a do código (seed idempotente e sem sobras). */

const owner = createOwnerClient();

afterAll(async () => {
  await owner.$disconnect();
});

async function databaseMatrix() {
  const roles = await owner.role.findMany({
    select: { key: true, scope: true, permissions: { select: { permission: { select: { key: true } } } } },
  });
  return Object.fromEntries(
    roles.map((role) => [role.key, { scope: role.scope, permissions: role.permissions.map((p) => p.permission.key).sort() }]),
  );
}

const codeMatrix = Object.fromEntries(
  ROLE_DEFINITIONS.map((role) => [role.key, { scope: role.scope, permissions: [...role.permissions].sort() }]),
);

describe("seed RBAC", () => {
  it("banco e código têm a mesma matriz de papéis e permissões", async () => {
    expect(await databaseMatrix()).toEqual(codeMatrix);
    expect((await owner.permission.findMany({ select: { key: true } })).map((p) => p.key).sort()).toEqual(
      Object.keys(PERMISSIONS).sort(),
    );
  });

  it("é idempotente e remove concessões que não estão no código", async () => {
    const kitchen = await owner.role.findUniqueOrThrow({ where: { key: "KITCHEN" } });
    const dangerous = await owner.permission.findUniqueOrThrow({ where: { key: "store.members.manage" } });
    await owner.rolePermission.create({ data: { roleId: kitchen.id, permissionId: dangerous.id } });
    await owner.permission.create({ data: { key: "legacy.permission" } });

    await seedAccessControl(owner);
    await seedAccessControl(owner);

    expect(await databaseMatrix()).toEqual(codeMatrix);
    expect(await owner.permission.findUnique({ where: { key: "legacy.permission" } })).toBeNull();
  });
});
