import { describe, expect, it } from "vitest";

import { POST as setPasswordRoute } from "@/app/api/v1/auth/password/set/route";
import { GET as meRoute } from "@/app/api/v1/me/route";
import { GET as platformAuditGet } from "@/app/api/v1/platform/audit-logs/route";
import { GET as platformTenantGet } from "@/app/api/v1/platform/tenants/[tenantId]/route";
import { GET as platformTenantsGet, POST as platformTenantsPost } from "@/app/api/v1/platform/tenants/route";
import { GET as storeGet, PATCH as storePatch } from "@/app/api/v1/stores/[storeId]/route";
import { PATCH as tenantPatch } from "@/app/api/v1/tenants/[tenantId]/route";
import { POST as createTenantRoute } from "@/app/api/v1/tenants/route";
import { getPrisma } from "@/shared/database/prisma";
import { drainBackgroundJobs } from "@/shared/jobs/background";

import { call } from "../helpers/api";
import { createTenantFixture, createUser, login, PASSWORD, superAdmin, uniqueEmail, useApiTestEnvironment } from "../helpers/actors";

const mailbox = useApiTestEnvironment();

describe("onboarding da empresa", () => {
  it("cria empresa + loja em rascunho + vínculo OWNER, tudo auditado", async () => {
    const user = await createUser();
    const cookie = await login(user.email);
    const response = await call(createTenantRoute, "POST", "/api/v1/tenants", {
      cookie,
      body: {
        name: "Sabor da Vila",
        legalName: "Sabor da Vila Alimentos LTDA",
        document: "529.982.247-25",
        store: { name: "Sabor da Vila — Centro", slug: "sabor-da-vila" },
      },
    });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      tenant: { name: "Sabor da Vila", document: "52998224725", status: "ACTIVE" },
      store: { slug: "sabor-da-vila", status: "DRAFT", timezone: "America/Sao_Paulo" },
      membership: { roleKey: "OWNER" },
    });

    const { tenant, store } = response.body.data;
    const settings = await getPrisma().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
      return tx.storeSettings.findFirst({ where: { storeId: store.id } });
    });
    expect(settings).not.toBeNull();

    const actions = await getPrisma().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
      return tx.auditLog.findMany({ select: { action: true }, orderBy: { createdAt: "asc" } });
    });
    expect(actions.map((a) => a.action)).toEqual(["tenant.created", "store.created", "membership.created"]);
  });

  it("valida slug, CPF/CNPJ e campos obrigatórios (400)", async () => {
    const cookie = await login((await createUser()).email);
    const attempt = (body: Record<string, unknown>) => call(createTenantRoute, "POST", "/api/v1/tenants", { cookie, body });
    const store = { name: "Loja Teste", slug: "loja-teste" };

    expect((await attempt({ name: "Empresa", store: { ...store, slug: "Com Espaço" } })).status).toBe(400);
    expect((await attempt({ name: "Empresa", store: { ...store, slug: "api" } })).status).toBe(400); // reservado
    expect((await attempt({ name: "Empresa", document: "111.111.111-11", store })).status).toBe(400);
    expect((await attempt({ name: "Empresa", document: "11.222.333/0001-00", store })).status).toBe(400);
    const missing = await attempt({ store });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path: "name" })]));
  });

  it("slug e documento são únicos na plataforma (409 com código específico)", async () => {
    const first = await createTenantFixture("pastelaria");
    const cookie = await login((await createUser()).email);
    const slugTaken = await call(createTenantRoute, "POST", "/api/v1/tenants", {
      cookie,
      body: { name: "Outra", store: { name: "Outra", slug: "pastelaria" } },
    });
    expect(slugTaken.status).toBe(409);
    expect(slugTaken.body.error.code).toBe("SLUG_TAKEN");

    await call(tenantPatch, "PATCH", "/x", { cookie: first.cookie, params: { tenantId: first.tenantId }, body: { document: "11.222.333/0001-81" } });
    const documentTaken = await call(createTenantRoute, "POST", "/api/v1/tenants", {
      cookie,
      body: { name: "Outra", document: "11222333000181", store: { name: "Outra", slug: "outra-loja" } },
    });
    expect(documentTaken.status).toBe(409);
    expect(documentTaken.body.error.code).toBe("DOCUMENT_TAKEN");
    // Nada parcial ficou para trás (transação única).
    expect(await getPrisma().tenant.count()).toBe(1);
  });

  it("limita a criação de empresas por usuário (5 por dia)", async () => {
    const cookie = await login((await createUser()).email);
    for (let index = 0; index < 5; index += 1) {
      const created = await call(createTenantRoute, "POST", "/api/v1/tenants", {
        cookie,
        body: { name: `Empresa ${index}`, store: { name: "Loja", slug: `limite-${index}` } },
      });
      expect(created.status).toBe(201);
    }
    const blocked = await call(createTenantRoute, "POST", "/api/v1/tenants", {
      cookie,
      body: { name: "Empresa 6", store: { name: "Loja", slug: "limite-6" } },
    });
    expect(blocked.status).toBe(429);
  });

  it("edição da loja: endereço completo, coordenadas como texto decimal e status próprio", async () => {
    const tenant = await createTenantFixture("endereco");
    const response = await call(storePatch, "PATCH", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId },
      body: {
        phone: "+5521988887777",
        address: {
          street: "Rua das Laranjeiras",
          number: "100",
          district: "Laranjeiras",
          city: "Rio de Janeiro",
          state: "rj",
          postalCode: "22240-003",
        },
        latitude: "-22.934567",
        longitude: "-43.187654",
        status: "ACTIVE",
      },
    });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      status: "ACTIVE",
      address: { state: "RJ", postalCode: "22240003" },
      latitude: "-22.934567",
      longitude: "-43.187654",
    });
    const half = await call(storePatch, "PATCH", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { latitude: "-22.9" } });
    expect(half.status).toBe(400);
    const read = await call(storeGet, "GET", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId } });
    expect(read.body.data.address.city).toBe("Rio de Janeiro");
  });
});

