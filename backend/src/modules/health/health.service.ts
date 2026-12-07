import { logger } from "@/lib/logger";
import { getRedis } from "@/lib/redis";
import { getPrisma } from "@/shared/database/prisma";

import type { DependencyCheck, LivenessReport, ReadinessReport } from "./health.schemas";

/**
 * Liveness: o processo responde (usado pelo healthcheck do container — não depende
 * de banco, para não reiniciar a aplicação quando o banco oscila).
 *
 * Readiness: dependências acessíveis (usado por balanceadores/monitoramento).
 *  • banco fora → "unavailable" (HTTP 503);
 *  • Redis fora → "degraded" (HTTP 200: Redis é opcional);
 *  • Redis não configurado → "disabled".
 */

export interface HealthDependencies {
  pingDatabase: () => Promise<void>;
  /** null quando o Redis não está configurado. */
  pingRedis: (() => Promise<void>) | null;
}

const CHECK_TIMEOUT_MS = 2_000;

export function defaultHealthDependencies(): HealthDependencies {
  const redis = getRedis();
  return {
    pingDatabase: async () => {
      await getPrisma().$queryRaw`SELECT 1`;
    },
    pingRedis: redis
      ? async () => {
          await redis.ping();
        }
      : null,
  };
}

export function getLiveness(): LivenessReport {
  return {
    status: "ok",
    version: process.env.APP_VERSION ?? "dev",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}

export async function getReadiness(deps: HealthDependencies = defaultHealthDependencies()): Promise<ReadinessReport> {
  const [database, redis] = await Promise.all([
    runCheck("database", deps.pingDatabase),
    deps.pingRedis ? runCheck("redis", deps.pingRedis) : Promise.resolve<DependencyCheck>({ status: "disabled" }),
  ]);

  const status = database.status === "down" ? "unavailable" : redis.status === "down" ? "degraded" : "ok";
  return { status, checks: { database, redis }, timestamp: new Date().toISOString() };
}

async function runCheck(name: string, ping: () => Promise<void>): Promise<DependencyCheck> {
  const startedAt = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      ping(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout após ${CHECK_TIMEOUT_MS}ms`)), CHECK_TIMEOUT_MS);
      }),
    ]);
    return { status: "up", latencyMs: elapsed(startedAt) };
  } catch (error) {
    // O detalhe vai para o log; a resposta pública não expõe hosts nem mensagens internas.
    logger.warn("health.check_failed", { dependency: name, error });
    return { status: "down", latencyMs: elapsed(startedAt) };
  } finally {
    clearTimeout(timer);
  }
}

function elapsed(startedAt: number): number {
  return Math.round((performance.now() - startedAt) * 10) / 10;
}
