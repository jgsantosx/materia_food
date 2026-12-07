"use client";

import Link from "next/link";
import { useState } from "react";

import { CatalogImage } from "@/components/catalog-image";
import { Alert } from "@/components/ui/alert";
import { apiFetch } from "@/lib/api/browser";
import type { StoreDetails, StoreStatus } from "@/lib/api/types";

import { ErrorBanner, ImageUpload, SmallButton, useMutation } from "../cardapio/shared";

const STATUS_OPTIONS: Array<{ value: Exclude<StoreStatus, "DISABLED">; label: string; description: string }> = [
  { value: "DRAFT", label: "Em configuração", description: "O cardápio não fica visível para clientes." },
  { value: "ACTIVE", label: "Aberta", description: "Cardápio público visível." },
  { value: "PAUSED", label: "Pausada", description: "Cardápio visível, mas sem receber pedidos." },
];

const smallVersion = (url: string) => url.replace(/\.webp$/, ".sm.webp");

/** Situação da loja (rascunho/aberta/pausada), logo e banner. */
export function StoreStatus({ store }: { store: StoreDetails }) {
  const { mutate, pending, error } = useMutation();
  const [imageError, setImageError] = useState<string | null>(null);
  const base = `/api/v1/stores/${store.id}`;
  const isPublic = store.status === "ACTIVE" || store.status === "PAUSED";

  return (
    <div className="flex flex-col gap-5">
      <ErrorBanner error={error} />

      <section className="rounded-card bg-surface p-5 shadow-card" aria-labelledby="situacao">
        <h2 id="situacao" className="font-bold">
          Situação da loja
        </h2>
        {store.status === "DISABLED" ? (
          <div className="mt-3">
            <Alert tone="danger">Loja desativada pela plataforma. Fale com o suporte.</Alert>
          </div>
        ) : (
          <fieldset className="mt-3 grid gap-2 sm:grid-cols-3" disabled={pending}>
            <legend className="sr-only">Situação</legend>
            {STATUS_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`flex min-h-11 cursor-pointer flex-col rounded-xl border p-3 ${store.status === option.value ? "border-foreground bg-surface-muted" : "border-border"}`}
              >
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <input
                    type="radio"
                    name="status"
                    value={option.value}
                    checked={store.status === option.value}
                    onChange={() => void mutate(() => apiFetch(base, { method: "PATCH", body: { status: option.value } }))}
                  />
                  {option.label}
                </span>
                <span className="mt-1 text-xs text-muted-foreground">{option.description}</span>
              </label>
            ))}
          </fieldset>
        )}
        {isPublic ? (
          <p className="mt-4 text-sm">
            Cardápio público:{" "}
            <Link href={`/loja/${store.slug}`} className="font-semibold underline" target="_blank">
              /loja/{store.slug}
            </Link>
          </p>
        ) : null}
      </section>

      <section className="rounded-card bg-surface p-5 shadow-card" aria-labelledby="identidade">
        <h2 id="identidade" className="font-bold">
          Identidade visual
        </h2>
        <p className="text-sm text-muted-foreground">Logo e banner aparecem no topo do cardápio. JPEG, PNG ou WebP até 8 MB.</p>
        {imageError ? (
          <div className="mt-3">
            <Alert tone="danger">{imageError}</Alert>
          </div>
        ) : null}

        <div className="mt-4 grid gap-5 sm:grid-cols-[160px_1fr]">
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Logo</p>
            <div className="size-32 overflow-hidden rounded-2xl bg-surface-muted">
              {store.logoUrl ? <CatalogImage url={store.logoUrl} thumbnailUrl={smallVersion(store.logoUrl)} alt="Logo atual" sizes="128px" className="size-full" /> : null}
            </div>
            <ImageUpload label={store.logoUrl ? "Trocar logo" : "Enviar logo"} path={`${base}/branding/logo`} method="PUT" onError={setImageError} />
            {store.logoUrl ? (
              <SmallButton tone="danger" disabled={pending} onClick={() => void mutate(() => apiFetch(`${base}/branding/logo`, { method: "DELETE" }))}>
                Remover logo
              </SmallButton>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Banner</p>
            <div className="aspect-[16/5] w-full overflow-hidden rounded-2xl bg-surface-muted">
              {store.bannerUrl ? <CatalogImage url={store.bannerUrl} thumbnailUrl={smallVersion(store.bannerUrl)} alt="Banner atual" sizes="(min-width: 640px) 600px, 100vw" className="size-full" /> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <ImageUpload label={store.bannerUrl ? "Trocar banner" : "Enviar banner"} path={`${base}/branding/banner`} method="PUT" onError={setImageError} />
              {store.bannerUrl ? (
                <SmallButton tone="danger" disabled={pending} onClick={() => void mutate(() => apiFetch(`${base}/branding/banner`, { method: "DELETE" }))}>
                  Remover banner
                </SmallButton>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
