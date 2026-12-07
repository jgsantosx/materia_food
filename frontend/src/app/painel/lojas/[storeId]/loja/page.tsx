import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { fetchAsUser } from "@/lib/api/session";
import type { OpeningHours, StoreDetails, StoreTheme } from "@/lib/api/types";

import { PanelError, StorePanelShell } from "../panel-shell";
import { loadStoreMembership } from "../store-access";

import { HoursEditor } from "./hours-editor";
import { StoreProfileForm } from "./store-profile";
import { StoreStatus } from "./store-status";
import { ThemeEditor } from "./theme-editor";

export const metadata: Metadata = { title: "Loja" };
export const dynamic = "force-dynamic";

/** Dados da loja, situação e imagens, tema da loja virtual e horários de funcionamento. */
export default async function StoreSettingsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const access = await loadStoreMembership(storeId, "loja", "store.settings.manage");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership } = access;

  const [store, theme, hours] = await Promise.all([
    fetchAsUser<StoreDetails>(`/api/v1/stores/${storeId}`),
    fetchAsUser<StoreTheme>(`/api/v1/stores/${storeId}/theme`),
    fetchAsUser<OpeningHours>(`/api/v1/stores/${storeId}/opening-hours`),
  ]);
  if (!store.ok) return store.status === 404 ? notFound() : <PanelError message={store.error.message} />;
  if (!theme.ok) return <PanelError message={theme.error.message} />;
  if (!hours.ok) return <PanelError message={hours.error.message} />;

  return (
    <StorePanelShell storeId={storeId} storeName={store.data.name} tenantName={membership.tenant.name} section="loja" permissions={membership.permissions}>
      <div className="flex flex-col gap-5">
        <StoreStatus store={store.data} />
        <HoursEditor storeId={storeId} initial={hours.data} />
        <ThemeEditor storeId={storeId} storeName={store.data.name} initial={theme.data} />
        <StoreProfileForm store={store.data} />
      </div>
    </StorePanelShell>
  );
}
