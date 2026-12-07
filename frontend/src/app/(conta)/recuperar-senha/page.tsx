import type { Metadata } from "next";

import { AuthShell, TextLink } from "@/components/auth/auth-shell";

import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = { title: "Recuperar senha" };

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Recuperar senha"
      subtitle="Informe o e-mail da sua conta. Enviaremos um link para criar uma nova senha."
      footer={
        <>
          Lembrou a senha? <TextLink href="/entrar">Entrar</TextLink>
        </>
      }
    >
      <ForgotPasswordForm />
    </AuthShell>
  );
}
