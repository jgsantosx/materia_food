import type { Metadata } from "next";

import { PanelError, StorePanelShell } from "../panel-shell";
import { loadStoreMembership, loadStoreTimezone } from "../store-access";

import { KitchenBoard } from "./kitchen-board";

export const metadata: Metadata = { title: "Cozinha" };
export const dynamic = "force-dynamic";

/** KDS: fila de produção da loja em tempo real. */
export default async function KitchenPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const access = await loadStoreMembership(storeId, "cozinha", "orders.prepare");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership, store } = access;
  const timeZone = await loadStoreTimezone(storeId);
  return (
    <StorePanelShell storeId={storeId} storeName={store.name} tenantName={membership.tenant.name} section="cozinha" permissions={membership.permissions} wide>
      <KitchenBoard storeId={storeId} timeZone={timeZone} />
    </StorePanelShell>
  );
}
