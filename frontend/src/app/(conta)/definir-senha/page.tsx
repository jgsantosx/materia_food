import type { Metadata } from "next";

import { AuthShell } from "@/components/auth/auth-shell";

import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "Definir senha", referrer: "no-referrer" };

/**
 * Destino dos links de e-mail (cadastro, convite, recuperação). O token vem no
 * fragmento (#token=...), que o navegador nunca envia ao servidor nem a terceiros.
 */
export default function SetPasswordPage() {
  return (
    <AuthShell title="Definir senha">
      <SetPasswordForm />
    </AuthShell>
  );
}
