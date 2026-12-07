"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { CatalogImage } from "@/components/catalog-image";
import { Sheet } from "@/components/ui/sheet";
import type { PublicCategory, PublicOptionGroup, PublicProduct } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";

/**
 * Navegação do cardápio: categorias em faixa horizontal fixa (destaca a seção
 * visível), cards de produto e detalhes em painel inferior. Somente leitura —
 * o carrinho e o checkout chegam na Fase 4.
 */
export function MenuView({ categories }: { categories: PublicCategory[] }) {
  const [activeId, setActiveId] = useState(categories[0]?.id ?? "");
  const [selected, setSelected] = useState<PublicProduct | null>(null);
  const chipsRef = useRef<HTMLUListElement>(null);

  const featured = useMemo(
    () => categories.flatMap((category) => category.products).filter((product) => product.isFeatured && product.isAvailable),
    [categories],
  );

  // Destaca a categoria cuja seção está no topo da tela.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const id = visible[0]?.target.getAttribute("data-category");
        if (id) setActiveId(id);
      },
      { rootMargin: "-120px 0px -60% 0px" },
    );
    for (const section of document.querySelectorAll("[data-category]")) observer.observe(section);
    return () => observer.disconnect();
  }, [categories]);

  // Mantém o chip ativo visível rolando SÓ a faixa horizontal (scrollIntoView também rolaria a página).
  useEffect(() => {
    const list = chipsRef.current;
    const chip = list?.querySelector<HTMLElement>(`[data-chip="${activeId}"]`);
    if (!list || !chip) return;
    const left = chip.offsetLeft - (list.clientWidth - chip.offsetWidth) / 2;
    list.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [activeId]);

  return (
    <>
      <nav
        aria-label="Categorias do cardápio"
        className="sticky top-0 z-10 mt-5 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
      >
        <ul ref={chipsRef} className="relative mx-auto flex max-w-3xl snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
          {categories.map((category) => (
            <li key={category.id} className="snap-start">
              <a
                href={`#categoria-${category.id}`}
                data-chip={category.id}
                aria-current={activeId === category.id ? "true" : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-control px-4 text-sm font-semibold transition-colors ${
                  activeId === category.id ? "bg-inverse text-inverse-foreground" : "bg-surface text-foreground"
                }`}
              >
                {category.name}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 pt-5">
        {featured.length > 0 ? (
          <section aria-labelledby="destaques">
            <h2 id="destaques" className="text-lg font-bold tracking-tight">
              Destaques
            </h2>
            <ul className="-mx-4 mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
              {featured.map((product, index) => (
                <li key={product.id} className="w-60 shrink-0 snap-start">
                  <button
                    type="button"
                    onClick={() => setSelected(product)}
                    className="flex w-full flex-col overflow-hidden rounded-card bg-surface text-left shadow-card"
                  >
                    <div className="aspect-[4/3] w-full bg-surface-muted">
                      {product.images[0] ? (
                        <CatalogImage
                          url={product.images[0].url}
                          thumbnailUrl={product.images[0].thumbnailUrl}
                          alt={product.images[0].altText ?? product.name}
                          sizes="240px"
                          priority={index < 2}
                          className="size-full"
                        />
                      ) : null}
                    </div>
                    <div className="p-3">
                      <p className="line-clamp-1 font-semibold">{product.name}</p>
                      <Price product={product} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {categories.map((category, categoryIndex) => (
          <section
            key={category.id}
            id={`categoria-${category.id}`}
            data-category={category.id}
            aria-labelledby={`titulo-${category.id}`}
            className="scroll-mt-20"
          >
            <h2 id={`titulo-${category.id}`} className="text-lg font-bold tracking-tight">
              {category.name}
            </h2>
            {category.description ? <p className="text-sm text-muted-foreground">{category.description}</p> : null}
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {category.products.map((product, index) => (
                <li key={product.id}>
                  <ProductCard product={product} priority={categoryIndex === 0 && index < 2 && featured.length === 0} onOpen={() => setSelected(product)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>

      <Sheet open={selected !== null} onClose={() => setSelected(null)} title={selected?.name ?? "Produto"}>
        {selected ? <ProductDetails product={selected} /> : null}
      </Sheet>
    </>
  );
}

function Price({ product }: { product: PublicProduct }) {
  if (product.promotionalPrice) {
    return (
      <p className="mt-1 flex flex-wrap items-baseline gap-2">
        <span className="font-bold text-success-text">{formatMoney(product.promotionalPrice)}</span>
        <span className="text-sm text-muted-foreground line-through">
          <span className="sr-only">De </span>
          {formatMoney(product.price)}
        </span>
      </p>
    );
  }
  return <p className="mt-1 font-bold">{formatMoney(product.price)}</p>;
}

function ProductCard({ product, priority, onOpen }: { product: PublicProduct; priority: boolean; onOpen: () => void }) {
  const cover = product.images[0];
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex min-h-32 w-full items-stretch gap-3 rounded-card bg-surface p-3 text-left shadow-card ${product.isAvailable ? "" : "opacity-60"}`}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap gap-1.5">
          {product.isBestSeller ? <span className="rounded-control bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-text">Mais vendido</span> : null}
          {!product.isAvailable ? <span className="rounded-control bg-surface-muted px-2 py-0.5 text-xs font-semibold">Esgotado</span> : null}
        </div>
        <p className="mt-1 font-semibold leading-snug">{product.name}</p>
        {product.description ? <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{product.description}</p> : null}
        <div className="mt-auto pt-1">
          <Price product={product} />
        </div>
      </div>
      {cover ? (
        <div className="size-28 shrink-0 overflow-hidden rounded-xl bg-surface-muted">
          <CatalogImage url={cover.url} thumbnailUrl={cover.thumbnailUrl} alt={cover.altText ?? product.name} sizes="112px" priority={priority} className="size-full" />
        </div>
      ) : null}
    </button>
  );
}

function selectionRule(group: PublicOptionGroup): string {
  if (group.minSelections === 0) return group.maxSelections === 1 ? "Opcional · até 1" : `Opcional · até ${group.maxSelections}`;
  if (group.minSelections === group.maxSelections) return `Obrigatório · escolha ${group.minSelections}`;
  return `Obrigatório · de ${group.minSelections} a ${group.maxSelections}`;
}

function ProductDetails({ product }: { product: PublicProduct }) {
  return (
    <div className="flex flex-col gap-5">
      {product.images.length > 0 ? (
        <ul className="-mx-5 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]" aria-label="Fotos">
          {product.images.map((image, index) => (
            <li key={image.url} className="aspect-[4/3] w-full shrink-0 snap-center bg-surface-muted">
              <CatalogImage url={image.url} thumbnailUrl={image.thumbnailUrl} alt={image.altText ?? product.name} sizes="(min-width: 640px) 576px, 100vw" priority={index === 0} className="size-full" />
            </li>
          ))}
        </ul>
      ) : null}

      <div>
        {!product.isAvailable ? <p className="mb-2 rounded-xl bg-surface-muted px-3 py-2 text-sm font-semibold">Indisponível no momento</p> : null}
        {product.description ? <p className="text-muted-foreground">{product.description}</p> : null}
        <div className="mt-2 flex items-center justify-between gap-3">
          <Price product={product} />
          {product.preparationTimeMinutes ? <span className="text-sm text-muted-foreground">Preparo ~{product.preparationTimeMinutes} min</span> : null}
        </div>
      </div>

      {product.optionGroups.map((group) => (
        <section key={group.id} aria-labelledby={`grupo-${group.id}`} className="rounded-xl border border-border">
          <header className="flex items-center justify-between gap-3 rounded-t-xl bg-surface-muted px-4 py-3">
            <div>
              <h3 id={`grupo-${group.id}`} className="font-semibold">
                {group.name}
              </h3>
              {group.description ? <p className="text-xs text-muted-foreground">{group.description}</p> : null}
            </div>
            <span className={`shrink-0 rounded-control px-2.5 py-1 text-xs font-semibold ${group.isRequired ? "bg-inverse text-inverse-foreground" : "bg-surface"}`}>
              {selectionRule(group)}
            </span>
          </header>
          <ul className="divide-y divide-border">
            {group.options.map((option) => (
              <li key={option.id} className={`flex items-center justify-between gap-3 px-4 py-3 ${option.isAvailable ? "" : "opacity-60"}`}>
                <div>
                  <p className="text-sm font-medium">{option.name}</p>
                  {option.description ? <p className="text-xs text-muted-foreground">{option.description}</p> : null}
                </div>
                <span className="shrink-0 text-sm">
                  {!option.isAvailable ? "Esgotado" : option.additionalPrice === "0.00" ? "Sem custo" : `+ ${formatMoney(option.additionalPrice)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
