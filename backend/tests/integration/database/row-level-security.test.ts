import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { getPrisma, disconnectPrisma } from "@/shared/database/prisma";
import { withPlatform, withTenant } from "@/shared/database/tenant-context";

import { asTenant, catchDatabaseError, createAppClient, createOwnerClient, truncateAll } from "../helpers/db";
import { createCategory, createCustomer, createTenantWithStore } from "../helpers/fixtures";

/**
 * Camada 4 do isolamento (docs/ARCHITECTURE.md §7): Row-Level Security no
 * PostgreSQL, testado com o papel da APLICAÇÃO (food_app, sem BYPASSRLS).
 * Simula o pior caso: código que "esquece" o filtro de tenant.
 */

const app = createAppClient();
const owner = createOwnerClient();

beforeEach(async () => {
  await truncateAll(owner);
});

afterAll(async () => {
  await Promise.all([app.$disconnect(), owner.$disconnect(), disconnectPrisma()]);
});

async function twoTenantsWithData() {
  const a = await createTenantWithStore(app, "rls-a");
  const b = await createTenantWithStore(app, "rls-b");
  const categoryA = await createCategory(app, a.store, "Lanches A");
  const categoryB = await createCategory(app, b.store, "Lanches B");
  await createCustomer(app, a.tenant.id, "+5521999990001");
  await createCustomer(app, b.tenant.id, "+5521999990002");
  return { a, b, categoryA, categoryB };
}

describe("Row-Level Security", () => {
  it("sem contexto de tenant, consultas sem filtro não enxergam nenhuma linha", async () => {
    await twoTenantsWithData();
    expect(await app.category.count()).toBe(0);
    expect(await app.customer.findMany()).toEqual([]);
    // O dono do schema também está sujeito às políticas (FORCE ROW LEVEL SECURITY).
    expect(await owner.category.count()).toBe(0);
  });

  it("no contexto do tenant A, uma consulta SEM where devolve só os dados de A", async () => {
    const { a, categoryA } = await twoTenantsWithData();
    const visible = await asTenant(app, a.tenant.id).category.findMany();
    expect(visible.map((category) => category.id)).toEqual([categoryA.id]);
    expect(await asTenant(app, a.tenant.id).customer.count()).toBe(1);
  });

  it("não grava uma linha de outro tenant, mesmo com IDs válidos", async () => {
    const { a, b } = await twoTenantsWithData();
    const error = await catchDatabaseError(
      asTenant(app, a.tenant.id).category.create({ data: { tenantId: b.tenant.id, storeId: b.store.id, name: "Invasora" } }),
    );
    expect(JSON.stringify(error)).toMatch(/42501|row-level security/i);
    expect(await asTenant(app, b.tenant.id).category.count()).toBe(1);
  });

  it("update/delete mirando dados de outro tenant não afeta nenhuma linha", async () => {
    const { a, b, categoryB } = await twoTenantsWithData();
    const scoped = asTenant(app, a.tenant.id);
    expect((await scoped.category.updateMany({ where: { id: categoryB.id }, data: { name: "Hackeada" } })).count).toBe(0);
    expect((await scoped.category.deleteMany({ where: { id: categoryB.id } })).count).toBe(0);
    const untouched = await asTenant(app, b.tenant.id).category.findUniqueOrThrow({ where: { id: categoryB.id } });
    expect(untouched.name).toBe("Lanches B");
  });

  it("withTenant aplica o contexto só dentro da transação (seguro com pool de conexões)", async () => {
    const { a, categoryA } = await twoTenantsWithData();
    const prisma = getPrisma();
    const inside = await withTenant(a.tenant.id, (db) => db.category.findMany({ select: { id: true } }));
    expect(inside).toEqual([{ id: categoryA.id }]);

    // Mesmo pool, depois do commit: o contexto não "vaza" para a próxima consulta.
    const results = await Promise.all(Array.from({ length: 5 }, () => prisma.category.count()));
    expect(results).toEqual([0, 0, 0, 0, 0]);
    expect(await withPlatform((db) => db.category.count())).toBe(0);
  });

  it("withTenant rejeita tenantId malformado antes de tocar no banco", async () => {
    await expect(withTenant("1' OR '1'='1", () => Promise.resolve(1))).rejects.toThrow(/tenantId inválido/);
  });

  it("auditoria: fora de contexto só registros de plataforma; no tenant, só os dele", async () => {
    const { a, b } = await twoTenantsWithData();
    await app.auditLog.create({ data: { action: "auth.login", entityType: "session" } });
    await asTenant(app, a.tenant.id).auditLog.create({ data: { tenantId: a.tenant.id, action: "store.updated", entityType: "store" } });
    await asTenant(app, b.tenant.id).auditLog.create({ data: { tenantId: b.tenant.id, action: "store.updated", entityType: "store" } });

    expect((await app.auditLog.findMany()).map((log) => log.tenantId)).toEqual([null]);
    expect((await asTenant(app, a.tenant.id).auditLog.findMany()).map((log) => log.tenantId)).toEqual([a.tenant.id]);
    await expect(
      asTenant(app, a.tenant.id).auditLog.create({ data: { tenantId: b.tenant.id, action: "x", entityType: "store" } }),
    ).rejects.toThrow();
  });

  it("toda tabela com tenant_id tem RLS ativo e forçado (exceto os diretórios stores e memberships)", async () => {
    const tables = await owner.$queryRaw<Array<{ table: string; rls: boolean; forced: boolean; policies: bigint }>>`
      SELECT c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
             (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       WHERE c.relkind = 'r'
         AND EXISTS (SELECT 1 FROM information_schema.columns col
                      WHERE col.table_schema = 'public' AND col.table_name = c.relname AND col.column_name = 'tenant_id')
       ORDER BY c.relname`;

    const directories = new Set(["stores", "memberships"]);
    const unprotected = tables.filter((t) => !directories.has(t.table) && (!t.rls || !t.forced || t.policies === 0n));
    expect(unprotected.map((t) => t.table)).toEqual([]);
    expect(tables.filter((t) => directories.has(t.table)).every((t) => !t.rls)).toBe(true);
    expect(tables.length).toBeGreaterThanOrEqual(29);
  });
});
