import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../../src/generated/prisma/client";
import { seedAccessControl } from "../../src/modules/access/access.seed";

import { loadTestEnv, TEST_STORAGE_DIR } from "./helpers/test-env";

/**
 * Executado uma vez antes da suíte de integração:
 *  1. carrega .env.test e RECUSA rodar fora de um banco *_test;
 *  2. aplica as migrations (papel dono do schema) no banco de testes;
 *  3. aplica o seed de referência (papéis e permissões RBAC);
 *  4. começa e termina com o diretório de imagens de teste vazio.
 */
export default async function setup(): Promise<() => Promise<void>> {
  loadTestEnv();
  await rm(TEST_STORAGE_DIR, { recursive: true, force: true });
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
  return () => rm(TEST_STORAGE_DIR, { recursive: true, force: true });
}
