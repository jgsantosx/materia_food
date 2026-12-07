import { describe, expect, it } from "vitest";

import { GET as platformAuditGet } from "@/app/api/v1/platform/audit-logs/route";
import { PATCH as platformStorePatch } from "@/app/api/v1/platform/stores/[storeId]/route";
import { PATCH as platformTenantPatch } from "@/app/api/v1/platform/tenants/[tenantId]/route";
import { GET as platformTenantsGet } from "@/app/api/v1/platform/tenants/route";
import { GET as storeGet, PATCH as storePatch } from "@/app/api/v1/stores/[storeId]/route";
import { GET as auditGet } from "@/app/api/v1/tenants/[tenantId]/audit-logs/route";
import { GET as membersGet } from "@/app/api/v1/tenants/[tenantId]/members/route";
import { GET as tenantGet, PATCH as tenantPatch } from "@/app/api/v1/tenants/[tenantId]/route";
import { GET as tenantStoresGet, POST as tenantStoresPost } from "@/app/api/v1/tenants/[tenantId]/stores/route";

import { call } from "../helpers/api";
import { createTenantFixture, memberWithRole, superAdmin, useApiTestEnvironment } from "../helpers/actors";

/**
 * SUÍTE DE AUTORIZAÇÃO: a matriz RBAC (docs/ARCHITECTURE.md §8) aplicada no
 * servidor, rota a rota, para cada papel. Sem sessão → 401; sem permissão → 403.
 */

useApiTestEnvironment();

type Role = "OWNER" | "MANAGER" | "ATTENDANT" | "KITCHEN" | "DELIVERY";
const ROLES: Role[] = ["OWNER", "MANAGER", "ATTENDANT", "KITCHEN", "DELIVERY"];

async function teamCookies() {
  const tenant = await createTenantFixture("matriz");
  const cookies: Record<Role, string> = { OWNER: tenant.cookie } as Record<Role, string>;
  for (const role of ROLES.filter((r) => r !== "OWNER")) {
    cookies[role] = (await memberWithRole(tenant.tenantId, role)).cookie;
  }
  return { tenant, cookies };
}

/** Status esperado por papel, na ordem OWNER, MANAGER, ATTENDANT, KITCHEN, DELIVERY. */
const MATRIX: Array<{
  name: string;
  expected: [number, number, number, number, number];
  run: (cookie: string, ids: { tenantId: string; storeId: string }, index: number) => ReturnType<typeof call>;
}> = [
  {
    name: "GET /stores/{id} (store.read)",
    expected: [200, 200, 200, 200, 200],
    run: (cookie, ids) => call(storeGet, "GET", "/x", { cookie, params: { storeId: ids.storeId } }),
  },
  {
    name: "PATCH /stores/{id} (store.settings.manage)",
    expected: [200, 200, 403, 403, 403],
    run: (cookie, ids) => call(storePatch, "PATCH", "/x", { cookie, params: { storeId: ids.storeId }, body: { description: "Nova descrição" } }),
  },
  {
    name: "GET /tenants/{id} (membro ativo)",
    expected: [200, 200, 200, 200, 200],
    run: (cookie, ids) => call(tenantGet, "GET", "/x", { cookie, params: { tenantId: ids.tenantId } }),
  },
  {
    name: "PATCH /tenants/{id} (tenant.manage)",
    expected: [200, 403, 403, 403, 403],
    run: (cookie, ids) => call(tenantPatch, "PATCH", "/x", { cookie, params: { tenantId: ids.tenantId }, body: { legalName: "Razão Social LTDA" } }),
  },
  {
    name: "GET /tenants/{id}/stores (store.read)",
    expected: [200, 200, 200, 200, 200],
    run: (cookie, ids) => call(tenantStoresGet, "GET", "/x", { cookie, params: { tenantId: ids.tenantId } }),
  },
  {
    name: "POST /tenants/{id}/stores (stores.create)",
    expected: [201, 403, 403, 403, 403],
    run: (cookie, ids, index) =>
      call(tenantStoresPost, "POST", "/x", { cookie, params: { tenantId: ids.tenantId }, body: { name: "Filial", slug: `filial-${index}` } }),
  },
  {
    name: "GET /tenants/{id}/members (store.members.manage)",
    expected: [200, 403, 403, 403, 403],
    run: (cookie, ids) => call(membersGet, "GET", "/x", { cookie, params: { tenantId: ids.tenantId } }),
  },
  {
    name: "GET /tenants/{id}/audit-logs (audit.read)",
    expected: [200, 403, 403, 403, 403],
    run: (cookie, ids) => call(auditGet, "GET", "/x", { cookie, params: { tenantId: ids.tenantId } }),
  },
  {
    name: "GET /platform/tenants (SUPER_ADMIN)",
    expected: [403, 403, 403, 403, 403],
    run: (cookie) => call(platformTenantsGet, "GET", "/x", { cookie }),
  },
];

