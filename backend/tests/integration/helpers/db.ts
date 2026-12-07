import { PrismaPg } from "@prisma/adapter-pg";

import { Prisma, PrismaClient } from "@/generated/prisma/client";

/** Cliente com o papel da APLICAÇÃO (food_app) — é assim que o backend acessa o banco. */
export function createAppClient(): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: requireEnv("DATABASE_URL") }) });
}

/** Cliente com o papel DONO do schema — usado apenas para limpar o banco entre testes. */
export function createOwnerClient(): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: requireEnv("DATABASE_MIGRATION_URL") }) });
}

export async function truncateAll(owner: PrismaClient): Promise<void> {
  const tables = await owner.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map(({ tablename }) => `"public"."${tablename}"`).join(", ");
  await owner.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

/** Executa a operação e devolve o erro conhecido do Prisma (falha se não houver erro). */
export async function catchPrismaError(operation: Promise<unknown>): Promise<Prisma.PrismaClientKnownRequestError> {
  try {
    await operation;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) return error;
    throw error;
  }
  throw new Error("A operação deveria ter sido rejeitada pelo banco, mas foi aceita.");
}

/** Erro bruto do PostgreSQL (SQLSTATE) vindo de $executeRaw/$queryRaw. */
export async function catchDatabaseError(operation: Promise<unknown>): Promise<Error> {
  try {
    await operation;
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error("A operação deveria ter sido rejeitada pelo banco, mas foi aceita.");
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`${key} ausente`);
  return value;
}
