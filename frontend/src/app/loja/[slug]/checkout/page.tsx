import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { apiRequest } from "@/lib/api/client";
import type { PublicMenu } from "@/lib/api/types";
import { storeThemeStyle } from "@/lib/store/theme";

import { CheckoutFlow } from "./checkout-flow";

export const metadata: Metadata = { title: "Fechar pedido", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Checkout sem conta. A loja (regras de entrega/pagamento) vem do cardápio público; os valores, da API de revisão. */
export default async function CheckoutPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await apiRequest<PublicMenu>(`/api/v1/public/stores/${encodeURIComponent(slug)}/menu`);
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) notFound();
    return (
      <div className="mx-auto max-w-xl px-5 py-10">
        <Alert tone="danger" title="Não foi possível carregar a loja">
          Tente novamente em instantes.
        </Alert>
      </div>
    );
  }
  return (
    <div data-scope="storefront" style={storeThemeStyle(result.data.store.theme)} className="min-h-dvh bg-background">
      <CheckoutFlow store={result.data.store} />
    </div>
  );
}
