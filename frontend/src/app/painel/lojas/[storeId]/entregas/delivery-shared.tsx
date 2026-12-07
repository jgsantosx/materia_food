"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/fields";
import { apiFetch, type BrowserApiResult } from "@/lib/api/browser";
import type { OrderStatus, StaffOrder } from "@/lib/api/types";
import { formatMoney, PAYMENT_METHOD_LABELS } from "@/lib/format";

/** Peças comuns do despacho e da tela do entregador. */

export function sendTransition(storeId: string, order: { id: string; version: number }, status: OrderStatus, reason?: string): Promise<BrowserApiResult<StaffOrder>> {
  return apiFetch<StaffOrder>(`/api/v1/stores/${storeId}/orders/${order.id}/status`, {
    method: "POST",
    body: { status, expectedVersion: order.version, ...(reason ? { reason } : {}) },
  });
}

export function addressLines(address: Record<string, string | null>): string[] {
  const line1 = [address.street, address.number].filter(Boolean).join(", ") + (address.complement ? ` — ${address.complement}` : "");
  const line2 = [address.district, address.city, address.state].filter(Boolean).join(" · ");
  return [line1, line2, address.reference ? `Referência: ${address.reference}` : ""].filter(Boolean);
}

/** Link para abrir o endereço no app de mapas do aparelho (só um link; nenhuma integração). */
export function mapsLink(address: Record<string, string | null>): string {
  const query = [address.street, address.number, address.district, address.city, address.state].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** O que o entregador cobra na porta (pagamento presencial). */
export function collectText(order: Pick<StaffOrder, "paymentMethod" | "paymentStatus" | "total" | "changeFor">): string {
  const method = PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod;
  if (order.paymentStatus === "APPROVED") return `Já pago (${method})`;
  const change = order.changeFor ? ` · levar troco para ${formatMoney(order.changeFor)}` : "";
  return `Cobrar ${formatMoney(order.total)} · ${method}${change}`;
}

/** Motivo obrigatório para "não entregue" (o pedido volta para a loja). */
export function NotDeliveredForm({ busy, onCancel, onConfirm }: { busy: boolean; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const quick = ["Cliente não atendeu", "Endereço não encontrado", "Cliente recusou o pedido"];
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface-muted p-3">
      <div className="flex flex-wrap gap-2">
        {quick.map((text) => (
          <button key={text} type="button" onClick={() => setReason(text)} className="min-h-10 rounded-control border border-border bg-surface px-3 text-xs font-semibold">
            {text}
          </button>
        ))}
      </div>
      <TextAreaField label="Por que não foi entregue?" rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Voltar
        </Button>
        <Button className="flex-1" loading={busy} disabled={reason.trim().length === 0} onClick={() => onConfirm(reason.trim())}>
          Voltar com o pedido para a loja
        </Button>
      </div>
    </div>
  );
}
