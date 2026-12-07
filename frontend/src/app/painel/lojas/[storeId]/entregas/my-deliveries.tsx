"use client";

import { useCallback, useState } from "react";

import { LiveBadge } from "@/components/live-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/browser";
import type { ApiErrorPayload, OrderListItem, OrderStatus, StaffOrder } from "@/lib/api/types";
import { DELIVERY_STATUS_LABELS, formatTime, whatsappLink } from "@/lib/format";
import { useStoreEvents } from "@/lib/store/use-store-events";

import { addressLines, collectText, mapsLink, NotDeliveredForm, sendTransition } from "./delivery-shared";

/**
 * Tela do entregador (celular). A API só devolve os pedidos atribuídos a ele —
 * com endereço e telefone para a entrega. Sair, entregar ou voltar com o pedido.
 */

const MAX_DETAILS = 20;

export function MyDeliveries({ storeId, timeZone }: { storeId: string; timeZone: string }) {
  const [orders, setOrders] = useState<StaffOrder[] | null>(null);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failingId, setFailingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const list = await apiFetch<OrderListItem[]>(`/api/v1/stores/${storeId}/orders?status=active&sort=createdAt&pageSize=50`);
    if (!list.ok) {
      if (list.status !== 0) setError(list.error);
      return;
    }
    const mine = list.data.filter((order) => order.fulfillmentType === "DELIVERY").slice(0, MAX_DETAILS);
    const details = await Promise.all(mine.map((order) => apiFetch<StaffOrder>(`/api/v1/stores/${storeId}/orders/${order.id}`)));
    setOrders(details.flatMap((result) => (result.ok ? [result.data] : [])));
    setError(null);
  }, [storeId]);

  const live = useStoreEvents(storeId, () => void load());

  async function move(order: StaffOrder, status: OrderStatus, reason?: string) {
    setBusyId(order.id);
    const result = await sendTransition(storeId, order, status, reason);
    setBusyId(null);
    if (!result.ok) setError(result.error);
    else setFailingId(null);
    await load();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Minhas entregas</h2>
        <LiveBadge status={live} />
      </div>
      {error ? <Alert tone="danger">{error.message}</Alert> : null}
      {orders === null ? (
        <p className="py-10 text-center text-muted-foreground">Carregando…</p>
      ) : orders.length === 0 ? (
        <Alert tone="info">Nenhuma entrega atribuída a você agora. Quando a loja atribuir um pedido, ele aparece aqui.</Alert>
      ) : (
        <ul className="flex flex-col gap-3">
          {orders.map((order) => {
            const address = order.delivery?.address ?? null;
            const out = order.status === "OUT_FOR_DELIVERY";
            const canLeave = order.allowedTransitions.includes("OUT_FOR_DELIVERY");
            const canDeliver = order.allowedTransitions.includes("DELIVERED");
            const canFail = out && order.allowedTransitions.includes("READY");
            return (
              <li key={order.id} className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <span>
                    <span className="text-2xl font-bold">#{order.number}</span>
                    <span className="block text-sm text-muted-foreground">
                      {out ? "Em rota" : order.status === "READY" ? "Pronto para retirar na loja" : "Em preparo na loja"}
                      {order.delivery?.assignedAt ? ` · atribuído às ${formatTime(order.delivery.assignedAt, timeZone)}` : ""}
                    </span>
                  </span>
                  <span className="rounded-control bg-surface-muted px-3 py-1 text-xs font-semibold">{order.delivery ? DELIVERY_STATUS_LABELS[order.delivery.status] : ""}</span>
                </div>

                <div>
                  <p className="font-semibold">{order.customer.name}</p>
                  {address ? addressLines(address).map((line) => <p key={line} className="text-sm">{line}</p>) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {address ? (
                      <a href={mapsLink(address)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-control border border-border px-4 text-sm font-semibold">
                        Abrir no mapa
                      </a>
                    ) : null}
                    {order.customer.phone ? (
                      <>
                        <a href={`tel:${order.customer.phone}`} className="inline-flex min-h-11 items-center rounded-control border border-border px-4 text-sm font-semibold">
                          Ligar
                        </a>
                        <a
                          href={whatsappLink(order.customer.phone, `Olá, ${order.customer.name.split(" ")[0]}! Sou o entregador do pedido #${order.number}.`)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center rounded-control border border-border px-4 text-sm font-semibold"
                        >
                          WhatsApp
                        </a>
                      </>
                    ) : null}
                  </div>
                </div>

                <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm font-semibold text-warning-text">{collectText(order)}</p>
                {order.notes ? <p className="text-sm">Obs.: {order.notes}</p> : null}

                {failingId === order.id ? (
                  <NotDeliveredForm busy={busyId === order.id} onCancel={() => setFailingId(null)} onConfirm={(reason) => void move(order, "READY", reason)} />
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {canLeave ? (
                      <Button className="flex-1" loading={busyId === order.id} onClick={() => void move(order, "OUT_FOR_DELIVERY")}>
                        Saí para entrega
                      </Button>
                    ) : null}
                    {canDeliver ? (
                      <Button className="flex-1" loading={busyId === order.id} onClick={() => void move(order, "DELIVERED")}>
                        Entregue
                      </Button>
                    ) : null}
                    {canFail ? (
                      <Button variant="ghost" disabled={busyId === order.id} onClick={() => setFailingId(order.id)}>
                        Não entregue
                      </Button>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
