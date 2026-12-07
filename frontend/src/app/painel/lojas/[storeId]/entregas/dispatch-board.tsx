"use client";

import { useCallback, useState } from "react";

import { LiveBadge } from "@/components/live-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/browser";
import type { ApiErrorPayload, Courier, OrderListItem, OrderStatus, StaffOrder } from "@/lib/api/types";
import { formatTime, ORDER_STATUS_LABELS } from "@/lib/format";
import { useStoreEvents } from "@/lib/store/use-store-events";

import { CouriersManager } from "./couriers-manager";
import { NotDeliveredForm, sendTransition } from "./delivery-shared";

/**
 * Despacho: pedidos de entrega em andamento, por situação da entrega. Atribuir
 * entregador é permitido até o pedido sair; para sair, o servidor exige
 * entregador (409 COURIER_REQUIRED). "Não entregue" devolve o pedido à loja
 * (Pronto) com o motivo, e ele pode ser reatribuído.
 */

const ASSIGNABLE_ORDER: ReadonlySet<OrderStatus> = new Set(["PLACED", "CONFIRMED", "PREPARING", "READY"]);

export function DispatchBoard({ storeId, timeZone }: { storeId: string; timeZone: string }) {
  const [tab, setTab] = useState<"despacho" | "entregadores">("despacho");
  const [orders, setOrders] = useState<OrderListItem[] | null>(null);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failingId, setFailingId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const [list, team] = await Promise.all([
      apiFetch<OrderListItem[]>(`/api/v1/stores/${storeId}/orders?status=active&sort=createdAt&pageSize=100`),
      apiFetch<Courier[]>(`/api/v1/stores/${storeId}/couriers`),
    ]);
    if (list.ok) setOrders(list.data.filter((order) => order.fulfillmentType === "DELIVERY"));
    if (team.ok) setCouriers(team.data);
    const failed = !list.ok ? list : !team.ok ? team : null;
    if (failed && failed.status !== 0) setError(failed.error);
    else if (!failed) setError(null);
    setNow(Date.now());
  }, [storeId]);

  const live = useStoreEvents(storeId, () => void load());

  async function assign(order: OrderListItem, courierId: string | null) {
    setBusyId(order.id);
    const result = await apiFetch<StaffOrder>(`/api/v1/stores/${storeId}/orders/${order.id}/courier`, { method: "PUT", body: { courierId } });
    setBusyId(null);
    if (!result.ok) setError(result.error);
    await load();
  }

  async function move(order: OrderListItem, status: OrderStatus, reason?: string) {
    setBusyId(order.id);
    const result = await sendTransition(storeId, order, status, reason);
    setBusyId(null);
    if (!result.ok) setError(result.error);
    else setFailingId(null);
    await load();
  }

  const all = orders ?? [];
  const groups = [
    { key: "sem", title: "Sem entregador", items: all.filter((order) => order.status !== "OUT_FOR_DELIVERY" && !order.delivery?.courierId) },
    { key: "aguardando", title: "Aguardando saída", items: all.filter((order) => order.status !== "OUT_FOR_DELIVERY" && order.delivery?.courierId) },
    { key: "rota", title: "Em rota", items: all.filter((order) => order.status === "OUT_FOR_DELIVERY") },
  ];
  const activeCouriers = couriers.filter((courier) => courier.isActive);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="tablist" aria-label="Entregas">
          {(
            [
              ["despacho", `Despacho${orders ? ` (${all.length})` : ""}`],
              ["entregadores", `Entregadores (${couriers.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`inline-flex min-h-11 items-center rounded-control px-4 text-sm font-semibold ${tab === key ? "bg-inverse text-inverse-foreground" : "bg-surface hover:bg-surface-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <LiveBadge status={live} />
      </div>

      {error ? (
        <Alert tone="danger" title="Atenção">
          {error.message}
        </Alert>
      ) : null}

      {tab === "entregadores" ? (
        <CouriersManager storeId={storeId} couriers={couriers} onChanged={() => void load()} />
      ) : orders === null ? (
        <p className="py-10 text-center text-muted-foreground">Carregando…</p>
      ) : (
        <>
          {activeCouriers.length === 0 ? (
            <Alert tone="info" title="Cadastre um entregador">
              Para despachar um pedido é preciso atribuir um entregador. Cadastre a equipe na aba Entregadores.
            </Alert>
          ) : null}
          <div className="grid gap-3 lg:grid-cols-3">
            {groups.map((group) => (
              <section key={group.key} aria-label={group.title} className="flex flex-col gap-2 rounded-card bg-surface-muted p-2">
                <h2 className="flex items-center justify-between px-2 pt-1 text-sm font-bold">
                  {group.title}
                  <span className="rounded-full bg-surface px-2 py-0.5 text-xs">{group.items.length}</span>
                </h2>
                {group.items.length === 0 ? <p className="px-2 pb-2 text-xs text-muted-foreground">Nenhum pedido.</p> : null}
                {group.items.map((order) => {
                  const assignable = ASSIGNABLE_ORDER.has(order.status);
                  const since = order.dispatchedAt ?? order.readyAt ?? order.createdAt;
                  const minutes = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));
                  return (
                    <article key={order.id} className="flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-card">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">#{order.number}</span>
                        <span className="text-xs font-semibold text-muted-foreground">
                          {ORDER_STATUS_LABELS[order.status]} · {formatTime(since, timeZone)} ({minutes} min)
                        </span>
                      </div>
                      <p className="text-sm">
                        <span className="font-semibold">{order.customerName}</span>
                        {order.district ? <span className="text-muted-foreground"> · {order.district}</span> : null}
                      </p>
                      {order.delivery?.status === "FAILED" && order.delivery.failureReason ? (
                        <p className="rounded-lg bg-danger-soft px-2 py-1 text-xs font-semibold text-danger-text">Não entregue: {order.delivery.failureReason}</p>
                      ) : null}
                      {assignable ? (
                        <label className="flex flex-col gap-1 text-xs font-semibold">
                          Entregador
                          <select
                            value={order.delivery?.courierId ?? ""}
                            disabled={busyId === order.id}
                            onChange={(event) => void assign(order, event.target.value || null)}
                            className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm font-normal"
                          >
                            <option value="">— Escolher —</option>
                            {order.delivery?.courierId && !activeCouriers.some((courier) => courier.id === order.delivery?.courierId) ? (
                              <option value={order.delivery.courierId}>{order.delivery.courierName ?? "Entregador"}</option>
                            ) : null}
                            {activeCouriers.map((courier) => (
                              <option key={courier.id} value={courier.id}>
                                {courier.name}
                                {courier.activeDeliveries > 0 ? ` (${courier.activeDeliveries} em andamento)` : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <p className="text-sm">
                          Entregador: <strong>{order.delivery?.courierName ?? "—"}</strong>
                        </p>
                      )}
                      {failingId === order.id ? (
                        <NotDeliveredForm busy={busyId === order.id} onCancel={() => setFailingId(null)} onConfirm={(reason) => void move(order, "READY", reason)} />
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {order.allowedTransitions.includes("OUT_FOR_DELIVERY") ? (
                            <Button className="min-h-10 flex-1 px-3 text-sm" loading={busyId === order.id} onClick={() => void move(order, "OUT_FOR_DELIVERY")}>
                              Saiu para entrega
                            </Button>
                          ) : null}
                          {order.status === "OUT_FOR_DELIVERY" && order.allowedTransitions.includes("DELIVERED") ? (
                            <Button className="min-h-10 flex-1 px-3 text-sm" loading={busyId === order.id} onClick={() => void move(order, "DELIVERED")}>
                              Entregue
                            </Button>
                          ) : null}
                          {order.status === "OUT_FOR_DELIVERY" && order.allowedTransitions.includes("READY") ? (
                            <Button variant="ghost" className="min-h-10 px-3 text-sm" disabled={busyId === order.id} onClick={() => setFailingId(order.id)}>
                              Não entregue
                            </Button>
                          ) : null}
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
