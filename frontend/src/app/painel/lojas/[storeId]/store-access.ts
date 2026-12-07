import "server-only";

import { notFound, redirect } from "next/navigation";

import { fetchAsUser, fetchMe } from "@/lib/api/session";
import type { StoreDetails } from "@/lib/api/types";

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
