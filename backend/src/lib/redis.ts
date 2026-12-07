import { Redis } from "ioredis";

import { getEnv } from "@/config/env";
import { logger } from "@/lib/logger";

/**
 * Cliente Redis OPCIONAL. Sem REDIS_URL, `getRedis()` devolve null e cada
 * consumidor usa seu fallback (ex.: rate limit em memória, sem cache).
 *
 * Configurado para falhar rápido: Redis é acelerador, não pode travar requisições.
 * Comandos emitidos durante a (re)conexão aguardam na fila offline, mas cada
 * comando tem teto de 2s (commandTimeout) e no máximo 1 nova tentativa.
 */

const globalStore = globalThis as unknown as { __foodCommerceRedis?: Redis | null };

const ERROR_LOG_INTERVAL_MS = 30_000;

function createRedisClient(url: string): Redis {
  const client = new Redis(url, {
    connectionName: "food-commerce-backend",
    connectTimeout: 3_000,
    commandTimeout: 2_000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: true,
    retryStrategy: (attempt) => Math.min(attempt * 250, 5_000),
  });

  let lastErrorLoggedAt = 0;
  client.on("error", (error: Error) => {
    const now = Date.now();
    if (now - lastErrorLoggedAt >= ERROR_LOG_INTERVAL_MS) {
      lastErrorLoggedAt = now;
      logger.warn("redis.connection_error", { message: error.message });
    }
  });
  client.on("ready", () => logger.info("redis.ready"));
  return client;
}

export function getRedis(): Redis | null {
  if (globalStore.__foodCommerceRedis === undefined) {
    const url = getEnv().REDIS_URL;
    globalStore.__foodCommerceRedis = url ? createRedisClient(url) : null;
  }
  return globalStore.__foodCommerceRedis;
}

export async function disconnectRedis(): Promise<void> {
  const client = globalStore.__foodCommerceRedis;
  globalStore.__foodCommerceRedis = undefined;
  if (client) await client.quit().catch(() => client.disconnect());
}
