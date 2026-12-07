"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";

import { Alert } from "@/components/ui/alert";
import { apiFetch, type BrowserApiResult } from "@/lib/api/browser";
import type { ApiErrorPayload } from "@/lib/api/types";

/**
 * Peças comuns do painel de cardápio. Toda alteração vai para a API; depois de
 * uma resposta de sucesso a página é recarregada do servidor (router.refresh),
 * então a tela sempre mostra o estado que o backend confirmou.
 */

export function useMutation() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState<ApiErrorPayload | null>(null);

  async function mutate<T>(request: () => Promise<BrowserApiResult<T>>): Promise<BrowserApiResult<T>> {
    setBusy(true);
    setError(null);
    try {
      const result = await request();
      if (result.ok) startTransition(() => router.refresh());
      else setError(result.error);
      return result;
    } finally {
      setBusy(false);
    }
  }

  return { mutate, pending: busy || refreshing, error, clearError: () => setError(null) };
}

export function ErrorBanner({ error }: { error: ApiErrorPayload | null }) {
  if (!error) return null;
  return (
    <Alert tone="danger" title="Não foi possível concluir">
      {error.message}
    </Alert>
  );
}

/** Nova ordem com o item `index` deslocado em `delta` (lista completa de IDs, como a API exige). */
export function moveId(ids: string[], index: number, delta: -1 | 1): string[] | null {
  const target = index + delta;
  if (target < 0 || target >= ids.length) return null;
  const next = [...ids];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item as string);
  return next;
}

export function MoveButtons({
  label,
  index,
  total,
  disabled,
  onMove,
}: {
  label: string;
  index: number;
  total: number;
  disabled?: boolean;
  onMove: (delta: -1 | 1) => void;
}) {
  return (
    <span className="inline-flex">
      <IconButton label={`Subir ${label}`} disabled={disabled || index === 0} onClick={() => onMove(-1)}>
        ↑
      </IconButton>
      <IconButton label={`Descer ${label}`} disabled={disabled || index === total - 1} onClick={() => onMove(1)}>
        ↓
      </IconButton>
    </span>
  );
}

export function IconButton({
  label,
  children,
  onClick,
  disabled,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-11 place-items-center rounded-full text-lg hover:bg-surface-muted disabled:opacity-30"
    >
      {children}
    </button>
  );
}

export function SmallButton({
  children,
  onClick,
  tone = "default",
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: "default" | "danger" | "primary";
  disabled?: boolean;
}) {
  const tones = {
    default: "border border-border bg-surface hover:bg-surface-muted",
    danger: "border border-border bg-surface text-danger-text hover:bg-danger-soft",
    primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-11 items-center justify-center rounded-control px-4 text-sm font-semibold disabled:opacity-50 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Envio de imagem (multipart, campo "file"). O servidor valida e converte; aqui só um aviso rápido de tamanho. */
export function ImageUpload({
  label,
  path,
  method = "POST",
  disabled,
  onUploaded,
  onError,
}: {
  label: string;
  path: string;
  method?: "POST" | "PUT";
  disabled?: boolean;
  onUploaded?: () => void;
  onError: (message: string | null) => void;
}) {
  const { mutate, pending } = useMutation();

  async function upload(file: File) {
    if (file.size > MAX_IMAGE_BYTES) {
      onError("A imagem precisa ter até 8 MB.");
      return;
    }
    const form = new FormData();
    form.set("file", file);
    const result = await mutate(() => apiFetch(path, { method, form }));
    onError(result.ok ? null : result.error.message);
    if (result.ok) onUploaded?.();
  }

  return (
    <label
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control border border-dashed border-foreground/40 bg-surface px-4 text-sm font-semibold hover:bg-surface-muted ${
        disabled || pending ? "pointer-events-none opacity-50" : ""
      }`}
    >
      {pending ? <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : null}
      {pending ? "Enviando…" : label}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        disabled={disabled || pending}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
    </label>
  );
}
