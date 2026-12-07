import type { Metadata } from "next";

import { PanelError, StorePanelShell } from "../panel-shell";
import { loadStoreMembership, loadStoreTimezone } from "../store-access";

import { DispatchBoard } from "./dispatch-board";
import { MyDeliveries } from "./my-deliveries";

export const metadata: Metadata = { title: "Entregas" };
export const dynamic = "force-dynamic";

/**
 * Quem gerencia entregas vê o despacho e a equipe; o entregador vê só as entregas
 * dele (a API já filtra pelo vínculo — a tela apenas escolhe a apresentação).
 */
export default async function DeliveriesPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const access = await loadStoreMembership(storeId, "entregas", "orders.dispatch");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership, store } = access;
  const timeZone = await loadStoreTimezone(storeId);
  const manages = membership.permissions.includes("delivery.manage");
  return (
    <StorePanelShell storeId={storeId} storeName={store.name} tenantName={membership.tenant.name} section="entregas" permissions={membership.permissions} wide={manages}>
      {manages ? <DispatchBoard storeId={storeId} timeZone={timeZone} /> : <MyDeliveries storeId={storeId} timeZone={timeZone} />}
    </StorePanelShell>
  );
}
