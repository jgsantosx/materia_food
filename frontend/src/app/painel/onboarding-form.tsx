"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";

/** Sugestão de identificador a partir do nome (a validação definitiva é do backend). */
function suggestSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
}

export function OnboardingForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [storeName, setStoreName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    setFields({});
    const result = await apiFetch("/api/v1/tenants", {
      method: "POST",
      body: { name: String(form.get("name") ?? ""), store: { name: storeName, slug } },
    });
    if (result.ok) {
      router.refresh();
      return;
    }
    setPending(false);
    if (result.error.code === "SLUG_TAKEN") {
      setFields({ "store.slug": result.error.message });
      return;
    }
    setFields(fieldErrors(result.error));
    setError(result.error.code === "VALIDATION_ERROR" ? null : result.error.message);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <TextField label="Nome da empresa" name="name" autoComplete="organization" required placeholder="Ex.: Sabor da Vila" error={fields.name} />
      <TextField
        label="Nome da loja"
        name="storeName"
        required
        placeholder="Ex.: Sabor da Vila — Centro"
        value={storeName}
        onChange={(event) => {
          setStoreName(event.target.value);
          if (!slugEdited) setSlug(suggestSlug(event.target.value));
        }}
        error={fields["store.name"]}
      />
      <TextField
        label="Endereço da loja na internet"
        name="slug"
        required
        autoCapitalize="none"
        spellCheck={false}
        value={slug}
        onChange={(event) => {
          setSlugEdited(true);
          setSlug(event.target.value);
        }}
        hint="Letras minúsculas, números e hífen. É o identificador usado no link da sua loja."
        error={fields["store.slug"]}
      />
      <Button type="submit" loading={pending} className="w-full sm:w-auto sm:self-start">
        Criar empresa
      </Button>
    </form>
  );
}
