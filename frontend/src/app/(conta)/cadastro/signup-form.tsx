"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";

export function SignupForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    setPending(true);
    setError(null);
    setFields({});
    const result = await apiFetch("/api/v1/auth/signup", {
      method: "POST",
      body: { name: String(form.get("name") ?? ""), email },
    });
    setPending(false);
    if (result.ok) {
      setSentTo(email.trim().toLowerCase());
      return;
    }
    setFields(fieldErrors(result.error));
    setError(result.error.code === "VALIDATION_ERROR" ? null : result.error.message);
  }

  if (sentTo) {
    return (
      <Alert tone="success" title="Confira seu e-mail">
        Se <strong>{sentTo}</strong> puder ser cadastrado, você receberá em instantes um link para criar sua senha. O link vale
        por 24 horas. Não chegou? Verifique o spam ou tente novamente em alguns minutos.
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <TextField label="Seu nome" name="name" autoComplete="name" required error={fields.name} />
      <TextField label="E-mail" name="email" type="email" autoComplete="email" inputMode="email" required error={fields.email} />
      <Button type="submit" loading={pending} className="w-full">
        Receber link de cadastro
      </Button>
    </form>
  );
}
