import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";
import { seedAccessControl } from "../src/modules/access/access.seed";

/**
 * Seed de dados de REFERÊNCIA (não há dados fictícios): papéis, permissões e a
 * matriz RBAC definida em src/modules/access/permissions.ts. Idempotente.
 *
 *   npm run db:seed              (desenvolvimento)
 *   job `migrate` do Docker      (a cada deploy, após as migrations)
 */

const connectionString = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error("Defina DATABASE_MIGRATION_URL (ou DATABASE_URL) para rodar o seed.");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

try {
  const result = await seedAccessControl(prisma);
  console.log(`Seed RBAC aplicado: ${result.roles} papéis, ${result.permissions} permissões, ${result.links} vínculos.`);
} finally {
  await prisma.$disconnect();
}
