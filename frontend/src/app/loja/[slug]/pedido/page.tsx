import type { Metadata } from "next";

import { OrderTracker } from "./order-tracker";

export const metadata: Metadata = { title: "Acompanhar pedido", robots: { index: false }, referrer: "no-referrer" };

/**
 * Acompanhamento sem conta. O token vem no fragmento (#token=...), que o
 * navegador nunca envia ao servidor: não aparece em logs de acesso nem no Referer.
 * O componente cliente lê o token e consulta POST /orders/track.
 */
export default async function OrderPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <div data-scope="storefront" className="min-h-dvh bg-background">
      <OrderTracker slug={slug} />
    </div>
  );
}
