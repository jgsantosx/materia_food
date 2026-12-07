"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    setFields({});
    const result = await apiFetch("/api/v1/auth/login", {
      method: "POST",
      body: { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") },
    });
    if (result.ok) {
      router.replace(next);
      router.refresh();
      return;
    }
    setPending(false);
    setFields(fieldErrors(result.error));
    setError(result.error.code === "VALIDATION_ERROR" ? null : result.error.message);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <TextField label="E-mail" name="email" type="email" autoComplete="email" inputMode="email" required error={fields.email} />
      <TextField label="Senha" name="password" type="password" autoComplete="current-password" required error={fields.password} />
      <Link href="/recuperar-senha" className="self-end text-sm font-semibold text-muted-foreground hover:text-foreground">
        Esqueci minha senha
      </Link>
      <Button type="submit" loading={pending} className="w-full">
        Entrar
      </Button>
    </form>
  );
}
