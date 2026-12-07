import type { Metadata } from "next";

import { apiRequest } from "@/lib/api/client";
import type { PublicMenu } from "@/lib/api/types";
import { storeThemeStyle } from "@/lib/store/theme";

import { OrderTracker } from "./order-tracker";

export const metadata: Metadata = { title: "Acompanhar pedido", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/**
 * Acompanhamento sem conta. O token vem no fragmento (#token=...), que o
 * navegador nunca envia ao servidor: não aparece em logs de acesso nem no Referer.
 * O componente cliente lê o token e consulta POST /orders/track. O cardápio
 * público (em cache) só fornece o tema da loja.
 */
export default async function OrderPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const menu = await apiRequest<PublicMenu>(`/api/v1/public/stores/${encodeURIComponent(slug)}/menu`);
  return (
    <div data-scope="storefront" style={menu.ok ? storeThemeStyle(menu.data.store.theme) : undefined} className="min-h-dvh bg-background">
      <OrderTracker slug={slug} />
    </div>
  );
}
