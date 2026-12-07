import "server-only";

import { notFound, redirect } from "next/navigation";

import { fetchAsUser, fetchMe } from "@/lib/api/session";
import type { Product, StoreDetails } from "@/lib/api/types";

/**
 * Vínculo do usuário logado com a loja, para decidir o que RENDERIZAR.
 * A autorização de verdade é do backend, conferida em cada chamada.
 */
export async function loadStoreMembership(storeId: string, section: string, permission: string) {
  const me = await fetchMe();
  if (!me.ok) {
    if (me.status === 401) redirect(`/entrar?next=/painel/lojas/${storeId}/${section}`);
    return { ok: false as const, message: me.error.message };
  }
  const membership = me.data.memberships.find((entry) => entry.stores.some((store) => store.id === storeId));
  if (!membership || !membership.permissions.includes(permission)) notFound();
  const store = membership.stores.find((entry) => entry.id === storeId);
  if (!store) notFound();
  return { ok: true as const, membership, store };
}

/** Fuso da loja para exibir horários (o padrão da plataforma se a leitura falhar). */
export async function loadStoreTimezone(storeId: string): Promise<string> {
  const result = await fetchAsUser<StoreDetails>(`/api/v1/stores/${storeId}`);
  return result.ok ? result.data.timezone : "America/Sao_Paulo";
}

const PAGE_SIZE = 100;
const MAX_PAGES = 50; // = limite de 5.000 produtos por loja

/** Todos os produtos da loja (a API pagina em até 100 por página). */
export async function loadAllProducts(storeId: string) {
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
