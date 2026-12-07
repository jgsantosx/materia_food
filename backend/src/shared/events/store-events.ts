import { EventEmitter } from "node:events";

import type { Redis } from "ioredis";

import { logger } from "@/lib/logger";
import { getRedis } from "@/lib/redis";

/**
 * Eventos operacionais por loja (docs/ARCHITECTURE.md D13/D29): alimentam o
 * SSE do KDS e do quadro de pedidos.
 *
 *  • Sem REDIS_URL: EventEmitter em memória — basta para uma instância.
 *  • Com Redis: publicação em `fc:events:store:{storeId}` e UMA conexão de
 *    assinatura por instância (psubscribe), repassada ao emitter local. Assim
 *    a tela conectada na instância A recebe o pedido criado na instância B.
 *
 * O evento só AVISA que algo mudou (id, número, status, versão): a tela busca
 * os dados pela API, que aplica permissões e visibilidade. Nada de dados do
 * cliente trafega no canal. Publicar nunca derruba a operação: falha vira log
 * e as telas têm uma consulta periódica de segurança.
 */

export type StoreEventType = "order.created" | "order.updated";

export interface StoreEvent {
  type: StoreEventType;
  storeId: string;
  orderId: string;
  number: number;
  status: string;
  version: number;
  /** Usuários dos entregadores envolvidos (atual e anterior): o SSE do papel DELIVERY só repassa os deles. */
  courierUserIds: string[];
  at: string;
}

const CHANNEL_PREFIX = "fc:events:store:";

interface BusState {
  emitter: EventEmitter;
  subscriber: Redis | null;
  subscribing: Promise<void> | null;
}

const globalBus = globalThis as unknown as { __foodCommerceStoreEvents?: BusState };

function state(): BusState {
  if (!globalBus.__foodCommerceStoreEvents) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0); // um ouvinte por tela conectada
    globalBus.__foodCommerceStoreEvents = { emitter, subscriber: null, subscribing: null };
  }
  return globalBus.__foodCommerceStoreEvents;
}

function isStoreEvent(value: unknown): value is StoreEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<StoreEvent>;
  return (
    (event.type === "order.created" || event.type === "order.updated") &&
    typeof event.storeId === "string" &&
    typeof event.orderId === "string" &&
    typeof event.number === "number" &&
    typeof event.status === "string" &&
    typeof event.version === "number" &&
    Array.isArray(event.courierUserIds)
  );
}

/** Garante a assinatura Redis desta instância (uma só, preguiçosa). */
function ensureRedisSubscription(redis: Redis): Promise<void> {
  const bus = state();
  if (bus.subscribing) return bus.subscribing;
  const subscriber = redis.duplicate({ connectionName: "food-commerce-events" });
  bus.subscriber = subscriber;
  subscriber.on("pmessage", (_pattern: string, channel: string, message: string) => {
    try {
      const event: unknown = JSON.parse(message);
      if (isStoreEvent(event) && channel === `${CHANNEL_PREFIX}${event.storeId}`) bus.emitter.emit(event.storeId, event);
    } catch {
      logger.warn("events.invalid_message", { channel });
    }
  });
  subscriber.on("error", () => undefined); // o cliente principal já registra falhas de conexão
  bus.subscribing = subscriber.psubscribe(`${CHANNEL_PREFIX}*`).then(
    () => undefined,
    (error: unknown) => {
      logger.warn("events.subscribe_failed", { error });
      bus.subscribing = null;
      bus.subscriber = null;
      subscriber.disconnect();
    },
  );
  return bus.subscribing;
}

export async function publishStoreEvent(event: Omit<StoreEvent, "at">): Promise<void> {
  const full: StoreEvent = { ...event, at: new Date().toISOString() };
  const redis = getRedis();
  if (redis) {
    try {
      await ensureRedisSubscription(redis);
      if (state().subscriber) {
        await redis.publish(`${CHANNEL_PREFIX}${event.storeId}`, JSON.stringify(full));
        return;
      }
    } catch (error) {
      logger.warn("events.publish_failed", { type: event.type, error });
    }
  }
  // Sem Redis (ou Redis fora do ar): entrega às telas conectadas nesta instância.
  state().emitter.emit(event.storeId, full);
}

/** Assina os eventos de uma loja. Devolve a função que cancela a assinatura. */
export function subscribeStoreEvents(storeId: string, listener: (event: StoreEvent) => void): () => void {
  const bus = state();
  const redis = getRedis();
  if (redis) void ensureRedisSubscription(redis);
  bus.emitter.on(storeId, listener);
  return () => bus.emitter.off(storeId, listener);
}

/** Encerra a assinatura Redis (testes e desligamento). */
export async function closeStoreEvents(): Promise<void> {
  const bus = state();
  const subscriber = bus.subscriber;
  bus.subscriber = null;
  bus.subscribing = null;
  bus.emitter.removeAllListeners();
  if (subscriber) await subscriber.quit().catch(() => subscriber.disconnect());
}
