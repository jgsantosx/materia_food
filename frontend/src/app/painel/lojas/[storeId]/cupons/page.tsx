import type { Metadata } from "next";

import { fetchAsUser } from "@/lib/api/session";
import type { Category, Coupon } from "@/lib/api/types";

import { PanelError, StorePanelShell } from "../panel-shell";
import { loadAllProducts, loadStoreMembership, loadStoreTimezone } from "../store-access";

import { CouponsManager } from "./coupons-manager";

export const metadata: Metadata = { title: "Cupons" };
export const dynamic = "force-dynamic";

/** Cupons de desconto da loja. Todo cálculo e validação acontece no backend. */
export default async function CouponsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const access = await loadStoreMembership(storeId, "cupons", "coupons.manage");
  if (!access.ok) return <PanelError message={access.message} />;
  const { membership, store } = access;

  const [coupons, categories, products, timeZone] = await Promise.all([
    fetchAsUser<Coupon[]>(`/api/v1/stores/${storeId}/coupons`),
    fetchAsUser<Category[]>(`/api/v1/stores/${storeId}/categories`),
    loadAllProducts(storeId),
    loadStoreTimezone(storeId),
  ]);
  for (const result of [coupons, categories, products]) {
    if (!result.ok) return <PanelError message={result.error.message} />;
  }

  return (
    <StorePanelShell storeId={storeId} storeName={store.name} tenantName={membership.tenant.name} section="cupons" permissions={membership.permissions}>
      <CouponsManager
        storeId={storeId}
        timeZone={timeZone}
        coupons={coupons.ok ? coupons.data : []}
        categories={(categories.ok ? categories.data : []).map((category) => ({ id: category.id, name: category.name }))}
        products={(products.ok ? products.data : []).map((product) => ({ id: product.id, name: product.name, categoryId: product.categoryId }))}
      />
    </StorePanelShell>
  );
}
