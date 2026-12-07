"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { LiveBadge } from "@/components/live-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/browser";
import type { ApiErrorPayload, OrderListItem, OrderStatus, StaffOrder } from "@/lib/api/types";
import { formatTime } from "@/lib/format";
import { useAlertSound } from "@/lib/store/alert-sound";
import { useStoreEvents } from "@/lib/store/use-store-events";

/**
 * KDS (tela da cozinha). Mostra o que precisa ser produzido, em letra grande:
 * aceitos (fila) → em preparo → prontos recentes. Os botões são os
 * `allowedTransitions` calculados pelo servidor para quem está logado; cada
 * mudança envia a versão exibida (se o pedido mudou antes, 409 e recarrega).
 * Atualiza por SSE; sem SSE, polling.
 */

const READY_VISIBLE_MS = 20 * 60_000;

function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

export function KitchenBoard({ storeId, timeZone }: { storeId: string; timeZone: string }) {
  const [orders, setOrders] = useState<OrderListItem[] | null>(null);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const sound = useAlertSound("cozinha");
  const known = useRef<Set<string> | null>(null);
  const playRef = useRef(sound.play);
  useEffect(() => {
    playRef.current = sound.play;
  });

  const load = useCallback(
    () =>
      apiFetch<OrderListItem[]>(`/api/v1/stores/${storeId}/orders?status=active&sort=createdAt&pageSize=100`).then((result) => {
        if (!result.ok) {
          if (result.status !== 0) setError(result.error);
          return;
        }
        setError(null);
        setOrders(result.data);
        setNow(Date.now());
        // Som quando entra pedido novo na fila da cozinha.
        const queue = new Set(result.data.filter((order) => order.status === "CONFIRMED").map((order) => order.id));
        if (known.current && [...queue].some((id) => !known.current?.has(id))) playRef.current();
        known.current = new Set([...(known.current ?? []), ...queue]);
      }),
    [storeId],
  );

  const live = useStoreEvents(storeId, load);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, []);

  async function move(order: OrderListItem, status: OrderStatus) {
    setBusyId(order.id);
    const result = await apiFetch<StaffOrder>(`/api/v1/stores/${storeId}/orders/${order.id}/status`, {
      method: "POST",
      body: { status, expectedVersion: order.version },
    });
    setBusyId(null);
    if (!result.ok) setError(result.error);
    await load();
  }

  const all = orders ?? [];
  const waiting = all.filter((order) => order.status === "PLACED").length;
  const queue = all.filter((order) => order.status === "CONFIRMED");
  const preparing = all.filter((order) => order.status === "PREPARING");
  const ready = all.filter((order) => order.status === "READY" && order.readyAt && now - new Date(order.readyAt).getTime() < READY_VISIBLE_MS);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <LiveBadge status={live} />
          {waiting > 0 ? (
            <span className="rounded-control bg-warning-soft px-3 py-1 text-sm font-semibold text-warning-text">
              {waiting} aguardando aceite do atendimento
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={sound.enabled}
            onClick={sound.toggle}
            className={`inline-flex min-h-11 items-center rounded-control px-4 text-sm font-semibold ${sound.enabled ? "bg-inverse text-inverse-foreground" : "border border-border bg-surface"}`}
          >
            {sound.enabled ? "Som ligado" : "Ligar som"}
          </button>
          <button
            type="button"
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
            className="inline-flex min-h-11 items-center rounded-control border border-border bg-surface px-4 text-sm font-semibold"
          >
            Tela cheia
          </button>
        </div>
      </div>

      {error ? (
        <Alert tone="danger" title="Atenção">
          {error.message}
        </Alert>
      ) : null}

      {orders === null ? (
        <p className="py-10 text-center text-muted-foreground">Carregando pedidos…</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Column title="A preparar" count={queue.length} empty="Nenhum pedido na fila.">
            {queue.map((order) => (
              <TicketCard key={order.id} storeId={storeId} order={order} now={now} timeZone={timeZone} busy={busyId === order.id} onMove={move} />
            ))}
          </Column>
          <Column title="Em preparo" count={preparing.length} empty="Nada no fogo agora.">
            {preparing.map((order) => (
              <TicketCard key={order.id} storeId={storeId} order={order} now={now} timeZone={timeZone} busy={busyId === order.id} onMove={move} />
            ))}
          </Column>
          <Column title="Prontos" count={ready.length} empty="Pedidos prontos aparecem aqui por 20 minutos.">
            {ready.map((order) => (
              <article key={order.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface p-4 shadow-card">
                <span>
                  <span className="text-2xl font-bold">#{order.number}</span>
                  <span className="block text-sm text-muted-foreground">
                    {order.fulfillmentType === "DELIVERY" ? "Entrega" : "Retirada"} · {order.customerName.split(" ")[0]}
                  </span>
                </span>
                <span className="text-sm font-semibold text-success-text">Pronto às {order.readyAt ? formatTime(order.readyAt, timeZone) : "—"}</span>
              </article>
            ))}
          </Column>
        </div>
      )}
    </div>
  );
}

function Column({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-card bg-surface-muted p-3">
      <h2 className="flex items-center justify-between px-1 text-lg font-bold">
        {title}
        <span className="rounded-full bg-surface px-3 py-0.5 text-base">{count}</span>
      </h2>
      {count === 0 ? <p className="px-1 pb-2 text-sm text-muted-foreground">{empty}</p> : children}
    </section>
  );
}

function TicketCard({
  storeId,
  order,
  now,
  timeZone,
  busy,
  onMove,
}: {
  storeId: string;
  order: OrderListItem;
  now: number;
  timeZone: string;
  busy: boolean;
  onMove: (order: OrderListItem, status: OrderStatus) => void;
}) {
  const since = order.confirmedAt ?? order.createdAt;
  const elapsed = minutesSince(since, now);
  const limit = order.estimatedMinutes;
  const late = limit !== null && minutesSince(order.createdAt, now) > limit;
  const warn = !late && limit !== null && minutesSince(order.createdAt, now) > limit * 0.75;
  const next = order.allowedTransitions.find((status) => status === "PREPARING" || status === "READY");

  return (
    <article className={`flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-card ${late ? "ring-2 ring-danger" : warn ? "ring-2 ring-primary" : ""}`}>
      <header className="flex items-start justify-between gap-3">
        <span>
          <span className="text-3xl font-bold leading-none">#{order.number}</span>
          <span className="mt-1 block text-sm font-semibold">
            {order.fulfillmentType === "DELIVERY" ? "Entrega" : "Retirada"} · {order.customerName.split(" ")[0]}
          </span>
        </span>
        <span className={`text-right text-sm font-semibold ${late ? "text-danger-text" : "text-muted-foreground"}`}>
          <span className="block text-2xl font-bold leading-none">{elapsed} min</span>
          desde {formatTime(since, timeZone)}
        </span>
      </header>

      <ul className="flex flex-col gap-2 text-lg">
        {order.items.map((item, index) => (
          <li key={`${item.productId}-${index}`} className="border-t border-border pt-2 first:border-0 first:pt-0">
            <span className="font-bold">
              {item.quantity}× {item.name}
            </span>
            {item.options.map((option) => (
              <span key={option.groupName + option.name} className="block text-base">
                • {option.quantity > 1 ? `${option.quantity}× ` : ""}
                {option.name}
              </span>
            ))}
            {item.notes ? <span className="mt-1 block rounded-lg bg-warning-soft px-2 py-1 text-base font-semibold text-warning-text">Obs.: {item.notes}</span> : null}
          </li>
        ))}
      </ul>
      {order.notes ? <p className="rounded-lg bg-warning-soft px-3 py-2 font-semibold text-warning-text">Pedido: {order.notes}</p> : null}

      <div className="flex gap-2">
        {next ? (
          <Button className="flex-1 text-lg" loading={busy} onClick={() => onMove(order, next)}>
            {next === "PREPARING" ? "Iniciar preparo" : "Pronto"}
          </Button>
        ) : null}
        <Link
          href={`/painel/lojas/${storeId}/cozinha/comanda/${order.id}`}
          target="_blank"
          className="inline-flex min-h-12 items-center justify-center rounded-control border border-border px-4 text-sm font-semibold hover:bg-surface-muted"
        >
          Imprimir
        </Link>
      </div>
    </article>
  );
}
