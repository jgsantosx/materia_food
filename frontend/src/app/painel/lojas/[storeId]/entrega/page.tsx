import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { fetchAsUser } from "@/lib/api/session";
import type { DeliveryZone, StoreSettings } from "@/lib/api/types";

import { PanelError, StorePanelShell } from "../panel-shell";
import { loadStoreMembership } from "../store-access";

import { DeliveryManager } from "./delivery-manager";

export const metadata: Metadata = { title: "Entrega e pedidos" };
export const dynamic = "force-dynamic";

/** Regras de pedido da loja (modalidades, mínimo, pagamento) e zonas de entrega. */
export default async function DeliveryPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const access = await loadStoreMembership(storeId, "entrega", "store.read");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership, store } = access;

  const [settings, zones] = await Promise.all([
    fetchAsUser<StoreSettings>(`/api/v1/stores/${storeId}/settings`),
    fetchAsUser<DeliveryZone[]>(`/api/v1/stores/${storeId}/delivery-zones`),
  ]);
  if (!settings.ok) return settings.status === 404 ? notFound() : <PanelError message={settings.error.message} />;
  if (!zones.ok) return <PanelError message={zones.error.message} />;

  return (
    <StorePanelShell storeId={storeId} storeName={store.name} tenantName={membership.tenant.name} section="entrega" permissions={membership.permissions}>
      <DeliveryManager
        storeId={storeId}
        settings={settings.data}
        zones={zones.data}
        canManageSettings={membership.permissions.includes("store.settings.manage")}
        canManageZones={membership.permissions.includes("delivery.manage")}
      />
    </StorePanelShell>
  );
}
