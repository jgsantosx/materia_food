import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { subscribeStoreEvents, type StoreEvent } from "@/shared/events/store-events";
import { apiHandler } from "@/shared/http/api-handler";
import { parseParams } from "@/shared/http/request";
import { RateLimitError } from "@/shared/errors";
import { enforceRateLimit } from "@/shared/security/rate-limit";

type Params = { storeId: string };

export const dynamic = "force-dynamic";

/** Tempo máximo de uma conexão: o navegador reconecta e a sessão/permissão é conferida de novo. */
const MAX_CONNECTION_MS = 15 * 60 * 1000;
const HEARTBEAT_MS = 25_000;
const MAX_STREAMS_PER_USER = 8;
const CONNECT_RATE = { name: "store-events:user", limit: 120, windowSeconds: 15 * 60 } as const;

const openStreams = new Map<string, number>();

/**
 * GET /api/v1/stores/{storeId}/events — Server-Sent Events da loja (orders.read).
 *
 * Avisa `order.created` / `order.updated` (id, número, status, versão — sem
 * dados do cliente); a tela busca o pedido pela API, que aplica as permissões.
 * O papel Entregador só recebe avisos dos pedidos atribuídos a ele.
 * Comentário de keep-alive a cada 25 s; a conexão fecha após 15 min.
 */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "orders.read");
  await enforceRateLimit(CONNECT_RATE, access.userId);
  const current = openStreams.get(access.userId) ?? 0;
  if (current >= MAX_STREAMS_PER_USER) throw new RateLimitError(30, "Muitas telas abertas ao mesmo tempo. Feche alguma aba do painel.");
  openStreams.set(access.userId, current + 1);

  const onlyAssigned = access.roleKey === "DELIVERY";
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const unsubscribe = subscribeStoreEvents(storeId, (event: StoreEvent) => {
        if (onlyAssigned && !event.courierUserIds.includes(access.userId)) return;
        const { courierUserIds: _hidden, ...payload } = event;
        void _hidden;
        write(`event: ${event.type}\ndata: ${JSON.stringify(payload)}\n\n`);
      });
      const heartbeat = setInterval(() => write(`: ping\n\n`), HEARTBEAT_MS);
      const lifetime = setTimeout(() => cleanup(), MAX_CONNECTION_MS);
      cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(heartbeat);
        clearTimeout(lifetime);
        const open = (openStreams.get(access.userId) ?? 1) - 1;
        if (open > 0) openStreams.set(access.userId, open);
        else openStreams.delete(access.userId);
        try {
          controller.close();
        } catch {
          // já fechado pelo cliente
        }
      };
      request.signal.addEventListener("abort", () => cleanup());
      write(`retry: 5000\nevent: ready\ndata: {}\n\n`);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
});
