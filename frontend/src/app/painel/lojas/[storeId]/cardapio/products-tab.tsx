"use client";

import { useState } from "react";

import { CatalogImage } from "@/components/catalog-image";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch } from "@/lib/api/browser";
import type { Category, OptionGroup, Product } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";

import type { CatalogPermissions } from "./catalog-manager";
import { CategoryEditor } from "./category-editor";
import { ProductEditor } from "./product-editor";
import { ErrorBanner, MoveButtons, moveId, SmallButton, useMutation } from "./shared";

/** `created`: resposta da criação, usada até o router.refresh trazer a lista atualizada. */
type ProductEditing = { mode: "create"; categoryId: string } | { mode: "edit"; productId: string; created?: Product } | null;
type CategoryEditing = { mode: "create" } | { mode: "edit"; categoryId: string } | null;

export function ProductsTab({
  storeId,
  categories,
  products,
  optionGroups,
  permissions,
}: {
  storeId: string;
  categories: Category[];
  products: Product[];
  optionGroups: OptionGroup[];
  permissions: CatalogPermissions;
}) {
  const { mutate, pending, error } = useMutation();
  const [editingProduct, setEditingProduct] = useState<ProductEditing>(null);
  const [editingCategory, setEditingCategory] = useState<CategoryEditing>(null);
  const [stockFor, setStockFor] = useState<Product | null>(null);

  const productsByCategory = new Map<string, Product[]>();
  for (const product of products) {
    productsByCategory.set(product.categoryId, [...(productsByCategory.get(product.categoryId) ?? []), product]);
  }
  for (const list of productsByCategory.values()) list.sort((a, b) => a.position - b.position);
  const categoryIds = categories.map((category) => category.id);

  const base = `/api/v1/stores/${storeId}`;

  return (
    <div className="flex flex-col gap-5">
      <ErrorBanner error={error} />

      {permissions.manage ? (
        <div>
          <Button type="button" onClick={() => setEditingCategory({ mode: "create" })}>
            + Nova categoria
          </Button>
        </div>
      ) : null}

      {categories.length === 0 ? (
        <p className="rounded-card bg-surface p-6 text-center text-muted-foreground shadow-card">
          Nenhuma categoria ainda. {permissions.manage ? "Comece criando uma (ex.: Lanches, Bebidas)." : ""}
        </p>
      ) : null}

      {categories.map((category, categoryIndex) => {
        const list = productsByCategory.get(category.id) ?? [];
        const listIds = list.map((product) => product.id);
        return (
          <section key={category.id} aria-labelledby={`cat-${category.id}`} className="rounded-card bg-surface shadow-card">
            <header className="flex flex-wrap items-center gap-3 border-b border-border p-4">
              {category.thumbnailUrl ? (
                <div className="size-12 overflow-hidden rounded-xl bg-surface-muted">
                  <CatalogImage url={category.imageUrl ?? category.thumbnailUrl} thumbnailUrl={category.thumbnailUrl} alt="" sizes="48px" className="size-full" />
                </div>
              ) : null}
              <div className="min-w-0 flex-1">
                <h2 id={`cat-${category.id}`} className="hyphens-auto break-words font-bold">
                  {category.name}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {category.productsCount} {category.productsCount === 1 ? "produto" : "produtos"}
                  {category.isActive ? "" : " · oculta no cardápio"}
                </p>
              </div>
              {permissions.manage ? (
                <div className="flex items-center gap-1">
                  <MoveButtons
                    label={category.name}
                    index={categoryIndex}
                    total={categories.length}
                    disabled={pending}
                    onMove={(delta) => {
                      const order = moveId(categoryIds, categoryIndex, delta);
                      if (order) void mutate(() => apiFetch(`${base}/categories/order`, { method: "PUT", body: { categoryIds: order } }));
                    }}
                  />
                  <SmallButton onClick={() => setEditingCategory({ mode: "edit", categoryId: category.id })}>Editar</SmallButton>
                </div>
              ) : null}
            </header>

            <ul className="divide-y divide-border">
              {list.map((product, index) => {
                const cover = product.images[0];
                return (
                  <li key={product.id} className="flex flex-wrap items-center gap-3 p-4">
                    <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-surface-muted">
                      {cover ? <CatalogImage url={cover.url} thumbnailUrl={cover.thumbnailUrl} alt="" sizes="64px" className="size-full" /> : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{product.name}</p>
                      <p className="text-sm">
                        {product.promotionalPrice ? (
                          <>
                            <strong className="text-success-text">{formatMoney(product.promotionalPrice)}</strong>{" "}
                            <span className="text-muted-foreground line-through">{formatMoney(product.price)}</span>
                          </>
                        ) : (
                          <strong>{formatMoney(product.price)}</strong>
                        )}
                      </p>
                      <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                        {product.isFeatured ? <span>Destaque</span> : null}
                        {product.isBestSeller ? <span>Mais vendido</span> : null}
                        {product.trackStock ? <span className={product.inStock ? "" : "font-semibold text-danger-text"}>Estoque: {product.stockQuantity}</span> : null}
                        {product.optionGroups.length ? <span>{product.optionGroups.length} grupo(s) de adicionais</span> : null}
                      </p>
                    </div>
                    <div className="flex w-full flex-wrap items-center justify-between gap-1 sm:w-auto sm:justify-end">
                      {permissions.availability ? (
                        <Switch
                          checked={product.isAvailable}
                          disabled={pending}
                          label={product.isAvailable ? "Disponível" : "Esgotado"}
                          onChange={(isAvailable) => void mutate(() => apiFetch(`${base}/products/${product.id}/availability`, { method: "PATCH", body: { isAvailable } }))}
                        />
                      ) : null}
                      {permissions.availability && product.trackStock ? <SmallButton onClick={() => setStockFor(product)}>Estoque</SmallButton> : null}
                      {permissions.manage ? (
                        <>
                          <MoveButtons
                            label={product.name}
                            index={index}
                            total={list.length}
                            disabled={pending}
                            onMove={(delta) => {
                              const order = moveId(listIds, index, delta);
                              if (order) {
                                void mutate(() => apiFetch(`${base}/categories/${category.id}/products/order`, { method: "PUT", body: { productIds: order } }));
                              }
                            }}
                          />
                          <SmallButton onClick={() => setEditingProduct({ mode: "edit", productId: product.id })}>Editar</SmallButton>
                        </>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>

            {permissions.manage ? (
              <div className="p-4">
                <SmallButton onClick={() => setEditingProduct({ mode: "create", categoryId: category.id })}>+ Produto em {category.name}</SmallButton>
              </div>
            ) : null}
          </section>
        );
      })}

      {editingCategory ? (
        <CategoryEditor
          storeId={storeId}
          category={editingCategory.mode === "edit" ? categories.find((category) => category.id === editingCategory.categoryId) ?? null : null}
          onClose={() => setEditingCategory(null)}
        />
      ) : null}

      {editingProduct ? (
        <ProductEditor
          key={editingProduct.mode === "edit" ? editingProduct.productId : "novo"}
          storeId={storeId}
          categories={categories}
          optionGroups={optionGroups}
          initialCategoryId={editingProduct.mode === "create" ? editingProduct.categoryId : null}
          product={
            editingProduct.mode === "edit"
              ? products.find((product) => product.id === editingProduct.productId) ?? editingProduct.created ?? null
              : null
          }
          onCreated={(product) => setEditingProduct({ mode: "edit", productId: product.id, created: product })}
          onClose={() => setEditingProduct(null)}
        />
      ) : null}

      {stockFor ? <StockSheet storeId={storeId} product={stockFor} onClose={() => setStockFor(null)} /> : null}
    </div>
  );
}

function StockSheet({ storeId, product, onClose }: { storeId: string; product: Product; onClose: () => void }) {
  const { mutate, pending, error } = useMutation();
  const [quantity, setQuantity] = useState(String(product.stockQuantity ?? 0));

  async function save() {
    const value = Number(quantity);
    const result = await mutate(() =>
      apiFetch(`/api/v1/stores/${storeId}/products/${product.id}/availability`, { method: "PATCH", body: { stockQuantity: Number.isInteger(value) ? value : -1 } }),
    );
    if (result.ok) onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Estoque · ${product.name}`}
      footer={
        <Button type="button" className="w-full" loading={pending} onClick={() => void save()}>
          Salvar estoque
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <ErrorBanner error={error} />
        <TextField label="Quantidade disponível" type="number" inputMode="numeric" min={0} value={quantity} onChange={(event) => setQuantity(event.target.value)} hint="Com 0 o produto aparece como esgotado no cardápio." />
      </div>
    </Sheet>
  );
}
