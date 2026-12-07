import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { fetchAsUser } from "@/lib/api/session";
import type { CustomerDetail } from "@/lib/api/types";
import { formatDateTime, formatMoney, ORDER_STATUS_LABELS, whatsappLink } from "@/lib/format";

import { PanelError, StorePanelShell } from "../../panel-shell";
import { loadStoreMembership, loadStoreTimezone } from "../../store-access";

import { CustomerPrivacy } from "./customer-privacy";

export const metadata: Metadata = { title: "Cliente" };
export const dynamic = "force-dynamic";

export default async function CustomerPage({ params }: { params: Promise<{ storeId: string; customerId: string }> }) {
  const { storeId, customerId } = await params;
  const access = await loadStoreMembership(storeId, "clientes", "customers.read");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership, store } = access;

  const [result, timeZone] = await Promise.all([
    fetchAsUser<CustomerDetail>(`/api/v1/stores/${storeId}/customers/${encodeURIComponent(customerId)}`),
    loadStoreTimezone(storeId),
  ]);
  if (!result.ok) return result.status === 404 || result.status === 400 ? notFound() : <PanelError message={result.error.message} />;
  const customer = result.data;

  return (
    <StorePanelShell storeId={storeId} storeName={store.name} tenantName={membership.tenant.name} section="clientes" permissions={membership.permissions}>
      <Link href={`/painel/lojas/${storeId}/clientes`} className="text-sm font-semibold underline">
        ← Clientes
      </Link>
      <section className="flex flex-col gap-2 rounded-card bg-surface p-5 shadow-card sm:p-7">
        <h2 className="text-xl font-bold tracking-tight">{customer.name}</h2>
        {customer.anonymizedAt ? (
          <p className="w-fit rounded-control bg-surface-muted px-3 py-1 text-xs font-semibold">Dados anonimizados em {formatDateTime(customer.anonymizedAt, timeZone)} (LGPD)</p>
        ) : null}
        {customer.phone ? (
          <p className="flex flex-wrap gap-3 text-sm">
            <a className="underline" href={`tel:${customer.phone}`}>
              {customer.phone}
            </a>
            <a className="font-semibold underline" href={whatsappLink(customer.phone)} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          {customer.ordersCount} pedido{customer.ordersCount === 1 ? "" : "s"} nesta loja · {formatMoney(customer.totalSpent)} · cliente desde {formatDateTime(customer.createdAt, timeZone)}
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-card bg-surface p-5 shadow-card sm:p-7">
        <h2 className="font-bold">Endereços usados</h2>
        {customer.addresses.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum (só retiradas).</p> : null}
        <ul className="divide-y divide-border text-sm">
          {customer.addresses.map((address) => (
            <li key={address.id} className="py-2">
              <p>
                {address.street}, {address.number}
                {address.complement ? ` — ${address.complement}` : ""}
              </p>
              <p className="text-muted-foreground">
                {address.district} · {address.city}/{address.state}
                {address.reference ? ` · Ref.: ${address.reference}` : ""}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2 rounded-card bg-surface p-5 shadow-card sm:p-7">
        <h2 className="font-bold">Últimos pedidos</h2>
        <ul className="divide-y divide-border text-sm">
          {customer.recentOrders.map((order) => (
            <li key={order.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>
                <strong>#{order.number}</strong> · {formatDateTime(order.createdAt, timeZone)} · {order.fulfillmentType === "DELIVERY" ? "Entrega" : "Retirada"}
              </span>
              <span>
                {ORDER_STATUS_LABELS[order.status] ?? order.status} · {formatMoney(order.total)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {membership.permissions.includes("customers.manage") && !customer.anonymizedAt ? <CustomerPrivacy storeId={storeId} customerId={customer.id} /> : null}
    </StorePanelShell>
  );
}
