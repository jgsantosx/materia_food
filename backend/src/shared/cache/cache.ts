import { logger } from "@/lib/logger";
import { getRedis } from "@/lib/redis";

/**
 * Cache de leitura (ex.: cardápio público). OPCIONAL por definição:
 *  • com REDIS_URL → Redis (compartilhado entre instâncias);
 *  • sem Redis → memória do processo, com TTL curto.
 * Falha do Redis = cache miss (a requisição vai ao banco); nunca derruba a API.
 * Quem grava dados invalida DEPOIS do commit.
 *
 * Invalidação por VERSÃO (cacheVersion/cacheBumpVersion): o leitor obtém a
 * versão antes de ler o banco e grava o resultado na chave daquela versão. Se
 * uma escrita terminar no meio da leitura, a versão sobe e o valor antigo fica
 * numa chave que ninguém mais lê — sem a corrida clássica "apaga e regrava velho".
 */

const MEMORY_MAX_ENTRIES = 2_000;
const MEMORY_MAX_TTL_SECONDS = 60;
const WARN_INTERVAL_MS = 30_000;

const memory = new Map<string, { value: string; expiresAt: number }>();
const memoryVersions = new Map<string, number>();
const VERSION_TTL_SECONDS = 7 * 24 * 60 * 60;
let lastWarnAt = 0;

function warn(error: unknown) {
  const now = Date.now();
  if (now - lastWarnAt < WARN_INTERVAL_MS) return;
  lastWarnAt = now;
  logger.warn("cache.redis_unavailable", { error });
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  const redis = getRedis();
  let raw: string | null = null;
  if (redis) {
    try {
      raw = await redis.get(key);
    } catch (error) {
      warn(error);
      return null;
    }
  } else {
    const entry = memory.get(key);
    if (entry && entry.expiresAt > Date.now()) raw = entry.value;
    else if (entry) memory.delete(key);
  }
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const raw = JSON.stringify(value);
  const redis = getRedis();
  if (redis) {
    try {
      await redis.set(key, raw, "EX", ttlSeconds);
    } catch (error) {
      warn(error);
    }
    return;
  }
  if (memory.size >= MEMORY_MAX_ENTRIES) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  memory.set(key, { value: raw, expiresAt: Date.now() + Math.min(ttlSeconds, MEMORY_MAX_TTL_SECONDS) * 1_000 });
}

export async function cacheDelete(...keys: string[]): Promise<void> {
  for (const key of keys) memory.delete(key);
  const redis = getRedis();
  if (!redis || keys.length === 0) return;
  try {
    await redis.del(...keys);
  } catch (error) {
    warn(error);
  }
}

/** Versão atual de um conjunto de chaves; null = cache indisponível (não usar cache). */
export async function cacheVersion(key: string): Promise<number | null> {
  const redis = getRedis();
  if (!redis) return memoryVersions.get(key) ?? 0;
  try {
    const raw = await redis.get(key);
    return raw === null ? 0 : Number(raw);
  } catch (error) {
    warn(error);
    return null;
  }
}

/** Invalida tudo o que foi gravado nas versões anteriores. */
export async function cacheBumpVersion(key: string): Promise<void> {
  memoryVersions.set(key, (memoryVersions.get(key) ?? 0) + 1);
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.multi().incr(key).expire(key, VERSION_TTL_SECONDS).exec();
  } catch (error) {
    warn(error);
  }
}

/** Somente para testes. */
export function resetMemoryCacheForTests(): void {
  memory.clear();
  memoryVersions.clear();
}
