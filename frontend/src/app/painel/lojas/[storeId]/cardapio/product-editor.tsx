"use client";

import { useState } from "react";

import { CatalogImage } from "@/components/catalog-image";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SelectField, Switch, TextAreaField } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { Category, OptionGroup, Product } from "@/lib/api/types";
import { moneyToInput, normalizeMoneyInput } from "@/lib/format";

import { ErrorBanner, IconButton, ImageUpload, MoveButtons, moveId, SmallButton, useMutation } from "./shared";

/**
 * Cadastro/edição de produto. Preços vão como texto ("29,90" → "29.90"); as
 * regras (promoção < preço, estoque, SKU único) são do backend e os erros voltam
 * por campo. Fotos só depois de criado (precisam do ID do produto).
 */
export function ProductEditor({
  storeId,
  categories,
  optionGroups,
  product,
  initialCategoryId,
  onCreated,
  onClose,
}: {
  storeId: string;
  categories: Category[];
  optionGroups: OptionGroup[];
  product: Product | null;
  initialCategoryId: string | null;
  onCreated: (product: Product) => void;
  onClose: () => void;
}) {
  const { mutate, pending, error } = useMutation();
  const [form, setForm] = useState(() => ({
    categoryId: product?.categoryId ?? initialCategoryId ?? categories[0]?.id ?? "",
    name: product?.name ?? "",
    description: product?.description ?? "",
    price: moneyToInput(product?.price ?? null),
    promotionalPrice: moneyToInput(product?.promotionalPrice ?? null),
    sku: product?.sku ?? "",
    preparationTimeMinutes: product?.preparationTimeMinutes ? String(product.preparationTimeMinutes) : "",
    isAvailable: product?.isAvailable ?? true,
    isFeatured: product?.isFeatured ?? false,
    isBestSeller: product?.isBestSeller ?? false,
    trackStock: product?.trackStock ?? false,
    stockQuantity: product?.stockQuantity !== null && product?.stockQuantity !== undefined ? String(product.stockQuantity) : "",
  }));
  const [groupIds, setGroupIds] = useState<string[]>(product?.optionGroups.map((group) => group.id) ?? []);
  const [imageError, setImageError] = useState<string | null>(null);
  const errors = error ? fieldErrors(error) : {};
  const base = `/api/v1/stores/${storeId}/products`;
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));

  function body() {
    const integer = (value: string) => (value.trim() === "" ? null : Number(value));
    return {
      categoryId: form.categoryId,
      name: form.name,
      description: form.description,
      price: normalizeMoneyInput(form.price),
      promotionalPrice: form.promotionalPrice.trim() ? normalizeMoneyInput(form.promotionalPrice) : null,
      sku: form.sku.trim() || null,
      preparationTimeMinutes: integer(form.preparationTimeMinutes),
      isAvailable: form.isAvailable,
      isFeatured: form.isFeatured,
      isBestSeller: form.isBestSeller,
      trackStock: form.trackStock,
      stockQuantity: form.trackStock ? integer(form.stockQuantity) : null,
    };
  }

  const groupsChanged = JSON.stringify(groupIds) !== JSON.stringify(product?.optionGroups.map((group) => group.id) ?? []);

  async function save() {
    if (product) {
      const result = await mutate(() => apiFetch<Product>(`${base}/${product.id}`, { method: "PATCH", body: body() }));
      if (!result.ok) return;
      if (groupsChanged) {
        const linked = await mutate(() => apiFetch(`${base}/${product.id}/option-groups`, { method: "PUT", body: { optionGroupIds: groupIds } }));
        if (!linked.ok) return;
      }
      onClose();
      return;
    }
    const created = await mutate(() => apiFetch<Product>(base, { method: "POST", body: body() }));
    if (!created.ok) return;
    let saved = created.data;
    if (groupIds.length) {
      const linked = await mutate(() => apiFetch<Product>(`${base}/${saved.id}/option-groups`, { method: "PUT", body: { optionGroupIds: groupIds } }));
      if (linked.ok) saved = linked.data;
    }
    onCreated(saved); // continua editando: agora dá para enviar fotos
  }

  async function remove() {
    if (!product || !window.confirm(`Excluir "${product.name}"? Ele sai do cardápio; pedidos antigos não são afetados.`)) return;
    const result = await mutate(() => apiFetch(`${base}/${product.id}`, { method: "DELETE" }));
    if (result.ok) onClose();
  }

  const imageIds = product?.images.map((image) => image.id) ?? [];
  const selectedGroups = groupIds.map((id) => optionGroups.find((group) => group.id === id)).filter((group): group is OptionGroup => Boolean(group));
  const availableGroups = optionGroups.filter((group) => !groupIds.includes(group.id));

  return (
    <Sheet
      open
      onClose={onClose}
      title={product ? `Editar · ${product.name}` : "Novo produto"}
      footer={
        <Button type="submit" form="product-form" className="w-full" loading={pending}>
          {product ? "Salvar alterações" : "Criar produto"}
        </Button>
      }
    >
      <form
        id="product-form"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {error && error.code !== "VALIDATION_ERROR" ? <ErrorBanner error={error} /> : null}
        {error?.code === "VALIDATION_ERROR" && Object.keys(errors).length === 0 ? <ErrorBanner error={error} /> : null}

        <TextField label="Nome" required maxLength={160} value={form.name} onChange={(event) => set("name", event.target.value)} error={errors.name} />
        <TextAreaField label="Descrição" maxLength={2000} value={form.description} onChange={(event) => set("description", event.target.value)} error={errors.description} />
        <SelectField label="Categoria" value={form.categoryId} onChange={(event) => set("categoryId", event.target.value)} error={errors.categoryId}>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Preço (R$)" required inputMode="decimal" placeholder="29,90" value={form.price} onChange={(event) => set("price", event.target.value)} error={errors.price} />
          <TextField
            label="Preço promocional"
            inputMode="decimal"
            placeholder="opcional"
            value={form.promotionalPrice}
            onChange={(event) => set("promotionalPrice", event.target.value)}
            error={errors.promotionalPrice}
          />
          <TextField label="SKU" placeholder="opcional" maxLength={60} value={form.sku} onChange={(event) => set("sku", event.target.value)} error={errors.sku} />
          <TextField
            label="Preparo (min)"
            type="number"
            inputMode="numeric"
            min={1}
            max={600}
            placeholder="opcional"
            value={form.preparationTimeMinutes}
            onChange={(event) => set("preparationTimeMinutes", event.target.value)}
            error={errors.preparationTimeMinutes}
          />
        </div>

        <div className="flex flex-col gap-1">
          <Switch checked={form.isAvailable} onChange={(value) => set("isAvailable", value)} label="Disponível para venda" />
          <Switch checked={form.isFeatured} onChange={(value) => set("isFeatured", value)} label="Destaque" description="Aparece no topo do cardápio." />
          <Switch checked={form.isBestSeller} onChange={(value) => set("isBestSeller", value)} label="Mais vendido" description="Mostra o selo no card do produto." />
          <Switch checked={form.trackStock} onChange={(value) => set("trackStock", value)} label="Controlar estoque" description="Com estoque zerado, o produto aparece esgotado." />
        </div>
        {form.trackStock ? (
          <TextField
            label="Quantidade em estoque"
            type="number"
            inputMode="numeric"
            min={0}
            required
            value={form.stockQuantity}
            onChange={(event) => set("stockQuantity", event.target.value)}
            error={errors.stockQuantity}
          />
        ) : null}

        <fieldset className="flex flex-col gap-2 border-t border-border pt-4">
          <legend className="text-sm font-semibold">Adicionais</legend>
          {optionGroups.length === 0 ? <p className="text-sm text-muted-foreground">Cadastre grupos na aba “Adicionais” para vinculá-los aqui.</p> : null}
          {selectedGroups.length ? (
            <ol className="flex flex-col divide-y divide-border rounded-xl border border-border">
              {selectedGroups.map((group, index) => (
                <li key={group.id} className="flex items-center gap-2 px-3 py-1">
                  <span className="flex-1 text-sm">
                    {group.name}
                    {group.isRequired ? <span className="text-muted-foreground"> · obrigatório</span> : null}
                  </span>
                  <MoveButtons
                    label={group.name}
                    index={index}
                    total={selectedGroups.length}
                    onMove={(delta) => {
                      const order = moveId(groupIds, index, delta);
                      if (order) setGroupIds(order);
                    }}
                  />
                  <IconButton label={`Remover ${group.name}`} onClick={() => setGroupIds(groupIds.filter((id) => id !== group.id))}>
                    ×
                  </IconButton>
                </li>
              ))}
            </ol>
          ) : null}
          {availableGroups.length ? (
            <SelectField
              label="Adicionar grupo"
              value=""
              onChange={(event) => {
                if (event.target.value) setGroupIds([...groupIds, event.target.value]);
              }}
            >
              <option value="">Escolha um grupo…</option>
              {availableGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </SelectField>
          ) : null}
        </fieldset>

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <p className="text-sm font-semibold">Fotos</p>
          {product ? (
            <>
              {product.images.length ? (
                <ul className="grid grid-cols-3 gap-2">
                  {product.images.map((image, index) => (
                    <li key={image.id} className="relative">
                      <div className="aspect-square overflow-hidden rounded-xl bg-surface-muted">
                        <CatalogImage url={image.url} thumbnailUrl={image.thumbnailUrl} alt={image.altText ?? ""} sizes="160px" className="size-full" />
                      </div>
                      {index === 0 ? <span className="absolute left-1 top-1 rounded-control bg-inverse px-2 py-0.5 text-xs text-inverse-foreground">Capa</span> : null}
                      <div className="mt-1 flex justify-center">
                        {index > 0 ? (
                          <IconButton
                            label="Usar como capa"
                            disabled={pending}
                            onClick={() => {
                              const order = [image.id, ...imageIds.filter((id) => id !== image.id)];
                              void mutate(() => apiFetch(`${base}/${product.id}/images/order`, { method: "PUT", body: { imageIds: order } }));
                            }}
                          >
                            ★
                          </IconButton>
                        ) : null}
                        <IconButton
                          label="Remover foto"
                          disabled={pending}
                          onClick={() => {
                            if (window.confirm("Remover esta foto?")) void mutate(() => apiFetch(`${base}/${product.id}/images/${image.id}`, { method: "DELETE" }));
                          }}
                        >
                          🗑
                        </IconButton>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              {imageError ? <Alert tone="danger">{imageError}</Alert> : null}
              {product.images.length < 10 ? <ImageUpload label="+ Enviar foto" path={`${base}/${product.id}/images`} onError={setImageError} /> : null}
              <p className="text-xs text-muted-foreground">Até 10 fotos (JPEG, PNG ou WebP, até 8 MB). A primeira é a capa.</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Crie o produto para enviar fotos.</p>
          )}
        </div>

        {product ? (
          <div className="border-t border-border pt-4">
            <SmallButton tone="danger" disabled={pending} onClick={() => void remove()}>
              Excluir produto
            </SmallButton>
          </div>
        ) : null}
      </form>
    </Sheet>
  );
}
