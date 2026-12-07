import type { Metadata } from "next";

import { AuthShell, TextLink } from "@/components/auth/auth-shell";

import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Criar conta" };

export default function SignupPage() {
  return (
    <AuthShell
      title="Cadastre seu negócio"
      subtitle="Enviaremos um link para o seu e-mail. Por ele você cria a senha e confirma o endereço."
      footer={
        <>
          Já tem conta? <TextLink href="/entrar">Entrar</TextLink>
        </>
      }
    >
      <SignupForm />
    </AuthShell>
  );
}
