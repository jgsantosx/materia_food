import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { CatalogImage } from "@/components/catalog-image";
import { Alert } from "@/components/ui/alert";
import { apiRequest } from "@/lib/api/client";
import type { PublicMenu } from "@/lib/api/types";
import { formatMoney, whatsappLink } from "@/lib/format";
import { scheduleBadge, weeklyLines } from "@/lib/store/schedule";
import { storeThemeStyle } from "@/lib/store/theme";

import { MenuView } from "./menu-view";
import { CartProvider, RecentOrderBanner } from "./storefront-cart";

export const dynamic = "force-dynamic";

/**
 * Cardápio público da loja (sem login). Os dados e a disponibilidade vêm prontos
 * de GET /api/v1/public/stores/{slug}/menu; aqui só se decide a apresentação.
 * Na Fase 7 a mesma página passa a responder no subdomínio/domínio da loja.
 */
const loadMenu = cache((slug: string) => apiRequest<PublicMenu>(`/api/v1/public/stores/${encodeURIComponent(slug)}/menu`));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const result = await loadMenu((await params).slug);
  if (!result.ok) return { title: "Loja não encontrada" };
  const { store } = result.data;
  return {
    title: { absolute: `${store.name} — Cardápio` },
    description: store.description ?? `Cardápio de ${store.name}`,
    openGraph: store.bannerUrl ? { images: [store.bannerUrl] } : undefined,
  };
}

export default async function StorePage({ params }: Props) {
  const result = await loadMenu((await params).slug);
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) notFound();
    return (
      <div className="mx-auto max-w-xl px-5 py-10">
        <Alert tone="danger" title="Não foi possível carregar o cardápio">
          Tente novamente em instantes.
        </Alert>
      </div>
    );
  }

  const { store, categories } = result.data;
  const place = [store.address.district, store.address.city].filter(Boolean).join(", ");
  const hasMinimum = store.minimumOrderAmount !== "0.00";

  return (
    <div data-scope="storefront" style={storeThemeStyle(store.theme)} className="min-h-dvh bg-background pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header>
        <div className="relative aspect-[16/7] max-h-72 w-full overflow-hidden bg-inverse sm:aspect-[16/5]">
          {store.bannerUrl ? (
            <CatalogImage url={store.bannerUrl} thumbnailUrl={store.bannerUrl.replace(/\.webp$/, ".sm.webp")} alt="" sizes="100vw" priority className="size-full" />
          ) : null}
        </div>
        <div className="mx-auto w-full max-w-3xl px-4">
          <div className="relative z-10 -mt-10 flex items-end gap-4">
            <div className="size-20 shrink-0 overflow-hidden rounded-2xl border-4 border-background bg-surface shadow-card">
              {store.logoUrl ? (
                <CatalogImage url={store.logoUrl} thumbnailUrl={store.logoUrl.replace(/\.webp$/, ".sm.webp")} alt={`Logo de ${store.name}`} sizes="80px" priority className="size-full" />
              ) : (
                <span className="grid size-full place-items-center bg-primary text-2xl font-bold text-primary-foreground">{store.name.charAt(0)}</span>
              )}
            </div>
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">{store.name}</h1>
          {store.description ? <p className="mt-1 text-sm text-muted-foreground">{store.description}</p> : null}

          <ul className="mt-3 flex flex-wrap gap-2 text-sm" aria-label="Informações da loja">
            <li
              className={`rounded-control px-3 py-1 font-semibold ${store.isAcceptingOrders ? "bg-success-soft text-success-text" : "bg-warning-soft text-warning-text"}`}
            >
              {scheduleBadge(store.schedule, store.isAcceptingOrders)}
            </li>
            <li className="rounded-control bg-surface px-3 py-1">~{store.defaultPreparationMinutes} min</li>
            {store.acceptsDelivery ? <li className="rounded-control bg-surface px-3 py-1">Entrega</li> : null}
            {store.acceptsPickup ? <li className="rounded-control bg-surface px-3 py-1">Retirada</li> : null}
            {hasMinimum ? <li className="rounded-control bg-surface px-3 py-1">Pedido mínimo {formatMoney(store.minimumOrderAmount)}</li> : null}
          </ul>
          {place ? <p className="mt-2 text-xs text-muted-foreground">{place}</p> : null}
          {!store.isAcceptingOrders && store.closedMessage ? (
            <div className="mt-3">
              <Alert tone="info">{store.closedMessage} Você pode ver o cardápio à vontade.</Alert>
            </div>
          ) : null}
          {store.openingHours.length > 0 ? (
            <details className="mt-3 rounded-card bg-surface px-4 py-2 text-sm shadow-card">
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Horários de funcionamento</summary>
              <dl className="flex flex-col gap-1 pb-2">
                {weeklyLines(store.openingHours).map((line) => (
                  <div key={line.dayOfWeek} className="flex justify-between gap-3">
                    <dt>{line.label}</dt>
                    <dd className={line.text === "Fechado" ? "text-muted-foreground" : ""}>{line.text}</dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : null}
          {store.whatsappNumber ? (
            <a
              href={whatsappLink(store.whatsappNumber, `Olá, ${store.name}!`)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex min-h-11 items-center rounded-control border border-border bg-surface px-4 text-sm font-semibold"
            >
              Falar com a loja no WhatsApp
            </a>
          ) : null}
          <RecentOrderBanner slug={store.slug} />
        </div>
      </header>

      {categories.length === 0 ? (
        <div className="mx-auto mt-10 max-w-3xl px-4">
          <Alert tone="info">O cardápio desta loja ainda está sendo preparado.</Alert>
        </div>
      ) : (
        <CartProvider slug={store.slug} store={store}>
          <MenuView categories={categories} />
        </CartProvider>
      )}
    </div>
  );
}