describe("matriz RBAC por papel", () => {
  it.each(MATRIX)("$name", async ({ expected, run }) => {
    const { tenant, cookies } = await teamCookies();
    const statuses: number[] = [];
    for (const [index, role] of ROLES.entries()) {
      statuses.push((await run(cookies[role], tenant, index)).status);
    }
    expect(statuses).toEqual(expected);
  });

  it("sem sessão, toda rota protegida responde 401", async () => {
    const { tenant } = await teamCookies();
    for (const { run } of MATRIX) {
      expect((await run("", tenant, 0)).status).toBe(401);
    }
  });

  it("o CPF/CNPJ da empresa só aparece para quem pode editá-la", async () => {
    const { tenant, cookies } = await teamCookies();
    await call(tenantPatch, "PATCH", "/x", { cookie: cookies.OWNER, params: { tenantId: tenant.tenantId }, body: { document: "11.222.333/0001-81" } });
    const owner = await call(tenantGet, "GET", "/x", { cookie: cookies.OWNER, params: { tenantId: tenant.tenantId } });
    const kitchen = await call(tenantGet, "GET", "/x", { cookie: cookies.KITCHEN, params: { tenantId: tenant.tenantId } });
    expect(owner.body.data.document).toBe("11222333000181");
    expect(kitchen.body.data.document).toBeNull();
  });
});

describe("administração da plataforma", () => {
  it("SUPER_ADMIN acessa /platform, mas NÃO tem acesso implícito às lojas", async () => {
    const tenant = await createTenantFixture("loja-cliente");
    const admin = await superAdmin();
    expect((await call(platformTenantsGet, "GET", "/x", { cookie: admin.cookie })).status).toBe(200);
    expect((await call(platformAuditGet, "GET", "/x", { cookie: admin.cookie })).status).toBe(200);
    expect((await call(storeGet, "GET", "/x", { cookie: admin.cookie, params: { storeId: tenant.storeId } })).status).toBe(404);
    expect((await call(tenantGet, "GET", "/x", { cookie: admin.cookie, params: { tenantId: tenant.tenantId } })).status).toBe(404);
  });

  it("empresa suspensa: a equipe perde o acesso na hora (TENANT_INACTIVE) e recupera ao reativar", async () => {
    const tenant = await createTenantFixture("suspensa");
    const admin = await superAdmin();
    const params = { tenantId: tenant.tenantId };

    const suspend = await call(platformTenantPatch, "PATCH", "/x", { cookie: admin.cookie, params, body: { status: "SUSPENDED" } });
    expect(suspend.status).toBe(200);
    const blocked = await call(storeGet, "GET", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId } });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("TENANT_INACTIVE");

    await call(platformTenantPatch, "PATCH", "/x", { cookie: admin.cookie, params, body: { status: "ACTIVE" } });
    expect((await call(storeGet, "GET", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId } })).status).toBe(200);
  });

  it("loja desativada pela plataforma não pode ter o status alterado pela empresa", async () => {
    const tenant = await createTenantFixture("desativada");
    const admin = await superAdmin();
    const disable = await call(platformStorePatch, "PATCH", "/x", {
      cookie: admin.cookie,
      params: { storeId: tenant.storeId },
      body: { status: "DISABLED" },
    });
    expect(disable.body.data.status).toBe("DISABLED");

    const reopen = await call(storePatch, "PATCH", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { status: "ACTIVE" } });
    expect(reopen.status).toBe(422);
    expect(reopen.body.error.code).toBe("STORE_DISABLED");
    // A própria empresa nunca define DISABLED.
    const selfDisable = await call(storePatch, "PATCH", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { status: "DISABLED" } });
    expect(selfDisable.status).toBe(400);
  });
});
