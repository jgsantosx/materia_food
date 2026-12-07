"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { TextLink } from "@/components/auth/auth-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { TokenInfo, UserTokenPurpose } from "@/lib/api/types";

const copy: Record<UserTokenPurpose, { intro: string; button: string }> = {
  SIGNUP: { intro: "Crie a senha para ativar sua conta.", button: "Criar senha e entrar" },
  INVITATION: { intro: "Você foi convidado(a) para uma equipe. Crie sua senha para aceitar o convite.", button: "Aceitar convite" },
  PASSWORD_RESET: { intro: "Escolha uma nova senha. Por segurança, todas as sessões abertas serão encerradas.", button: "Salvar nova senha" },
};

type State =
  | { step: "loading" }
  | { step: "invalid"; message: string }
  | { step: "form"; token: string; info: TokenInfo };

function readTokenFromHash(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
  // Remove o token da barra de endereço e do histórico.
  if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  return token;
}

export function SetPasswordForm() {
  const router = useRouter();
  const [state, setState] = useState<State>({ step: "loading" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  // O token é lido (e apagado da URL) uma única vez: o ref sobrevive à remontagem do StrictMode.
  const tokenRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (tokenRef.current === undefined) tokenRef.current = readTokenFromHash();
    const token = tokenRef.current;
    let active = true;
    const check: Promise<State> = token
      ? apiFetch<TokenInfo>("/api/v1/auth/tokens/inspect", { method: "POST", body: { token } }).then((result) =>
          result.ok ? { step: "form", token, info: result.data } : { step: "invalid", message: result.error.message },
        )
      : Promise.resolve({ step: "invalid", message: "Link incompleto. Abra novamente o link recebido por e-mail." });
    void check.then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.step !== "form") return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirmation") ?? "")) {
      setFields({ confirmation: "As senhas não conferem." });
      return;
    }
    setPending(true);
    setError(null);
    setFields({});
    const result = await apiFetch("/api/v1/auth/password/set", { method: "POST", body: { token: state.token, password } });
    if (result.ok) {
      router.replace("/painel");
      router.refresh();
      return;
    }
    setPending(false);
    if (result.error.code === "TOKEN_INVALID") {
      setState({ step: "invalid", message: result.error.message });
      return;
    }
    setFields(fieldErrors(result.error));
    setError(result.error.code === "VALIDATION_ERROR" ? null : result.error.message);
  }

  if (state.step === "loading") {
    return <p className="text-sm text-muted-foreground" role="status">Verificando o link…</p>;
  }

  if (state.step === "invalid") {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="danger">{state.message}</Alert>
        <p className="text-sm text-muted-foreground">
          Precisa de um link novo? <TextLink href="/recuperar-senha">Recuperar senha</TextLink> ou{" "}
          <TextLink href="/cadastro">cadastrar novamente</TextLink>.
        </p>
      </div>
    );
  }

  const text = copy[state.info.purpose];
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Olá, <strong className="text-foreground">{state.info.name}</strong>. {text.intro}
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {/* Campo de usuário oculto: gerenciadores de senha associam a nova senha ao e-mail certo. */}
      <input type="email" name="username" autoComplete="username" value={state.info.email} readOnly hidden />
      <TextField
        label="Nova senha"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={10}
        required
        hint="Mínimo de 10 caracteres. Uma frase longa é mais segura e mais fácil de lembrar."
        error={fields.password}
      />
      <TextField label="Confirme a senha" name="confirmation" type="password" autoComplete="new-password" required error={fields.confirmation} />
      <Button type="submit" loading={pending} className="w-full">
        {text.button}
      </Button>
    </form>
  );
}
