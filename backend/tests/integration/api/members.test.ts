import { describe, expect, it } from "vitest";

import { POST as setPasswordRoute } from "@/app/api/v1/auth/password/set/route";
import { POST as inspectRoute } from "@/app/api/v1/auth/tokens/inspect/route";
import { GET as meRoute } from "@/app/api/v1/me/route";
import { GET as storeGet } from "@/app/api/v1/stores/[storeId]/route";
import { GET as auditGet } from "@/app/api/v1/tenants/[tenantId]/audit-logs/route";
import { POST as invitationPost } from "@/app/api/v1/tenants/[tenantId]/members/[membershipId]/invitation/route";
import { DELETE as memberDelete, PATCH as memberPatch } from "@/app/api/v1/tenants/[tenantId]/members/[membershipId]/route";
import { GET as membersGet, POST as membersPost } from "@/app/api/v1/tenants/[tenantId]/members/route";
import { getPrisma } from "@/shared/database/prisma";
import { drainBackgroundJobs } from "@/shared/jobs/background";

import { call } from "../helpers/api";
import { createTenantFixture, createUser, login, memberWithRole, PASSWORD, uniqueEmail, useApiTestEnvironment, type TenantFixture } from "../helpers/actors";

const mailbox = useApiTestEnvironment();

function invite(tenant: TenantFixture, body: Record<string, unknown>) {
  return call(membersPost, "POST", "/x", { cookie: tenant.cookie, params: { tenantId: tenant.tenantId }, body });
}

function patchMember(tenant: TenantFixture, membershipId: string, body: Record<string, unknown>, cookie = tenant.cookie) {
  return call(memberPatch, "PATCH", "/x", { cookie, params: { tenantId: tenant.tenantId, membershipId }, body });
}

function removeMember(tenant: TenantFixture, membershipId: string, cookie = tenant.cookie) {
  return call(memberDelete, "DELETE", "/x", { cookie, params: { tenantId: tenant.tenantId, membershipId } });
}

