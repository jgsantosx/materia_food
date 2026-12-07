"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { LiveBadge } from "@/components/live-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch } from "@/lib/api/browser";
import type { ApiErrorPayload, OrderListItem, OrderStatus, StaffOrder } from "@/lib/api/types";
import { DELIVERY_STATUS_LABELS, formatDateTime, formatMoney, formatTime, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, startOfTodayIso, whatsappLink } from "@/lib/format";
import { useAlertSound } from "@/lib/store/alert-sound";
import { useStoreEvents } from "@/lib/store/use-store-events";

/**
 * Quadro de pedidos. Lista e transições vêm da API: os botões mostrados são os
 * `allowedTransitions` que o servidor calculou para o membro logado, e cada
 * mudança envia a `version` exibida (se outra pessoa mexeu antes, 409 e recarrega).
 * Atualiza em tempo real (SSE); sem o fluxo, a cada 10 s com a aba visível.
 */

const COLUMNS: Array<{ status: OrderStatus; title: string }> = [
  { status: "PLACED", title: "Novos" },
  { status: "CONFIRMED", title: "Aceitos" },
  { status: "PREPARING", title: "Em preparo" },
  { status: "READY", title: "Prontos" },
  { status: "OUT_FOR_DELIVERY", title: "Em entrega" },
];

/** Recusar, cancelar e "não entregue" (volta da rota para a loja) exigem motivo. */
function needsReason(from: OrderStatus, to: OrderStatus): boolean {
  return to === "REJECTED" || to === "CANCELED" || (from === "OUT_FOR_DELIVERY" && to === "READY");
}

function actionLabel(status: OrderStatus, fulfillment: "DELIVERY" | "PICKUP", from?: OrderStatus): string {
  if (from === "OUT_FOR_DELIVERY" && status === "READY") return "Não entregue";
  switch (status) {
    case "CONFIRMED":
      return "Aceitar";
    case "PREPARING":
      return "Iniciar preparo";
    case "READY":
      return fulfillment === "PICKUP" ? "Pronto para retirada" : "Pronto";
    case "OUT_FOR_DELIVERY":
      return "Saiu para entrega";
    case "DELIVERED":
      return fulfillment === "PICKUP" ? "Retirado" : "Entregue";
    case "REJECTED":
      return "Recusar";
    case "CANCELED":
      return "Cancelar pedido";
    default:
      return ORDER_STATUS_LABELS[status] ?? status;
  }
}

function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

async function sendTransition(storeId: string, orderId: string, status: OrderStatus, version: number, reason?: string) {
  return apiFetch<StaffOrder>(`/api/v1/stores/${storeId}/orders/${orderId}/status`, {
    method: "POST",
    body: { status, expectedVersion: version, ...(reason ? { reason } : {}) },
  });
}

