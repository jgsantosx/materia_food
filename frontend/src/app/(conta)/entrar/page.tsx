import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthShell, TextLink } from "@/components/auth/auth-shell";
import { safeNextPath } from "@/lib/api/browser";
import { fetchMe } from "@/lib/api/session";

import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  if ((await fetchMe()).ok) redirect(next);

  return (
    <AuthShell
      title="Entrar"
      subtitle="Acesse o painel do seu estabelecimento."
      footer={
        <>
          Ainda não tem conta? <TextLink href="/cadastro">Cadastre seu negócio</TextLink>
        </>
      }
    >
      <LoginForm next={next} />
    </AuthShell>
  );
}
