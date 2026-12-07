"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";

export function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    setFields({});
    const result = await apiFetch("/api/v1/auth/password/forgot", {
      method: "POST",
      body: { email: String(form.get("email") ?? "") },
    });
    setPending(false);
    if (result.ok) {
      setSent(true);
      return;
    }
    setFields(fieldErrors(result.error));
    setError(result.error.code === "VALIDATION_ERROR" ? null : result.error.message);
  }

  if (sent) {
    return (
      <Alert tone="success" title="Pedido recebido">
        Se houver uma conta com esse e-mail, enviaremos um link para redefinir a senha. Ele vale por 1 hora e só pode ser usado uma
        vez.
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <TextField label="E-mail" name="email" type="email" autoComplete="email" inputMode="email" required error={fields.email} />
      <Button type="submit" loading={pending} className="w-full">
        Enviar link
      </Button>
    </form>
  );
}
