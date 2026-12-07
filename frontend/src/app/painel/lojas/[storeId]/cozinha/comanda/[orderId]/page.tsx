import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { fetchAsUser } from "@/lib/api/session";
import type { StaffOrder } from "@/lib/api/types";
import { formatDateTime, PAYMENT_METHOD_LABELS } from "@/lib/format";

import { PanelError } from "../../../panel-shell";
import { loadStoreMembership, loadStoreTimezone } from "../../../store-access";

import { PrintOnLoad } from "./print-on-load";

export const metadata: Metadata = { title: "Comanda", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Comanda para impressora térmica de 80 mm (impressão do navegador). Mostra só o
 * que a API devolve para quem está logado: para a cozinha, sem telefone nem
 * endereço completo do cliente.
 */
export default async function TicketPage({ params }: { params: Promise<{ storeId: string; orderId: string }> }) {
  const { storeId, orderId } = await params;
  const access = await loadStoreMembership(storeId, "cozinha", "orders.read");
  if (!access.ok) return <PanelError message={access.message} />;
  const [order, timeZone] = await Promise.all([fetchAsUser<StaffOrder>(`/api/v1/stores/${storeId}/orders/${orderId}`), loadStoreTimezone(storeId)]);
  if (!order.ok) return order.status === 404 ? notFound() : <PanelError message={order.error.message} />;
  const data = order.data;
  const address = data.delivery?.address;

  return (
    <div className="ticket mx-auto w-[80mm] bg-white p-3 font-mono text-[13px] leading-snug text-black">
      <style>{`
        @page { size: 80mm auto; margin: 0; }
        @media print { body { background: #fff !important; } .no-print { display: none !important; } }
      `}</style>
      <PrintOnLoad />
      <p className="text-center text-sm font-bold">{access.store.name}</p>
      <p className="mt-1 text-center text-3xl font-bold">#{data.number}</p>
      <p className="text-center">{data.fulfillmentType === "DELIVERY" ? "ENTREGA" : "RETIRADA"}</p>
      <p className="text-center">{formatDateTime(data.createdAt, timeZone)}</p>
      <hr className="my-2 border-dashed border-black" />
      <p className="font-bold">{data.customer.name}</p>
      {data.customer.phone ? <p>{data.customer.phone}</p> : null}
      {address ? (
        <p>
          {[address.street, address.number].filter(Boolean).join(", ")}
          {address.complement ? ` — ${address.complement}` : ""}
          <br />
          {[address.district, address.city].filter(Boolean).join(" · ")}
          {address.reference ? (
            <>
              <br />
              Ref.: {address.reference}
            </>
          ) : null}
        </p>
      ) : data.delivery ? (
        <p>{data.delivery.district}</p>
      ) : null}
      <hr className="my-2 border-dashed border-black" />
      <ul className="flex flex-col gap-1.5">
        {data.items.map((item, index) => (
          <li key={`${item.productId}-${index}`}>
            <span className="text-base font-bold">
              {item.quantity}× {item.name}
            </span>
            {item.options.map((option) => (
              <span key={option.groupName + option.name} className="block pl-3">
                + {option.quantity > 1 ? `${option.quantity}× ` : ""}
                {option.name}
              </span>
            ))}
            {item.notes ? <span className="block pl-3 font-bold">OBS: {item.notes}</span> : null}
          </li>
        ))}
      </ul>
      {data.notes ? (
        <>
          <hr className="my-2 border-dashed border-black" />
          <p className="font-bold">OBS. DO PEDIDO: {data.notes}</p>
        </>
      ) : null}
      <hr className="my-2 border-dashed border-black" />
      <p>Pagamento: {PAYMENT_METHOD_LABELS[data.paymentMethod] ?? data.paymentMethod}</p>
      <button type="button" className="no-print mt-4 w-full rounded border border-black py-2 font-sans text-sm font-semibold" data-print>
        Imprimir de novo
      </button>
    </div>
  );
}
