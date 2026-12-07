import type { Redis } from "ioredis";

import { getRedis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { RateLimitError } from "@/shared/errors";

import { pseudonymize } from "./tokens";

/**
 * Rate limiting por janela fixa.
 *
 *  • Com REDIS_URL: contador compartilhado entre instâncias (INCR + PEXPIRE atômicos).
 *  • Sem Redis, ou com o Redis fora do ar: contador em memória do processo
 *    (correto numa instância única; com várias, cada uma conta a sua parte).
 *    O Redis acelera e compartilha, mas nunca derruba o login (D12).
 *  • Identificadores (e-mail, IP) viram pseudônimos HMAC antes de virar chave:
 *    nenhum dado pessoal fica em texto claro no Redis.
 */

export interface RateLimitRule {
  /** Nome estável, usado na chave (ex.: "login:email"). */
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface CounterStore {
  increment(key: string, windowMs: number): Promise<{ count: number; ttlMs: number }>;
  reset(key: string): Promise<void>;
}

// -----------------------------------------------------------------------------
// Memória
// -----------------------------------------------------------------------------

const MEMORY_MAX_KEYS = 100_000;

class MemoryCounterStore implements CounterStore {
  private readonly counters = new Map<string, { count: number; resetAt: number }>();

  increment(key: string, windowMs: number) {
    const now = Date.now();
    let entry = this.counters.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.counters.size >= MEMORY_MAX_KEYS) this.evict(now);
      entry = { count: 0, resetAt: now + windowMs };
      this.counters.set(key, entry);
    }
    entry.count += 1;
    return Promise.resolve({ count: entry.count, ttlMs: entry.resetAt - now });
  }

  reset(key: string) {
    this.counters.delete(key);
    return Promise.resolve();
  }

  clear() {
    this.counters.clear();
  }

  /** Remove expirados; se ainda estiver cheio, descarta os mais antigos. */
  private evict(now: number) {
    for (const [key, entry] of this.counters) if (entry.resetAt <= now) this.counters.delete(key);
    const excess = this.counters.size - MEMORY_MAX_KEYS + 1;
    if (excess > 0) {
      let removed = 0;
      for (const key of this.counters.keys()) {
        this.counters.delete(key);
        if ((removed += 1) >= excess) break;
      }
    }
  }
}

// -----------------------------------------------------------------------------
// Redis
// -----------------------------------------------------------------------------

const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return { count, ttl }
`;

class RedisCounterStore implements CounterStore {
  constructor(private readonly redis: Redis) {}

  async increment(key: string, windowMs: number) {
    const [count, ttlMs] = (await this.redis.eval(INCREMENT_SCRIPT, 1, key, String(windowMs))) as [number, number];
    return { count, ttlMs };
  }

  async reset(key: string) {
    await this.redis.del(key);
  }
}

/** Redis com queda automática para memória (aviso no log a cada 30s, no máximo). */
class ResilientCounterStore implements CounterStore {
  private lastWarnAt = 0;

  constructor(
    private readonly primary: CounterStore,
    private readonly fallback: CounterStore,
  ) {}

  async increment(key: string, windowMs: number) {
    try {
      return await this.primary.increment(key, windowMs);
    } catch (error) {
      this.warn(error);
      return this.fallback.increment(key, windowMs);
    }
  }

  async reset(key: string) {
    await Promise.all([this.primary.reset(key).catch((error: unknown) => this.warn(error)), this.fallback.reset(key)]);
  }

  private warn(error: unknown) {
    const now = Date.now();
    if (now - this.lastWarnAt < 30_000) return;
    this.lastWarnAt = now;
    logger.warn("rate_limit.redis_unavailable", { error });
  }
}

// -----------------------------------------------------------------------------
// API
// -----------------------------------------------------------------------------

const memoryStore = new MemoryCounterStore();
let store: CounterStore | undefined;

function getStore(): CounterStore {
  if (!store) {
    const redis = getRedis();
    store = redis ? new ResilientCounterStore(new RedisCounterStore(redis), memoryStore) : memoryStore;
  }
  return store;
}

function keyFor(rule: RateLimitRule, identifier: string): string {
  return `fc:rl:${rule.name}:${pseudonymize(identifier, `rate-limit:${rule.name}`)}`;
}

/** Conta uma tentativa e informa se ainda está dentro do limite. */
export async function consumeRateLimit(rule: RateLimitRule, identifier: string): Promise<RateLimitResult> {
  const { count, ttlMs } = await getStore().increment(keyFor(rule, identifier), rule.windowSeconds * 1_000);
  return {
    allowed: count <= rule.limit,
    count,
    remaining: Math.max(0, rule.limit - count),
    retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1_000)),
  };
}

/** Conta uma tentativa e lança 429 (com Retry-After) se o limite foi excedido. */
export async function enforceRateLimit(rule: RateLimitRule, identifier: string, message?: string): Promise<void> {
  const result = await consumeRateLimit(rule, identifier);
  if (!result.allowed) throw new RateLimitError(result.retryAfterSeconds, message);
}

export async function resetRateLimit(rule: RateLimitRule, identifier: string): Promise<void> {
  await getStore().reset(keyFor(rule, identifier));
}

/** Somente para testes: zera os contadores em memória. */
export function resetRateLimitStateForTests(): void {
  memoryStore.clear();
  store = undefined;
}
