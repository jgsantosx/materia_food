import { execFileSync } from "node:child_process";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../../src/generated/prisma/client";
import { seedAccessControl } from "../../src/modules/access/access.seed";

import { loadTestEnv } from "./helpers/test-env";

/**
 * Executado uma vez antes da suíte de integração:
 *  1. carrega .env.test e RECUSA rodar fora de um banco *_test;
 *  2. aplica as migrations (papel dono do schema) no banco de testes;
 *  3. aplica o seed de referência (papéis e permissões RBAC).
 */
export default async function setup(): Promise<void> {
  loadTestEnv();
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    stdio: ["ignore", "ignore", "inherit"],
    env: process.env,
  });
  const owner = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATION_URL as string }),
  });
  try {
    await seedAccessControl(owner);
  } finally {
    await owner.$disconnect();
  }
}
