import type { Prisma } from "@/generated/prisma/client";

import { getPrisma } from "./prisma";

/**
 * Contexto de tenant para o Row-Level Security (docs/ARCHITECTURE.md §7).
 *
 * Toda leitura/gravação em tabelas de tenant acontece dentro de `withTenant`:
 * uma transação que começa com `set_config('app.tenant_id', $1, true)`. As
 * políticas do PostgreSQL filtram TODAS as consultas da transação por esse
 * tenant, mesmo que um repository esqueça o `where: { tenantId }`.
 *
 * `TenantDb` é um tipo "marcado": só `withTenant`/`bindTenant` o produzem, então
 * repositories que exigem `TenantDb` não aceitam por engano o cliente global.
 */

declare const tenantBound: unique symbol;

/** Transação Prisma já vinculada a um tenant (RLS ativo). */
export type TenantDb = Prisma.TransactionClient & { readonly [tenantBound]: true };

/** Cliente para tabelas de plataforma (sem RLS): cliente global ou transação. */
export type PlatformDb = Prisma.TransactionClient;

/** Escopo obrigatório dos repositories de dados de tenant. */
export interface TenantScope {
  readonly tenantId: string;
  readonly storeId?: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TransactionOptions {
  /** Tempo máximo da transação (padrão 10s). */
  timeoutMs?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

/** Vincula uma transação já aberta a um tenant (ex.: logo após criar o tenant). */
export async function bindTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<TenantDb> {
  if (!UUID_PATTERN.test(tenantId)) {
    throw new Error("bindTenant: tenantId inválido");
  }
  await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
  return tx as TenantDb;
}

/** Executa `fn` numa transação com o RLS restrito ao tenant informado. */
export function withTenant<T>(
  tenantId: string,
  fn: (db: TenantDb) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  return getPrisma().$transaction(async (tx) => fn(await bindTenant(tx, tenantId)), {
    maxWait: 5_000,
    timeout: options.timeoutMs ?? 10_000,
    ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
  });
}

/**
 * Transação SEM tenant: só enxerga tabelas de plataforma (e registros de
 * auditoria de plataforma). Use quando o tenant ainda não existe ou não se aplica.
 */
export function withPlatform<T>(fn: (db: PlatformDb) => Promise<T>, options: TransactionOptions = {}): Promise<T> {
  return getPrisma().$transaction(fn, {
    maxWait: 5_000,
    timeout: options.timeoutMs ?? 10_000,
    ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
  });
}

/**
 * Trava a linha do tenant até o fim da transação. Serializa operações que
 * dependem de contagens do tenant (ex.: "não remover o último OWNER").
 */
export async function lockTenant(db: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await db.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
}
