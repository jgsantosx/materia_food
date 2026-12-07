import Link from "next/link";
import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand-mark";

/** Moldura das telas de conta (entrar, cadastro, senha): mobile-first, um cartão central. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between">
        <Link href="/" aria-label="Food Commerce — início">
          <BrandMark />
        </Link>
      </header>
      <main className="mt-10 flex flex-1 flex-col">
        <section className="rounded-card bg-surface p-6 shadow-card sm:p-8" aria-labelledby="auth-title">
          <h1 id="auth-title" className="text-2xl font-bold tracking-tight">
            {title}
          </h1>
          {subtitle ? <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p> : null}
          <div className="mt-6">{children}</div>
        </section>
        {footer ? <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div> : null}
      </main>
    </div>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:decoration-foreground">
      {children}
    </Link>
  );
}
