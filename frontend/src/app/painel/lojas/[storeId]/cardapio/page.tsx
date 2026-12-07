import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { BrandMark } from "@/components/brand-mark";
import { Alert } from "@/components/ui/alert";
import { fetchAsUser, fetchMe } from "@/lib/api/session";
import type { Category, OptionGroup, Product, StoreDetails } from "@/lib/api/types";

import { CatalogManager } from "./catalog-manager";

export const metadata: Metadata = { title: "Cardápio" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 100;
const MAX_PAGES = 50; // = limite de 5.000 produtos por loja

/** Todos os produtos da loja (a API pagina em até 100 por página). */
async function loadAllProducts(storeId: string) {
  const products: Product[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await fetchAsUser<Product[]>(`/api/v1/stores/${storeId}/products?pageSize=${PAGE_SIZE}&page=${page}`);
    if (!result.ok) return result;
    products.push(...result.data);
    const totalPages = Number(result.meta?.totalPages ?? 1);
    if (page >= totalPages) break;
  }
  return { ok: true as const, data: products };
}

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
    <div className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 px-4 pb-12 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-6">
      <header className="flex items-center justify-between gap-3">
        <BrandMark />
        <Link href="/painel" className="inline-flex min-h-11 items-center rounded-control px-3 text-sm font-semibold hover:bg-surface-muted">
          ← Painel
        </Link>
      </header>
      <div>
        <p className="text-sm text-muted-foreground">{membership.tenant.name}</p>
        <h1 className="text-2xl font-bold tracking-tight">Cardápio · {store.data.name}</h1>
      </div>
      <CatalogManager
        store={store.data}
        categories={categories.ok ? categories.data : []}
        products={products.ok ? products.data : []}
        optionGroups={groups.ok ? groups.data : []}
        permissions={{
          manage: permissions.has("catalog.manage"),
          availability: permissions.has("catalog.availability.update"),
          settings: permissions.has("store.settings.manage"),
        }}
      />
    </div>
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
