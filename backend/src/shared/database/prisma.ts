import { PrismaPg } from "@prisma/adapter-pg";

import { getEnv } from "@/config/env";
import { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/lib/logger";

/**
 * Cliente Prisma único por processo (driver adapter `pg`, sem engine Rust).
 *
 * • Conecta com DATABASE_URL: papel da aplicação, sem DDL e sem BYPASSRLS.
 * • statement_timeout protege contra consultas descontroladas.
 * • Em desenvolvimento o HMR recarrega módulos: guardamos a instância em globalThis
 *   para não abrir um pool novo a cada reload.
 *
 * A partir da Fase 2, dados de tenant são acessados via helpers de escopo
 * (shared/database/tenant-scope), nunca diretamente por este cliente.
 */

const globalStore = globalThis as unknown as { __foodCommercePrisma?: PrismaClient };

function createPrismaClient(): PrismaClient {
  const env = getEnv();
  const adapter = new PrismaPg({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 15_000,
    application_name: "food-commerce-backend",
  });

  const client = new PrismaClient({
    adapter,
    log: [
      { emit: "event", level: "warn" },
      { emit: "event", level: "error" },
    ],
  });
  client.$on("warn", (event) => logger.warn("prisma.warn", { message: event.message }));
  client.$on("error", (event) => logger.error("prisma.error", { message: event.message }));
  return client;
}

export function getPrisma(): PrismaClient {
  globalStore.__foodCommercePrisma ??= createPrismaClient();
  return globalStore.__foodCommercePrisma;
}

export async function disconnectPrisma(): Promise<void> {
  const client = globalStore.__foodCommercePrisma;
  globalStore.__foodCommercePrisma = undefined;
  await client?.$disconnect();
}
