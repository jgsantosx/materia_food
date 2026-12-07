import { describe, expect, it } from "vitest";

import { GET as meRoute } from "@/app/api/v1/me/route";
import { GET as storeGet, PATCH as storePatch } from "@/app/api/v1/stores/[storeId]/route";
import { GET as auditGet } from "@/app/api/v1/tenants/[tenantId]/audit-logs/route";
import { POST as invitationPost } from "@/app/api/v1/tenants/[tenantId]/members/[membershipId]/invitation/route";
import { DELETE as memberDelete, PATCH as memberPatch } from "@/app/api/v1/tenants/[tenantId]/members/[membershipId]/route";
import { GET as membersGet, POST as membersPost } from "@/app/api/v1/tenants/[tenantId]/members/route";
import { GET as tenantGet, PATCH as tenantPatch } from "@/app/api/v1/tenants/[tenantId]/route";
import { GET as tenantStoresGet, POST as tenantStoresPost } from "@/app/api/v1/tenants/[tenantId]/stores/route";
import { getPrisma } from "@/shared/database/prisma";

import { call } from "../helpers/api";
import { createTenantFixture, memberWithRole, uniqueEmail, useApiTestEnvironment } from "../helpers/actors";

/**
 * SUÍTE DE ISOLAMENTO (critério de validação da Fase 2).
 *
 * O proprietário da empresa A, com sessão válida e TODAS as permissões na sua
 * empresa, tenta ler/alterar/excluir dados da empresa B trocando IDs na URL e no
 * corpo. Resultado esperado: 404 (não revela que o recurso existe) ou 422, e
 * NENHUMA alteração nos dados de B.
 */

useApiTestEnvironment();

async function scenario() {
  const a = await createTenantFixture("empresa-a");
  const b = await createTenantFixture("empresa-b");
  const bManager = await memberWithRole(b.tenantId, "MANAGER");
  return { a, b, bManager };
}

