"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { ApiErrorPayload, CornerStyle, StoreTheme } from "@/lib/api/types";
import { isHexColor, previewTheme, storeThemeStyle } from "@/lib/store/theme";

/**
 * Tema da loja virtual: cor principal, fundo e cantos. Só cores #RRGGBB (nada de
 * CSS livre); a cor do texto sobre a cor principal é calculada para manter
 * contraste, e um fundo escuro demais é recusado (o texto é grafite).
 * Vale só na loja virtual — o painel mantém a identidade da plataforma.
 */

const CORNERS: Array<{ value: CornerStyle; label: string }> = [
  { value: "rounded", label: "Arredondados" },
  { value: "soft", label: "Suaves" },
  { value: "square", label: "Retos" },
];

function ColorField({
  label,
  value,
  onChange,
  fallback,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  fallback: string;
  error?: string;
}) {
  const id = label.toLowerCase().replace(/\s+/g, "-");
  const valid = isHexColor(value);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label}: seletor`}
          value={valid ? value.toLowerCase() : fallback}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="size-12 shrink-0 cursor-pointer rounded-xl border border-border bg-surface p-1"
        />
        <input
          id={id}
          value={value}
          placeholder="Padrão da plataforma"
          maxLength={7}
          onChange={(event) => onChange(event.target.value.trim().toUpperCase())}
          aria-invalid={error || (value && !valid) ? true : undefined}
          className={`min-h-12 w-full rounded-xl border bg-surface px-4 font-mono text-base uppercase outline-none focus:border-foreground ${error || (value && !valid) ? "border-danger" : "border-border"}`}
        />
        {value ? (
          <button type="button" onClick={() => onChange("")} className="min-h-11 shrink-0 px-2 text-sm font-semibold underline">
            Padrão
          </button>
        ) : null}
      </div>
      {error ? <p className="text-sm text-danger-text">{error}</p> : value && !valid ? <p className="text-sm text-danger-text">Use o formato #RRGGBB.</p> : null}
    </div>
  );
}

export function ThemeEditor({ storeId, storeName, initial }: { storeId: string; storeName: string; initial: StoreTheme }) {
  const [primary, setPrimary] = useState(initial.primaryColor ?? "");
  const [background, setBackground] = useState(initial.backgroundColor ?? "");
  const [corner, setCorner] = useState<CornerStyle>(initial.cornerStyle);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const preview = previewTheme(primary || null, background || null, corner);
  const invalid = (primary !== "" && !isHexColor(primary)) || (background !== "" && !isHexColor(background)) || preview.backgroundTooDark;
  const errors = error ? fieldErrors(error) : {};

  async function save() {
    setBusy(true);
    setError(null);
    setDone(false);
    const result = await apiFetch<StoreTheme>(`/api/v1/stores/${storeId}/theme`, {
      method: "PUT",
      body: { primaryColor: primary || null, backgroundColor: background || null, cornerStyle: corner },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPrimary(result.data.primaryColor ?? "");
    setBackground(result.data.backgroundColor ?? "");
    setCorner(result.data.cornerStyle);
    setDone(true);
  }

  return (
    <section className="rounded-card bg-surface p-5 shadow-card" aria-labelledby="tema">
      <h2 id="tema" className="font-bold">
        Tema da loja virtual
      </h2>
      <p className="text-sm text-muted-foreground">Cores e cantos do seu cardápio online. O texto sobre a cor principal é escolhido automaticamente para ficar legível.</p>

      <div className="mt-4 grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <ColorField label="Cor principal" value={primary} onChange={(value) => (setPrimary(value), setDone(false))} fallback="#f59e0b" error={errors.primaryColor} />
          <ColorField
            label="Cor de fundo"
            value={background}
            onChange={(value) => (setBackground(value), setDone(false))}
            fallback="#fff8ee"
            error={errors.backgroundColor ?? (preview.backgroundTooDark ? "Fundo escuro demais: o texto do cardápio é escuro e ficaria ilegível. Escolha um tom claro." : undefined)}
          />
          <fieldset>
            <legend className="text-sm font-semibold">Cantos</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {CORNERS.map((option) => (
                <label key={option.value} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${corner === option.value ? "border-foreground bg-surface-muted" : "border-border"}`}>
                  <input type="radio" name="corner" value={option.value} checked={corner === option.value} onChange={() => (setCorner(option.value), setDone(false))} />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div aria-label="Prévia do tema" role="img" className="overflow-hidden rounded-xl border border-border">
          <div data-scope="storefront" style={storeThemeStyle(preview)} className="flex flex-col gap-3 bg-background p-4">
            <p className="text-lg font-bold tracking-tight">{storeName}</p>
            <span className="w-fit rounded-control bg-success-soft px-3 py-1 text-xs font-semibold text-success-text">Aberta até 23:00</span>
            <div className="flex items-center justify-between gap-3 rounded-card bg-surface p-3 shadow-card">
              <div>
                <p className="font-semibold">X-Burger da casa</p>
                <p className="text-sm text-muted-foreground">Pão brioche, blend 160 g</p>
                <p className="mt-1 font-semibold">R$ 32,90</p>
              </div>
              <span className="grid size-10 place-items-center rounded-control bg-primary text-xl font-bold text-primary-foreground">+</span>
            </div>
            <span className="inline-flex min-h-12 items-center justify-center rounded-control bg-primary px-6 font-semibold text-primary-foreground">Ver carrinho · R$ 32,90</span>
          </div>
        </div>
      </div>

      {error && Object.keys(errors).length === 0 ? (
        <div className="mt-3">
          <Alert tone="danger">{error.message}</Alert>
        </div>
      ) : null}
      {done ? (
        <div className="mt-3">
          <Alert tone="success">Tema salvo. Já vale na loja virtual.</Alert>
        </div>
      ) : null}
      <div className="mt-4">
        <Button onClick={save} loading={busy} disabled={invalid}>
          Salvar tema
        </Button>
      </div>
    </section>
  );
}
