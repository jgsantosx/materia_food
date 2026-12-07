import type { Metadata } from "next";

import { PanelError, StorePanelShell } from "../panel-shell";
import { loadStoreMembership, loadStoreTimezone } from "../store-access";

import { OrdersBoard } from "./orders-board";

export const metadata: Metadata = { title: "Pedidos" };
export const dynamic = "force-dynamic";

/** Operação de pedidos da loja: quadro por etapa, atualizado automaticamente. */
export default async function OrdersPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const access = await loadStoreMembership(storeId, "pedidos", "orders.read");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership, store } = access;
  const timeZone = await loadStoreTimezone(storeId);
  return (
    <StorePanelShell storeId={storeId} storeName={store.name} tenantName={membership.tenant.name} section="pedidos" permissions={membership.permissions} wide>
      <OrdersBoard storeId={storeId} storeSlug={store.slug} timeZone={timeZone} />
    </StorePanelShell>
  );
}