describe("isolamento entre empresas — o OWNER de A contra os recursos de B", () => {
  it("não lê nem altera a empresa B (404)", async () => {
    const { a, b } = await scenario();
    const params = { tenantId: b.tenantId };
    expect((await call(tenantGet, "GET", `/api/v1/tenants/${b.tenantId}`, { cookie: a.cookie, params })).status).toBe(404);
    const patch = await call(tenantPatch, "PATCH", `/api/v1/tenants/${b.tenantId}`, { cookie: a.cookie, params, body: { name: "Tomada" } });
    expect(patch.status).toBe(404);
    expect((await getPrisma().tenant.findUniqueOrThrow({ where: { id: b.tenantId } })).name).toBe("Empresa empresa-b");
  });

  it("não lista, cria nem edita lojas de B (404)", async () => {
    const { a, b } = await scenario();
    const tenantParams = { tenantId: b.tenantId };
    expect((await call(tenantStoresGet, "GET", "/x", { cookie: a.cookie, params: tenantParams })).status).toBe(404);
    const create = await call(tenantStoresPost, "POST", "/x", {
      cookie: a.cookie,
      params: tenantParams,
      body: { name: "Filial pirata", slug: "filial-pirata" },
    });
    expect(create.status).toBe(404);
    expect(await getPrisma().store.count({ where: { slug: "filial-pirata" } })).toBe(0);

    const storeParams = { storeId: b.storeId };
    expect((await call(storeGet, "GET", "/x", { cookie: a.cookie, params: storeParams })).status).toBe(404);
    const patch = await call(storePatch, "PATCH", "/x", { cookie: a.cookie, params: storeParams, body: { name: "Hackeada", status: "PAUSED" } });
    expect(patch.status).toBe(404);
    const storeB = await getPrisma().store.findUniqueOrThrow({ where: { id: b.storeId } });
    expect(storeB).toMatchObject({ name: "Loja empresa-b", status: "DRAFT" });
  });

  it("não vê, convida, altera nem remove membros de B — nem usando a URL da própria empresa", async () => {
    const { a, b, bManager } = await scenario();
    const foreign = { tenantId: b.tenantId };
    expect((await call(membersGet, "GET", "/x", { cookie: a.cookie, params: foreign })).status).toBe(404);
    expect(
      (await call(membersPost, "POST", "/x", {
        cookie: a.cookie,
        params: foreign,
        body: { email: uniqueEmail(), name: "Infiltrado", roleKey: "OWNER" },
      })).status,
    ).toBe(404);

    // ID de membership de B na URL de A: o escopo é o tenant de A, então não existe.
    const crossed = { tenantId: a.tenantId, membershipId: bManager.membershipId };
    expect((await call(memberPatch, "PATCH", "/x", { cookie: a.cookie, params: crossed, body: { roleKey: "ATTENDANT" } })).status).toBe(404);
    expect((await call(memberDelete, "DELETE", "/x", { cookie: a.cookie, params: crossed })).status).toBe(404);
    expect((await call(invitationPost, "POST", "/x", { cookie: a.cookie, params: crossed })).status).toBe(404);

    const untouched = await getPrisma().membership.findUniqueOrThrow({ where: { id: bManager.membershipId } });
    expect(untouched).toMatchObject({ roleKey: "MANAGER", status: "ACTIVE" });
  });

  it("não usa loja de B para restringir um membro de A (422)", async () => {
    const { a, b } = await scenario();
    const invite = await call(membersPost, "POST", "/x", {
      cookie: a.cookie,
      params: { tenantId: a.tenantId },
      body: { email: uniqueEmail(), name: "Atendente", roleKey: "ATTENDANT", storeId: b.storeId },
    });
    expect(invite.status).toBe(422);
    expect(invite.body.error.code).toBe("STORE_NOT_IN_TENANT");

    const attendant = await memberWithRole(a.tenantId, "ATTENDANT");
    const move = await call(memberPatch, "PATCH", "/x", {
      cookie: a.cookie,
      params: { tenantId: a.tenantId, membershipId: attendant.membershipId },
      body: { storeId: b.storeId },
    });
    expect(move.status).toBe(422);
  });

  it("ignora tenantId/IDs enviados no corpo: a loja continua na empresa da URL validada", async () => {
    const { a, b } = await scenario();
    const response = await call(storePatch, "PATCH", "/x", {
      cookie: a.cookie,
      params: { storeId: a.storeId },
      body: { name: "Nome novo", tenantId: b.tenantId, id: b.storeId },
    });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ id: a.storeId, tenantId: a.tenantId, name: "Nome novo" });
    expect((await getPrisma().store.findUniqueOrThrow({ where: { id: b.storeId } })).name).toBe("Loja empresa-b");
  });

  it("auditoria e /me de A não contêm nada de B", async () => {
    const { a, b } = await scenario();
    expect((await call(auditGet, "GET", "/x", { cookie: a.cookie, params: { tenantId: b.tenantId } })).status).toBe(404);

    const audit = await call(auditGet, "GET", "/x", { cookie: a.cookie, params: { tenantId: a.tenantId } });
    expect(audit.status).toBe(200);
    expect(audit.body.data.length).toBeGreaterThan(0);
    expect(audit.body.data.every((entry: { tenantId: string }) => entry.tenantId === a.tenantId)).toBe(true);

    const me = await call(meRoute, "GET", "/api/v1/me", { cookie: a.cookie });
    expect(me.body.data.memberships.map((m: { tenant: { id: string } }) => m.tenant.id)).toEqual([a.tenantId]);
    expect(JSON.stringify(me.body)).not.toContain(b.storeId);
  });
});

describe("isolamento entre lojas da mesma empresa — membro restrito a uma unidade", () => {
  it("acessa só a própria loja; a outra unidade responde 404", async () => {
    const a = await createTenantFixture("rede-centro");
    const second = await call(tenantStoresPost, "POST", "/x", {
      cookie: a.cookie,
      params: { tenantId: a.tenantId },
      body: { name: "Unidade Zona Sul", slug: "rede-zona-sul" },
    });
    expect(second.status).toBe(201);
    const otherStoreId = second.body.data.id as string;

    const manager = await memberWithRole(a.tenantId, "MANAGER", a.storeId);
    expect((await call(storeGet, "GET", "/x", { cookie: manager.cookie, params: { storeId: a.storeId } })).status).toBe(200);
    expect((await call(storeGet, "GET", "/x", { cookie: manager.cookie, params: { storeId: otherStoreId } })).status).toBe(404);
    expect(
      (await call(storePatch, "PATCH", "/x", { cookie: manager.cookie, params: { storeId: otherStoreId }, body: { name: "x y" } })).status,
    ).toBe(404);

    const list = await call(tenantStoresGet, "GET", "/x", { cookie: manager.cookie, params: { tenantId: a.tenantId } });
    expect(list.body.data.map((store: { id: string }) => store.id)).toEqual([a.storeId]);
    expect(list.body.meta).toMatchObject({ total: 1 });
  });
});
