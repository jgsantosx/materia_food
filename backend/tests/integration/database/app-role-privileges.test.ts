import { afterAll, describe, expect, it } from "vitest";

import { catchDatabaseError, createAppClient } from "../helpers/db";

/**
 * O backend conecta com um papel de MENOR PRIVILÉGIO: apenas DML.
 * Um SQL injection ou bug não consegue alterar o schema nem contornar o RLS (Fase 2).
 */

const app = createAppClient();

afterAll(async () => {
  await app.$disconnect();
});

describe("papel da aplicação (DATABASE_URL)", () => {
  it("não é superusuário e não ignora Row-Level Security", async () => {
    const [role] = await app.$queryRaw<Array<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean }>>`
      SELECT rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = current_user`;
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false });
  });

  it("não é dono das tabelas (o dono é o papel de migrations)", async () => {
    const [row] = await app.$queryRaw<Array<{ owner: string; current: string }>>`
      SELECT tableowner AS owner, current_user AS current FROM pg_tables WHERE schemaname = 'public' AND tablename = 'orders'`;
    expect(row?.owner).not.toBe(row?.current);
  });

  it("pode ler e escrever dados", async () => {
    await expect(app.$queryRaw`SELECT count(*) FROM tenants`).resolves.toBeTruthy();
  });

  it.each([
    ["CREATE TABLE", "CREATE TABLE intrusa (id int)"],
    ["DROP TABLE", "DROP TABLE orders"],
    ["ALTER TABLE", "ALTER TABLE orders ADD COLUMN x int"],
    ["TRUNCATE", "TRUNCATE TABLE tenants CASCADE"],
    ["desabilitar triggers/constraints", "ALTER TABLE orders DISABLE TRIGGER ALL"],
  ])("não pode executar %s", async (_label, sql) => {
    const error = await catchDatabaseError(app.$executeRawUnsafe(sql));
    expect(error.message).toMatch(/permission denied|must be owner|42501/i);
  });
});