describe("convite de membros", () => {
  it("pessoa sem conta: vínculo INVITED, link para criar senha, e o aceite ativa o acesso", async () => {
    const tenant = await createTenantFixture("pizzaria-convite");
    const email = uniqueEmail("atendente");

    const response = await invite(tenant, { email, name: "Carla Atendente", roleKey: "ATTENDANT", storeId: tenant.storeId });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      status: "INVITED",
      role: { key: "ATTENDANT" },
      store: { id: tenant.storeId },
      user: { email, name: "Carla Atendente" },
    });

    await drainBackgroundJobs();
    expect(mailbox.last(email).template).toBe("members.invitation");
    expect(mailbox.last(email).text).toContain("Empresa pizzaria-convite");
    const token = mailbox.tokenFor(email);

    const inspected = await call(inspectRoute, "POST", "/api/v1/auth/tokens/inspect", { body: { token } });
    expect(inspected.body.data).toMatchObject({ purpose: "INVITATION", email });

    // Convidado ainda não tem acesso: não consegue logar.
    const accepted = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token, password: PASSWORD } });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.purpose).toBe("INVITATION");

    const me = await call(meRoute, "GET", "/api/v1/me", { cookie: accepted.sessionCookie });
    expect(me.body.data.memberships).toEqual([
      expect.objectContaining({
        role: expect.objectContaining({ key: "ATTENDANT" }),
        tenant: expect.objectContaining({ id: tenant.tenantId }),
        restrictedToStoreId: tenant.storeId,
      }),
    ]);
    expect((await call(storeGet, "GET", "/x", { cookie: accepted.sessionCookie, params: { storeId: tenant.storeId } })).status).toBe(200);

    const member = await getPrisma().membership.findUniqueOrThrow({ where: { id: response.body.data.id } });
    expect(member.status).toBe("ACTIVE");
  });

  it("pessoa com conta: entra ACTIVE na hora e recebe só um aviso (sem link de senha)", async () => {
    const tenant = await createTenantFixture("hamburgueria");
    const existing = await createUser();
    const response = await invite(tenant, { email: existing.email, name: "Nome Ignorado", roleKey: "KITCHEN" });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ status: "ACTIVE", user: { name: existing.name } });

    await drainBackgroundJobs();
    expect(mailbox.last(existing.email).template).toBe("members.added");
    expect(mailbox.last(existing.email).text).not.toContain("#token=");
    expect(await getPrisma().userToken.count({ where: { userId: existing.id } })).toBe(0);

    // Um usuário, várias empresas com papéis diferentes.
    const other = await createTenantFixture("acaiteria");
    await call(membersPost, "POST", "/x", {
      cookie: other.cookie,
      params: { tenantId: other.tenantId },
      body: { email: existing.email, name: "Nome Qualquer", roleKey: "MANAGER" },
    });
    const cookie = await login(existing.email);
    const me = await call(meRoute, "GET", "/api/v1/me", { cookie });
    const roles = me.body.data.memberships.map((m: { role: { key: string }; tenant: { id: string } }) => [m.tenant.id, m.role.key]);
    expect(roles).toEqual(expect.arrayContaining([[tenant.tenantId, "KITCHEN"], [other.tenantId, "MANAGER"]]));
  });

  it("recusa convite duplicado (409), OWNER restrito a loja (400) e papéis fora da equipe (400)", async () => {
    const tenant = await createTenantFixture("duplicado");
    const email = uniqueEmail();
    expect((await invite(tenant, { email, name: "Pessoa Um", roleKey: "DELIVERY" })).status).toBe(201);
    const duplicate = await invite(tenant, { email: email.toUpperCase(), name: "Pessoa Um", roleKey: "KITCHEN" });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("MEMBER_ALREADY_EXISTS");

    expect((await invite(tenant, { email: uniqueEmail(), name: "Dona", roleKey: "OWNER", storeId: tenant.storeId })).status).toBe(400);
    expect((await invite(tenant, { email: uniqueEmail(), name: "Admin", roleKey: "SUPER_ADMIN" })).status).toBe(400);
    expect((await invite(tenant, { email: uniqueEmail(), name: "Cliente", roleKey: "CUSTOMER" })).status).toBe(400);
  });

  it("reenviar convite invalida o link anterior; membro já ativo não tem convite pendente (422)", async () => {
    const tenant = await createTenantFixture("reenvio");
    const email = uniqueEmail();
    const invited = await invite(tenant, { email, name: "Pessoa Convidada", roleKey: "ATTENDANT" });
    await drainBackgroundJobs();
    const firstToken = mailbox.tokenFor(email);

    const params = { tenantId: tenant.tenantId, membershipId: invited.body.data.id };
    expect((await call(invitationPost, "POST", "/x", { cookie: tenant.cookie, params })).status).toBe(202);
    await drainBackgroundJobs();
    const secondToken = mailbox.tokenFor(email);
    expect(secondToken).not.toBe(firstToken);
    expect((await call(inspectRoute, "POST", "/x", { body: { token: firstToken } })).body.error.code).toBe("TOKEN_INVALID");

    const ownerParams = { tenantId: tenant.tenantId, membershipId: tenant.ownerMembershipId };
    const notPending = await call(invitationPost, "POST", "/x", { cookie: tenant.cookie, params: ownerParams });
    expect(notPending.status).toBe(422);
    expect(notPending.body.error.code).toBe("MEMBERSHIP_NOT_PENDING");
  });

  it("lista a equipe com filtros e registra tudo na auditoria", async () => {
    const tenant = await createTenantFixture("listagem");
    await invite(tenant, { email: uniqueEmail(), name: "Ana Cozinha", roleKey: "KITCHEN" });
    await invite(tenant, { email: uniqueEmail(), name: "Bruno Entregas", roleKey: "DELIVERY" });

    const all = await call(membersGet, "GET", "/x", { cookie: tenant.cookie, params: { tenantId: tenant.tenantId } });
    expect(all.body.meta.total).toBe(3);
    const kitchen = await call(membersGet, "GET", "/x", {
      cookie: tenant.cookie,
      params: { tenantId: tenant.tenantId },
      query: { roleKey: "KITCHEN" },
    });
    expect(kitchen.body.data.map((m: { user: { name: string } }) => m.user.name)).toEqual(["Ana Cozinha"]);

    const audit = await call(auditGet, "GET", "/x", {
      cookie: tenant.cookie,
      params: { tenantId: tenant.tenantId },
      query: { action: "membership.invitation_sent" },
    });
    expect(audit.body.meta.total).toBe(2);
  });
});

