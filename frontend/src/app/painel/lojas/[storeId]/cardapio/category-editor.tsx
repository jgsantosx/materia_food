"use client";

import { useState } from "react";

import { CatalogImage } from "@/components/catalog-image";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch, TextAreaField } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { Category } from "@/lib/api/types";

import { ErrorBanner, ImageUpload, SmallButton, useMutation } from "./shared";

export function CategoryEditor({ storeId, category, onClose }: { storeId: string; category: Category | null; onClose: () => void }) {
  const { mutate, pending, error } = useMutation();
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const [imageError, setImageError] = useState<string | null>(null);
  const errors = error ? fieldErrors(error) : {};
  const base = `/api/v1/stores/${storeId}/categories`;

  async function save() {
    const body = { name, description, isActive };
    const result = await mutate(() => (category ? apiFetch(`${base}/${category.id}`, { method: "PATCH", body }) : apiFetch(base, { method: "POST", body })));
    if (result.ok) onClose();
  }

  async function remove() {
    if (!category || !window.confirm(`Excluir a categoria "${category.name}"?`)) return;
    const result = await mutate(() => apiFetch(`${base}/${category.id}`, { method: "DELETE" }));
    if (result.ok) onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={category ? "Editar categoria" : "Nova categoria"}
      footer={
        <Button type="submit" form="category-form" className="w-full" loading={pending}>
          {category ? "Salvar alterações" : "Criar categoria"}
        </Button>
      }
    >
      <form
        id="category-form"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {error && error.code !== "VALIDATION_ERROR" ? <ErrorBanner error={error} /> : null}
        <TextField label="Nome" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} error={errors.name} />
        <TextAreaField label="Descrição (opcional)" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} error={errors.description} />
        <Switch checked={isActive} onChange={setIsActive} label="Visível no cardápio" description="Desative para esconder a categoria sem excluir." />

        {category ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <p className="text-sm font-semibold">Imagem da categoria</p>
            {category.imageUrl ? (
              <div className="aspect-[16/9] w-full overflow-hidden rounded-xl bg-surface-muted">
                <CatalogImage url={category.imageUrl} thumbnailUrl={category.thumbnailUrl} alt="" sizes="(min-width: 640px) 520px, 100vw" className="size-full" />
              </div>
            ) : null}
            {imageError ? <Alert tone="danger">{imageError}</Alert> : null}
            <div className="flex flex-wrap gap-2">
              <ImageUpload label={category.imageUrl ? "Trocar imagem" : "Enviar imagem"} path={`${base}/${category.id}/image`} method="PUT" onError={setImageError} />
              {category.imageUrl ? (
                <SmallButton tone="danger" disabled={pending} onClick={() => void mutate(() => apiFetch(`${base}/${category.id}/image`, { method: "DELETE" }))}>
                  Remover imagem
                </SmallButton>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">JPEG, PNG ou WebP até 8 MB. A imagem é convertida e otimizada automaticamente.</p>
          </div>
        ) : null}

        {category ? (
          <div className="border-t border-border pt-4">
            <SmallButton tone="danger" disabled={pending} onClick={() => void remove()}>
              Excluir categoria
            </SmallButton>
            <p className="mt-2 text-xs text-muted-foreground">Só é possível excluir categorias sem produtos.</p>
          </div>
        ) : null}
      </form>
    </Sheet>
  );
}
