import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Configuração do Prisma CLI (migrate, generate, studio).
 *
 * As migrations rodam com o papel DONO do schema (DDL) — `DATABASE_MIGRATION_URL`.
 * A aplicação, em runtime, usa `DATABASE_URL` com um papel sem DDL e sem BYPASSRLS
 * (ver docker/postgres/init e docs/ARCHITECTURE.md §7).
 * Em ambientes com um único papel, `DATABASE_URL` é usado como fallback.
 */
const migrationUrl = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // Dados de referência (papéis/permissões RBAC). Idempotente.
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: migrationUrl,
  },
});
