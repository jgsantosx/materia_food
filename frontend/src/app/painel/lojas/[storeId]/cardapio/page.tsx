import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { fetchAsUser, fetchMe } from "@/lib/api/session";
import type { Category, OptionGroup, StoreDetails } from "@/lib/api/types";

import { StorePanelShell } from "../panel-shell";
import { loadAllProducts } from "../store-access";

import { CatalogManager } from "./catalog-manager";

export const metadata: Metadata = { title: "Cardápio" };
export const dynamic = "force-dynamic";

/**
 * Gestão do cardápio de uma loja. Carrega tudo no servidor com o cookie do
 * usuário; o que cada pessoa pode fazer vem das permissões do vínculo (GET /me)
 * — e o backend confere de novo em cada operação.
 */
export default async function CatalogPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const me = await fetchMe();
  if (!me.ok) {
    if (me.status === 401) redirect(`/entrar?next=/painel/lojas/${storeId}/cardapio`);
    return <PageError message={me.error.message} />;
  }
  const membership = me.data.memberships.find((entry) => entry.stores.some((store) => store.id === storeId));
  if (!membership || !membership.permissions.includes("store.read")) notFound();

  const [store, categories, groups, products] = await Promise.all([
    fetchAsUser<StoreDetails>(`/api/v1/stores/${storeId}`),
    fetchAsUser<Category[]>(`/api/v1/stores/${storeId}/categories`),
    fetchAsUser<OptionGroup[]>(`/api/v1/stores/${storeId}/option-groups`),
    loadAllProducts(storeId),
  ]);
  if (!store.ok) return store.status === 404 ? notFound() : <PageError message={store.error.message} />;
  for (const result of [categories, groups, products]) {
    if (!result.ok) return <PageError message={result.error.message} />;
  }

  const permissions = new Set(membership.permissions);
  return (
    <StorePanelShell storeId={storeId} storeName={store.data.name} tenantName={membership.tenant.name} section="cardapio" permissions={membership.permissions}>
      <CatalogManager
        store={store.data}
        categories={categories.ok ? categories.data : []}
        products={products.ok ? products.data : []}
        optionGroups={groups.ok ? groups.data : []}
        permissions={{
          manage: permissions.has("catalog.manage"),
          availability: permissions.has("catalog.availability.update"),
        }}
      />
    </StorePanelShell>
  );
}

function PageError({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-xl px-5 py-10">
      <Alert tone="danger" title="Não foi possível carregar o cardápio">
        {message}
      </Alert>
    </div>
  );
}