export function OrdersBoard({ storeId, storeSlug, timeZone }: { storeId: string; storeSlug: string; timeZone: string }) {
  const [tab, setTab] = useState<"active" | "finished">("active");
  const [orders, setOrders] = useState<OrderListItem[] | null>(null);
  const [finished, setFinished] = useState<OrderListItem[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const sound = useAlertSound("pedidos");
  const playRef = useRef(sound.play);
  useEffect(() => {
    playRef.current = sound.play;
  });

  const loadActive = useCallback(
    () =>
      apiFetch<OrderListItem[]>(`/api/v1/stores/${storeId}/orders?status=active&sort=createdAt&pageSize=100`).then((result) => {
        if (!result.ok) {
          if (result.status !== 0) setError(result.error);
          return;
        }
        setError(null);
        setOrders(result.data);
        setUpdatedAt(Date.now());
        // Destaca pedidos que chegaram desde a última atualização.
        const ids = new Set(result.data.map((order) => order.id));
        if (known.current) {
          const arrived = [...ids].filter((id) => !known.current?.has(id));
          setFresh(new Set(arrived));
          if (arrived.length > 0) playRef.current();
        }
        known.current = ids;
      }),
    [storeId],
  );

  const loadFinished = useCallback(
    (q: string) => {
      const query = new URLSearchParams({ status: "finished", sort: "-createdAt", pageSize: "100" });
      if (q.trim()) query.set("q", q.trim());
      else query.set("from", startOfTodayIso(timeZone)); // "hoje" no fuso da LOJA
      return apiFetch<OrderListItem[]>(`/api/v1/stores/${storeId}/orders?${query}`).then((result) => {
        if (result.ok) setFinished(result.data);
        else if (result.status !== 0) setError(result.error);
      });
    },
    [storeId, timeZone],
  );

  const live = useStoreEvents(storeId, () => void loadActive());

  useEffect(() => {
    if (tab === "finished") void loadFinished("");
  }, [tab, loadFinished]);

  // Contador de pedidos novos no título da aba.
  const placedCount = orders?.filter((order) => order.status === "PLACED").length ?? 0;
  useEffect(() => {
    const base = "Pedidos · Food Commerce";
    document.title = placedCount > 0 ? `(${placedCount}) ${base}` : base;
  }, [placedCount]);

  async function quickAction(order: OrderListItem, status: OrderStatus) {
    setBusyId(order.id);
    const result = await sendTransition(storeId, order.id, status, order.version);
    setBusyId(null);
    if (!result.ok) setError(result.error);
    await loadActive();
  }

  const now = updatedAt ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="tablist" aria-label="Pedidos">
          <TabButton selected={tab === "active"} onClick={() => setTab("active")}>
            Em andamento{orders ? ` (${orders.length})` : ""}
          </TabButton>
          <TabButton selected={tab === "finished"} onClick={() => setTab("finished")}>
            Finalizados
          </TabButton>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <LiveBadge status={live} />
          {updatedAt ? <span>Atualizado às {formatTime(new Date(updatedAt).toISOString(), timeZone)}</span> : null}
          <button
            type="button"
            role="switch"
            aria-checked={sound.enabled}
            onClick={sound.toggle}
            className={`inline-flex min-h-9 items-center rounded-control px-3 font-semibold ${sound.enabled ? "bg-inverse text-inverse-foreground" : "border border-border bg-surface text-foreground"}`}
          >
            {sound.enabled ? "Som ligado" : "Ligar som"}
          </button>
          <Link href={`/loja/${storeSlug}`} target="_blank" className="font-semibold text-foreground underline">
            Ver loja
          </Link>
        </div>
      </div>

      {error ? (
        <Alert tone="danger" title="Atenção">
          {error.message}
        </Alert>
      ) : null}

      {tab === "active" ? (
        orders === null ? (
          <p className="py-10 text-center text-muted-foreground">Carregando pedidos…</p>
        ) : (
          <div className="flex flex-col gap-3 lg:grid lg:grid-cols-5">
            {orders.length === 0 ? <p className="py-8 text-center text-muted-foreground lg:hidden">Nenhum pedido em andamento.</p> : null}
            {COLUMNS.map((column) => {
              const items = orders.filter((order) => order.status === column.status);
              return (
                <section
                  key={column.status}
                  aria-label={column.title}
                  className={`flex-col gap-2 rounded-card bg-surface-muted p-2 ${items.length === 0 ? "hidden lg:flex" : "flex"}`}
                >
                  <h2 className="flex items-center justify-between px-2 pt-1 text-sm font-bold">
                    {column.title}
                    <span className="rounded-full bg-surface px-2 py-0.5 text-xs">{items.length}</span>
                  </h2>
                  {items.length === 0 ? <p className="px-2 pb-2 text-xs text-muted-foreground">Nenhum pedido.</p> : null}
                  {items.map((order) => {
                    const primary = order.allowedTransitions.find((status) => !needsReason(order.status, status));
                    const noCourier = order.fulfillmentType === "DELIVERY" && order.status === "READY" && !order.delivery?.courierId;
                    const waited = minutesSince(order.createdAt, now);
                    const late = order.estimatedMinutes !== null && waited > order.estimatedMinutes;
                    return (
                      <article
                        key={order.id}
                        className={`flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-card ${fresh.has(order.id) ? "ring-2 ring-primary" : ""}`}
                      >
                        <button type="button" onClick={() => setOpenId(order.id)} className="flex flex-col gap-1 text-left">
                          <span className="flex items-center justify-between gap-2">
                            <span className="font-bold">#{order.number}</span>
                            <span className={`text-xs font-semibold ${late ? "text-danger-text" : "text-muted-foreground"}`}>
                              {formatTime(order.createdAt, timeZone)} · {waited} min
                            </span>
                          </span>
                          <span className="text-sm font-semibold">{order.customerName}</span>
                          <span className="text-xs text-muted-foreground">
                            {order.fulfillmentType === "DELIVERY" ? `Entrega${order.district ? ` · ${order.district}` : ""}` : "Retirada"} · {formatMoney(order.total)}
                          </span>
                          <span className="line-clamp-3 text-xs">
                            {order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")}
                          </span>
                          {order.notes ? <span className="text-xs font-semibold text-warning-text">Obs.: {order.notes}</span> : null}
                          {order.delivery?.courierName ? <span className="text-xs">Entregador: {order.delivery.courierName}</span> : null}
                          {order.delivery?.status === "FAILED" ? <span className="text-xs font-semibold text-danger-text">Não entregue: {order.delivery.failureReason}</span> : null}
                        </button>
                        {noCourier ? (
                          <Link href={`/painel/lojas/${storeId}/entregas`} className="rounded-lg bg-warning-soft px-2 py-1 text-xs font-semibold text-warning-text underline">
                            Sem entregador — atribuir em Entregas
                          </Link>
                        ) : null}
                        {primary ? (
                          <Button className="min-h-10 px-3 text-sm" loading={busyId === order.id} onClick={() => quickAction(order, primary)}>
                            {actionLabel(primary, order.fulfillmentType)}
                          </Button>
                        ) : null}
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )
      ) : (
        <section className="flex flex-col gap-3">
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void loadFinished(search);
            }}
          >
            <TextField className="flex-1" label="Buscar (número ou nome)" value={search} onChange={(event) => setSearch(event.target.value)} />
            <Button type="submit" variant="ghost">
              Buscar
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">{search.trim() ? "Resultado da busca em todos os dias." : "Pedidos finalizados hoje."}</p>
          {finished === null ? (
            <p className="py-6 text-center text-muted-foreground">Carregando…</p>
          ) : finished.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">Nenhum pedido.</p>
          ) : (
            <ul className="divide-y divide-border rounded-card bg-surface shadow-card">
              {finished.map((order) => (
                <li key={order.id}>
                  <button type="button" onClick={() => setOpenId(order.id)} className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-surface-muted">
                    <span>
                      <strong>#{order.number}</strong> · {order.customerName}
                      <span className="block text-xs text-muted-foreground">{formatDateTime(order.createdAt, timeZone)}</span>
                    </span>
                    <span className="flex items-center gap-3 text-sm">
                      <StatusBadge status={order.status} />
                      {formatMoney(order.total)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {openId ? (
        <OrderDetailSheet
          key={openId}
          storeId={storeId}
          orderId={openId}
          timeZone={timeZone}
          onClose={() => setOpenId(null)}
          onChanged={() => {
            void loadActive();
            if (tab === "finished") void loadFinished(search);
          }}
        />
      ) : null}
    </div>
  );
}

function TabButton({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center rounded-control px-4 text-sm font-semibold ${selected ? "bg-inverse text-inverse-foreground" : "bg-surface hover:bg-surface-muted"}`}
    >
      {children}
    </button>
  );
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const tone = status === "DELIVERED" ? "bg-success-soft text-success-text" : status === "CANCELED" || status === "REJECTED" ? "bg-danger-soft text-danger-text" : "bg-surface-muted";
  return <span className={`rounded-control px-2 py-0.5 text-xs font-semibold ${tone}`}>{ORDER_STATUS_LABELS[status] ?? status}</span>;
}

function formatAddress(address: Record<string, string | null>): string[] {
  const line1 = [address.street, address.number].filter(Boolean).join(", ") + (address.complement ? ` — ${address.complement}` : "");
  const line2 = [address.district, address.city, address.state].filter(Boolean).join(" · ") + (address.postalCode ? ` · CEP ${address.postalCode}` : "");
  return [line1, line2, address.reference ? `Referência: ${address.reference}` : ""].filter(Boolean);
}

function OrderDetailSheet({
  storeId,
  orderId,
  timeZone,
  onClose,
  onChanged,
}: {
  storeId: string;
  orderId: string;
  timeZone: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [order, setOrder] = useState<StaffOrder | null>(null);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [pending, setPending] = useState<OrderStatus | null>(null);
  const [reasonFor, setReasonFor] = useState<OrderStatus | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(
    () =>
      apiFetch<StaffOrder>(`/api/v1/stores/${storeId}/orders/${orderId}`).then((result) => {
        if (result.ok) setOrder(result.data);
        else setError(result.error);
      }),
    [storeId, orderId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function apply(status: OrderStatus) {
    if (!order) return;
    const reasonNeeded = needsReason(order.status, status);
    if (reasonNeeded && reasonFor !== status) {
      setReasonFor(status);
      setReason("");
      return;
    }
    setPending(status);
    setError(null);
    const result = await sendTransition(storeId, order.id, status, order.version, reasonNeeded ? reason.trim() : undefined);
    setPending(null);
    if (result.ok) {
      setOrder(result.data);
      setReasonFor(null);
      onChanged();
    } else {
      setError(result.error);
      if (result.error.code === "ORDER_VERSION_CONFLICT" || result.error.code === "INVALID_STATUS_TRANSITION" || result.error.code === "COURIER_REQUIRED") {
        void load();
        onChanged();
      }
    }
  }

  const title = order ? `Pedido #${order.number}` : "Pedido";
  const forward = order ? order.allowedTransitions.filter((status) => !needsReason(order.status, status)) : [];
  const stops = order ? order.allowedTransitions.filter((status) => needsReason(order.status, status)) : [];

  const footer =
    order && order.allowedTransitions.length > 0 ? (
      <div className="flex flex-col gap-2">
        {reasonFor ? (
          <>
            <TextAreaField
              label={
                reasonFor === "REJECTED" ? "Motivo da recusa (o cliente verá)" : reasonFor === "READY" ? "Por que não foi entregue?" : "Motivo do cancelamento (o cliente verá)"
              }
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setReasonFor(null)} disabled={pending !== null}>
                Voltar
              </Button>
              <Button className="flex-1" onClick={() => apply(reasonFor)} loading={pending === reasonFor} disabled={reason.trim().length === 0}>
                Confirmar: {actionLabel(reasonFor, order.fulfillmentType, order.status)}
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-2">
            {forward.map((status) => (
              <Button key={status} className="flex-1" onClick={() => apply(status)} loading={pending === status} disabled={pending !== null}>
                {actionLabel(status, order.fulfillmentType)}
              </Button>
            ))}
            {stops.map((status) => (
              <Button key={status} variant="ghost" onClick={() => apply(status)} disabled={pending !== null}>
                {actionLabel(status, order.fulfillmentType, order.status)}
              </Button>
            ))}
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <Sheet open onClose={onClose} title={title} footer={footer}>
      {error ? (
        <div className="mb-4">
          <Alert tone="danger">{error.message}</Alert>
        </div>
      ) : null}
      {!order ? (
        <p className="py-6 text-center text-muted-foreground">Carregando…</p>
      ) : (
        <div className="flex flex-col gap-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={order.status} />
            <span className="text-muted-foreground">
              {formatDateTime(order.createdAt, timeZone)} · {order.fulfillmentType === "DELIVERY" ? "Entrega" : "Retirada"}
            </span>
          </div>
          {order.cancellationReason ? <Alert tone="info">Motivo: {order.cancellationReason}</Alert> : null}

          <section>
            <h3 className="font-semibold">Cliente</h3>
            <p>{order.customer.name}</p>
            {order.customer.phone ? (
              <p className="flex flex-wrap gap-3">
                <a className="underline" href={`tel:${order.customer.phone}`}>
                  {order.customer.phone}
                </a>
                <a className="font-semibold underline" href={whatsappLink(order.customer.phone, `Olá, ${order.customer.name.split(" ")[0]}! Sobre o seu pedido #${order.number}.`)} target="_blank" rel="noopener noreferrer">
                  WhatsApp
                </a>
              </p>
            ) : null}
          </section>

          {order.delivery ? (
            <section>
              <h3 className="font-semibold">Entrega</h3>
              {order.delivery.address ? (
                formatAddress(order.delivery.address).map((line) => <p key={line}>{line}</p>)
              ) : (
                <p>
                  {order.delivery.district} · {order.delivery.city}
                </p>
              )}
              <p className="text-muted-foreground">
                {[order.delivery.zoneName ? `Zona de entrega: ${order.delivery.zoneName}` : null, order.delivery.distanceKm ? `${order.delivery.distanceKm.replace(".", ",")} km` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="mt-1">
                {DELIVERY_STATUS_LABELS[order.delivery.status] ?? order.delivery.status}
                {order.delivery.courier ? ` · ${order.delivery.courier.name}` : ""}
                {order.delivery.courier?.phone ? (
                  <a className="ml-2 underline" href={`tel:${order.delivery.courier.phone}`}>
                    {order.delivery.courier.phone}
                  </a>
                ) : null}
              </p>
              {order.delivery.failureReason ? <p className="font-semibold text-danger-text">Não entregue: {order.delivery.failureReason}</p> : null}
              {order.status !== "OUT_FOR_DELIVERY" && !order.delivery.courier && order.status !== "DELIVERED" && order.status !== "CANCELED" && order.status !== "REJECTED" ? (
                <Link href={`/painel/lojas/${storeId}/entregas`} className="mt-1 inline-block font-semibold underline">
                  Atribuir entregador em Entregas
                </Link>
              ) : null}
            </section>
          ) : null}

          <section>
            <h3 className="font-semibold">Itens</h3>
            <ul className="divide-y divide-border">
              {order.items.map((item, index) => (
                <li key={`${item.productId}-${index}`} className="flex justify-between gap-3 py-2">
                  <span>
                    <strong>{item.quantity}×</strong> {item.name}
                    {item.options.map((option) => (
                      <span key={option.groupName + option.name} className="block text-muted-foreground">
                        {option.groupName}: {option.quantity > 1 ? `${option.quantity}× ` : ""}
                        {option.name}
                      </span>
                    ))}
                    {item.notes ? <span className="block font-semibold text-warning-text">Obs.: {item.notes}</span> : null}
                  </span>
                  <span className="shrink-0">{formatMoney(item.totalPrice)}</span>
                </li>
              ))}
            </ul>
            {order.notes ? <p className="mt-2 rounded-xl bg-warning-soft px-3 py-2 font-semibold text-warning-text">Observação do pedido: {order.notes}</p> : null}
          </section>

          <section>
            <dl className="flex flex-col gap-1">
              <Line label="Subtotal" value={formatMoney(order.subtotal)} />
              {order.discountTotal !== "0.00" ? <Line label={`Desconto${order.couponCode ? ` (cupom ${order.couponCode})` : ""}`} value={`− ${formatMoney(order.discountTotal)}`} /> : null}
              {order.fulfillmentType === "DELIVERY" ? <Line label="Entrega" value={formatMoney(order.deliveryFee)} /> : null}
              <Line label="Total" value={formatMoney(order.total)} strong />
              <Line
                label="Pagamento"
                value={`${PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod}${order.changeFor ? ` · troco p/ ${formatMoney(order.changeFor)}` : ""}`}
              />
            </dl>
            {order.payments.length > 0 ? (
              <ul className="mt-2 text-xs text-muted-foreground">
                {order.payments.map((payment) => (
                  <li key={payment.id}>
                    Registro de pagamento: {formatMoney(payment.amount)} · {payment.status === "APPROVED" ? "recebido" : payment.status === "CANCELED" ? "cancelado" : "pendente"}
                    {payment.approvedAt ? ` às ${formatTime(payment.approvedAt, timeZone)}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section>
            <h3 className="font-semibold">Histórico</h3>
            <ol className="mt-1 flex flex-col gap-1">
              {order.history.map((entry) => (
                <li key={entry.createdAt + entry.toStatus} className="flex justify-between gap-3">
                  <span>
                    {ORDER_STATUS_LABELS[entry.toStatus] ?? entry.toStatus} · <span className="text-muted-foreground">{entry.actorName}</span>
                    {entry.reason ? <span className="block text-xs text-muted-foreground">{entry.reason}</span> : null}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{formatTime(entry.createdAt, timeZone)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </Sheet>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
