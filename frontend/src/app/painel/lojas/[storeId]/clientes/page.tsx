import type { Metadata } from "next";
import Link from "next/link";

import { fetchAsUser } from "@/lib/api/session";
import type { CustomerSummary } from "@/lib/api/types";
import { formatDateTime, formatMoney } from "@/lib/format";

import { PanelError, StorePanelShell } from "../panel-shell";
import { loadStoreMembership, loadStoreTimezone } from "../store-access";

export const metadata: Metadata = { title: "Clientes" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;

/** Clientes que já pediram nesta loja (dados pessoais: exige customers.read). */
export default async function CustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { storeId } = await params;
  const { q = "", page = "1" } = await searchParams;
  const access = await loadStoreMembership(storeId, "clientes", "customers.read");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership, store } = access;

  const pageNumber = Math.max(1, Math.min(10_000, Number.parseInt(page, 10) || 1));
  const query = new URLSearchParams({ page: String(pageNumber), pageSize: String(PAGE_SIZE) });
  if (q.trim()) query.set("q", q.trim().slice(0, 100));
  const [result, timeZone] = await Promise.all([
    fetchAsUser<CustomerSummary[]>(`/api/v1/stores/${storeId}/customers?${query}`),
    loadStoreTimezone(storeId),
  ]);
  if (!result.ok) return <PanelError message={result.error.message} />;
  const totalPages = Number(result.meta?.totalPages ?? 1);
  const total = Number(result.meta?.total ?? result.data.length);
  const pageLink = (target: number) => `?${new URLSearchParams({ ...(q ? { q } : {}), page: String(target) })}`;

  return (
    <StorePanelShell storeId={storeId} storeName={store.name} tenantName={membership.tenant.name} section="clientes" permissions={membership.permissions}>
      <form className="flex items-end gap-2" action="">
        <label className="flex flex-1 flex-col gap-1.5">
          <span className="text-sm font-semibold">Buscar por nome ou telefone</span>
          <input name="q" defaultValue={q} className="min-h-12 rounded-xl border border-border bg-surface px-4 text-base outline-none focus:border-foreground" />
        </label>
        <button type="submit" className="inline-flex min-h-12 items-center rounded-control border border-border bg-surface px-5 font-semibold hover:bg-surface-muted">
          Buscar
        </button>
      </form>
      <p className="text-sm text-muted-foreground">
        {total} cliente{total === 1 ? "" : "s"}
        {q ? ` para "${q}"` : ""}
      </p>
      {result.data.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{q ? "Nenhum cliente encontrado." : "Os clientes aparecem aqui depois do primeiro pedido."}</p>
      ) : (
        <ul className="divide-y divide-border rounded-card bg-surface shadow-card">
          {result.data.map((customer) => (
            <li key={customer.id}>
              <Link href={`/painel/lojas/${storeId}/clientes/${customer.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-surface-muted">
                <span>
                  <span className="block font-semibold">{customer.name}</span>
                  <span className="block text-sm text-muted-foreground">{customer.anonymizedAt ? "Anonimizado (LGPD)" : (customer.phone ?? "—")}</span>
                </span>
                <span className="text-right text-sm">
                  <span className="block">
                    {customer.ordersCount} pedido{customer.ordersCount === 1 ? "" : "s"} · {formatMoney(customer.totalSpent)}
                  </span>
                  {customer.lastOrderAt ? <span className="block text-xs text-muted-foreground">Último: {formatDateTime(customer.lastOrderAt, timeZone)}</span> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {totalPages > 1 ? (
        <nav aria-label="Páginas" className="flex items-center justify-between gap-3 text-sm">
          {pageNumber > 1 ? <Link className="font-semibold underline" href={pageLink(pageNumber - 1)}>← Anterior</Link> : <span />}
          <span className="text-muted-foreground">
            Página {pageNumber} de {totalPages}
          </span>
          {pageNumber < totalPages ? <Link className="font-semibold underline" href={pageLink(pageNumber + 1)}>Próxima →</Link> : <span />}
        </nav>
      ) : null}
    </StorePanelShell>
  );
}