describe("alteração e remoção de membros", () => {
  it("muda papel e loja; promover a OWNER remove a restrição de loja", async () => {
    const tenant = await createTenantFixture("promocao");
    const member = await memberWithRole(tenant.tenantId, "ATTENDANT", tenant.storeId);

    const manager = await patchMember(tenant, member.membershipId, { roleKey: "MANAGER" });
    expect(manager.body.data).toMatchObject({ role: { key: "MANAGER" }, store: { id: tenant.storeId } });

    const owner = await patchMember(tenant, member.membershipId, { roleKey: "OWNER" });
    expect(owner.status).toBe(200);
    expect(owner.body.data).toMatchObject({ role: { key: "OWNER" }, store: null });
  });

  it("a empresa nunca fica sem proprietário ativo (LAST_OWNER)", async () => {
    const tenant = await createTenantFixture("ultimo-dono");
    const demote = await patchMember(tenant, tenant.ownerMembershipId, { roleKey: "MANAGER" });
    expect(demote.status).toBe(422);
    expect(demote.body.error.code).toBe("LAST_OWNER");
    const remove = await removeMember(tenant, tenant.ownerMembershipId);
    expect(remove.body.error.code).toBe("LAST_OWNER");

    // Com um segundo proprietário, o primeiro pode sair.
    const coOwner = await memberWithRole(tenant.tenantId, "OWNER");
    expect((await removeMember(tenant, tenant.ownerMembershipId, coOwner.cookie)).status).toBe(204);
    expect((await removeMember(tenant, coOwner.membershipId, coOwner.cookie)).body.error.code).toBe("LAST_OWNER");
  });

  it("dois proprietários removendo um ao outro ao mesmo tempo: um sempre permanece", async () => {
    const tenant = await createTenantFixture("concorrencia");
    const coOwner = await memberWithRole(tenant.tenantId, "OWNER");
    const results = await Promise.all([
      removeMember(tenant, coOwner.membershipId, tenant.cookie),
      removeMember(tenant, tenant.ownerMembershipId, coOwner.cookie),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 422]);
    expect(await getPrisma().membership.count({ where: { tenantId: tenant.tenantId, roleKey: "OWNER", status: "ACTIVE" } })).toBe(1);
  });

  it("membro removido perde o acesso na requisição seguinte; remoção é idempotente", async () => {
    const tenant = await createTenantFixture("remocao");
    const member = await memberWithRole(tenant.tenantId, "MANAGER");
    expect((await call(storeGet, "GET", "/x", { cookie: member.cookie, params: { storeId: tenant.storeId } })).status).toBe(200);

    expect((await removeMember(tenant, member.membershipId)).status).toBe(204);
    expect((await call(storeGet, "GET", "/x", { cookie: member.cookie, params: { storeId: tenant.storeId } })).status).toBe(404);
    expect((await removeMember(tenant, member.membershipId)).status).toBe(204);

    // Alterar um vínculo removido não o "ressuscita".
    const revived = await patchMember(tenant, member.membershipId, { roleKey: "KITCHEN" });
    expect(revived.status).toBe(422);
    expect(revived.body.error.code).toBe("MEMBERSHIP_REVOKED");

    // Reconvidar reativa o mesmo vínculo.
    const reinvited = await invite(tenant, { email: member.user.email, name: "Nome Qualquer", roleKey: "KITCHEN" });
    expect(reinvited.status).toBe(201);
    expect(reinvited.body.data).toMatchObject({ id: member.membershipId, status: "ACTIVE", role: { key: "KITCHEN" } });
  });

  it("gerente não administra a equipe (403)", async () => {
    const tenant = await createTenantFixture("sem-permissao");
    const manager = await memberWithRole(tenant.tenantId, "MANAGER");
    const response = await call(membersPost, "POST", "/x", {
      cookie: manager.cookie,
      params: { tenantId: tenant.tenantId },
      body: { email: uniqueEmail(), name: "Novo Dono", roleKey: "OWNER" },
    });
    expect(response.status).toBe(403);
    expect((await patchMember(tenant, tenant.ownerMembershipId, { roleKey: "KITCHEN" }, manager.cookie)).status).toBe(403);
  });
});
