"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { apiFetch } from "@/lib/api/browser";
import type { ApiErrorPayload, OrderStatus, OrderTracking } from "@/lib/api/types";
import { formatMoney, formatTime, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, whatsappLink } from "@/lib/format";

import { readRecentOrders } from "../storefront-cart";

/**
 * Situação do pedido, atualizada a cada 15 s enquanto ele está em andamento
 * (polling simples; tempo real via SSE fica para a Fase 5). Mostra só o que o
 * token autoriza: sem telefone nem endereço completo.
 */

const POLL_MS = 15_000;
const FINAL: ReadonlySet<OrderStatus> = new Set(["DELIVERED", "CANCELED", "REJECTED"]);

const DELIVERY_STEPS: OrderStatus[] = ["PLACED", "CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const PICKUP_STEPS: OrderStatus[] = ["PLACED", "CONFIRMED", "PREPARING", "READY", "DELIVERED"];
const STATUS_RANK: OrderStatus[] = ["PLACED", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED"];

const STEP_LABELS: Partial<Record<OrderStatus, string>> = {
  PLACED: "Pedido enviado",
  CONFIRMED: "Aceito pela loja",
  PREPARING: "Em preparo",
  READY: "Pronto para retirar",
  OUT_FOR_DELIVERY: "Saiu para entrega",
  DELIVERED: "Entregue",
};

function subscribeHash(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readToken(): string | null {
  const match = /(?:^#|&)token=([A-Za-z0-9_-]{43})(?:&|$)/.exec(window.location.hash);
  return match?.[1] ?? null;
}

export function OrderTracker({ slug }: { slug: string }) {
  const base = `/api/v1/public/stores/${encodeURIComponent(slug)}/orders`;
  // Token do fragmento da URL ou, sem ele, o último pedido feito neste aparelho. undefined = ainda no servidor.
  const token = useSyncExternalStore(
    subscribeHash,
    () => readToken() ?? readRecentOrders(slug)[0]?.token ?? null,
    () => undefined,
  );
  const [order, setOrder] = useState<OrderTracking | null>(null);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const refresh = useCallback(() => {
    if (!token) return Promise.resolve();
    return apiFetch<OrderTracking>(`${base}/track`, { method: "POST", body: { token } }).then((result) => {
      if (result.ok) {
        setOrder(result.data);
        setError(null);
      } else if (result.status !== 0) {
        setError(result.error); // sem conexão: mantém a última situação na tela
      }
    });
  }, [base, token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const active = order !== null && !FINAL.has(order.status);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, refresh]);

  if (token === undefined) return null;

  if (!token || (error && !order)) {
    return (
      <Shell slug={slug}>
        <Alert tone="danger" title="Pedido não encontrado">
          {error?.code === "RATE_LIMITED" ? error.message : "Abra o link recebido ao finalizar o pedido, neste mesmo aparelho."}
        </Alert>
      </Shell>
    );
  }

  if (!order) {
    return (
      <Shell slug={slug}>
        <p className="py-10 text-center text-muted-foreground" role="status">
          Carregando seu pedido…
        </p>
      </Shell>
    );
  }

  const steps = order.fulfillmentType === "DELIVERY" ? DELIVERY_STEPS : PICKUP_STEPS;
  // Só conta como alcançada a etapa que não está à frente do status atual: se a
  // entrega falhou e o pedido voltou para a loja, "Saiu para entrega" desmarca.
  const rank = (status: OrderStatus) => STATUS_RANK.indexOf(status);
  const reached = new Map(order.timeline.filter((entry) => rank(entry.status) <= rank(order.status)).map((entry) => [entry.status, entry.at]));
  const returned = order.fulfillmentType === "DELIVERY" && order.status === "READY" && order.timeline.some((entry) => entry.status === "OUT_FOR_DELIVERY");
  const stopped = order.status === "CANCELED" || order.status === "REJECTED";
  const store = order.store;
  const contact = store.whatsappNumber ?? store.phone;

  return (
    <Shell slug={slug} storeName={store.name}>
      <section className="rounded-card bg-surface p-5 shadow-card">
        <p className="text-sm text-muted-foreground">Pedido #{order.number}</p>
        <h1 className="text-2xl font-bold tracking-tight">{ORDER_STATUS_LABELS[order.status] ?? order.status}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {stopped
            ? order.cancellationReason
              ? `Motivo: ${order.cancellationReason}`
              : "Este pedido não será preparado."
            : order.status === "DELIVERED"
              ? `Obrigado, ${order.customerFirstName}!`
              : order.estimatedMinutes
                ? `Previsão: por volta de ${formatTime(new Date(new Date(order.createdAt).getTime() + order.estimatedMinutes * 60_000).toISOString())} (cerca de ${order.estimatedMinutes} min${order.fulfillmentType === "PICKUP" ? " para ficar pronto" : ""}).`
                : null}
        </p>
        {returned ? (
          <p className="mt-2 rounded-xl bg-warning-soft px-3 py-2 text-sm font-semibold text-warning-text">
            A entrega não foi concluída e o pedido voltou para a loja. Ela vai tentar de novo ou falar com você.
          </p>
        ) : null}
        {active ? <p className="mt-2 text-xs text-muted-foreground">Esta página se atualiza sozinha.</p> : null}

        {!stopped ? (
          <ol className="mt-5 flex flex-col gap-3" aria-label="Andamento do pedido">
            {steps.map((status) => {
              const at = reached.get(status);
              const current = order.status === status;
              return (
                <li key={status} aria-current={current ? "step" : undefined} className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold ${at ? "bg-primary text-primary-foreground" : "bg-surface-muted text-muted-foreground"}`}
                  >
                    {at ? "✓" : ""}
                  </span>
                  <span className={`flex-1 ${current ? "font-semibold" : at ? "" : "text-muted-foreground"}`}>{STEP_LABELS[status]}</span>
                  {at ? <span className="text-sm text-muted-foreground">{formatTime(at)}</span> : null}
                </li>
              );
            })}
          </ol>
        ) : null}
      </section>

      {order.fulfillmentType === "PICKUP" && !stopped ? (
        <section className="rounded-card bg-surface p-5 text-sm shadow-card">
          <h2 className="font-semibold">Retirada</h2>
          <p>{[store.address.street, store.address.number, store.address.complement].filter(Boolean).join(", ")}</p>
          <p className="text-muted-foreground">{[store.address.district, store.address.city].filter(Boolean).join(" · ")}</p>
          {store.pickupInstructions ? <p className="mt-2">{store.pickupInstructions}</p> : null}
        </section>
      ) : null}

      <section className="rounded-card bg-surface p-5 shadow-card">
        <h2 className="font-semibold">Resumo</h2>
        <ul className="mt-2 divide-y divide-border text-sm">
          {order.items.map((item, index) => (
            <li key={`${item.productId}-${index}`} className="flex justify-between gap-3 py-2">
              <span>
                <strong>{item.quantity}×</strong> {item.name}
                {item.options.length > 0 ? <span className="block text-muted-foreground">{item.options.map((option) => `${option.quantity > 1 ? `${option.quantity}× ` : ""}${option.name}`).join(", ")}</span> : null}
                {item.notes ? <span className="block text-muted-foreground">Obs.: {item.notes}</span> : null}
              </span>
              <span className="shrink-0">{formatMoney(item.totalPrice)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-2 flex flex-col gap-1 border-t border-border pt-3 text-sm">
          <Row label="Subtotal" value={formatMoney(order.subtotal)} />
          {order.discountTotal !== "0.00" ? <Row label={`Desconto${order.couponCode ? ` · ${order.couponCode}` : ""}`} value={`− ${formatMoney(order.discountTotal)}`} /> : null}
          {order.fulfillmentType === "DELIVERY" ? <Row label="Entrega" value={order.deliveryFee === "0.00" ? "Grátis" : formatMoney(order.deliveryFee)} /> : null}
          <Row label="Total" value={formatMoney(order.total)} strong />
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          Pagamento: {PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod}
          {order.changeFor ? ` · troco para ${formatMoney(order.changeFor)}` : ""}
          {order.deliveryArea ? ` · entrega em ${order.deliveryArea.district}` : ""}
        </p>
      </section>

      <div className="flex flex-col gap-2">
        {contact ? (
          <a
            href={whatsappLink(contact, `Olá! Sobre o meu pedido #${order.number}.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 items-center justify-center rounded-control border border-border bg-surface px-6 font-semibold"
          >
            Falar com a loja no WhatsApp
          </a>
        ) : null}
        {order.canCancel ? (
          <Button variant="ghost" onClick={() => setCancelOpen(true)}>
            Cancelar pedido
          </Button>
        ) : null}
      </div>

      {cancelOpen ? (
        <CancelSheet
          onClose={() => setCancelOpen(false)}
          onConfirm={async (reason) => {
            const result = await apiFetch<OrderTracking>(`${base}/cancel`, { method: "POST", body: { token, ...(reason ? { reason } : {}) } });
            if (!result.ok) return result.error.message;
            setOrder(result.data);
            setCancelOpen(false);
            return null;
          }}
        />
      ) : null}
    </Shell>
  );
}

function Shell({ slug, storeName, children }: { slug: string; storeName?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between gap-3">
        <Link href={`/loja/${slug}`} className="inline-flex min-h-11 items-center rounded-control px-2 text-sm font-semibold hover:bg-surface-muted">
          ← Cardápio
        </Link>
        {storeName ? <p className="truncate text-sm font-semibold">{storeName}</p> : null}
      </header>
      {children}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function CancelSheet({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason: string) => Promise<string | null> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Cancelar pedido"
      footer={
        <Button
          className="w-full"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(await onConfirm(reason.trim()));
            setBusy(false);
          }}
        >
          Confirmar cancelamento
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">Só é possível cancelar enquanto a loja ainda não aceitou o pedido.</p>
        <TextAreaField label="Motivo (opcional)" maxLength={500} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </Sheet>
  );
}