describe("plataforma (SUPER_ADMIN)", () => {
  it("cria empresa para um cliente novo: o proprietário recebe convite e ativa a conta pelo link", async () => {
    const admin = await superAdmin();
    const ownerEmail = uniqueEmail("cliente");
    const response = await call(platformTenantsPost, "POST", "/x", {
      cookie: admin.cookie,
      body: { name: "Doceria Cliente", store: { name: "Doceria", slug: "doceria-cliente" }, owner: { name: "Cliente Dono", email: ownerEmail } },
    });
    expect(response.status).toBe(201);
    expect(response.body.data.owner).toMatchObject({ status: "INVITED", role: { key: "OWNER" }, user: { email: ownerEmail } });

    await drainBackgroundJobs();
    const token = mailbox.tokenFor(ownerEmail);
    const accepted = await call(setPasswordRoute, "POST", "/x", { body: { token, password: PASSWORD } });
    const me = await call(meRoute, "GET", "/x", { cookie: accepted.sessionCookie });
    expect(me.body.data.memberships[0]).toMatchObject({ role: { key: "OWNER" }, tenant: { id: response.body.data.tenant.id } });
    // O administrador continua sem acesso à operação da loja.
    expect((await call(storeGet, "GET", "/x", { cookie: admin.cookie, params: { storeId: response.body.data.store.id } })).status).toBe(404);
  });

  it("lista com busca/filtros e mostra detalhes com proprietários", async () => {
    const admin = await superAdmin();
    const pizzaria = await createTenantFixture("pizzaria-do-ze");
    await createTenantFixture("sorveteria");

    const search = await call(platformTenantsGet, "GET", "/x", { cookie: admin.cookie, query: { q: "pizzaria" } });
    expect(search.body.data.map((t: { id: string }) => t.id)).toEqual([pizzaria.tenantId]);
    expect(search.body.data[0].storesCount).toBe(1);

    const sorted = await call(platformTenantsGet, "GET", "/x", { cookie: admin.cookie, query: { sort: "name" } });
    expect(sorted.body.data.map((t: { name: string }) => t.name)).toEqual(["Empresa pizzaria-do-ze", "Empresa sorveteria"]);
    expect((await call(platformTenantsGet, "GET", "/x", { cookie: admin.cookie, query: { status: "INVALIDO" } })).status).toBe(400);

    const details = await call(platformTenantGet, "GET", "/x", { cookie: admin.cookie, params: { tenantId: pizzaria.tenantId } });
    expect(details.body.data.owners).toEqual([
      expect.objectContaining({ membershipId: pizzaria.ownerMembershipId, user: expect.objectContaining({ email: pizzaria.owner.email }) }),
    ]);
  });

  it("auditoria da plataforma mostra só eventos sem empresa", async () => {
    const admin = await superAdmin();
    await createTenantFixture("auditada");
    const audit = await call(platformAuditGet, "GET", "/x", { cookie: admin.cookie });
    expect(audit.body.data.length).toBeGreaterThan(0);
    expect(audit.body.data.every((entry: { tenantId: string | null }) => entry.tenantId === null)).toBe(true);
    expect(audit.body.data.map((entry: { action: string }) => entry.action)).toContain("auth.login");
  });
});
