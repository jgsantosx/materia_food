import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { StatusBadge, type StatusTone } from "@/components/status-badge";
import { apiRequest } from "@/lib/api/client";
import type { DependencyStatus, ReadinessReport } from "@/lib/api/types";
import { brandPalette } from "@/styles/brand";

/**
 * Página de status da plataforma (Fase 1). Consome a API real
 * (GET /api/v1/health/ready). A loja virtual, os painéis e o KDS chegam
 * nas próximas fases.
 */
export const dynamic = "force-dynamic";

const overall: Record<ReadinessReport["status"], { label: string; tone: StatusTone }> = {
  ok: { label: "Operacional", tone: "success" },
  degraded: { label: "Operação parcial", tone: "warning" },
  unavailable: { label: "Indisponível", tone: "danger" },
};

const dependency: Record<DependencyStatus, { label: string; tone: StatusTone }> = {
  up: { label: "Online", tone: "success" },
  down: { label: "Fora do ar", tone: "danger" },
  disabled: { label: "Não configurado", tone: "neutral" },
};

function formatTime(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeStyle: "medium", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}

export default async function StatusPage() {
  const result = await apiRequest<ReadinessReport>("/api/v1/health/ready", { timeoutMs: 3_000 });
  const report = result.ok ? result.data : null;

  const services: Array<{ name: string; description: string; status: DependencyStatus; latencyMs?: number }> = report
    ? [
        { name: "API", description: "Backend REST /api/v1", status: "up" },
        { name: "Banco de dados", description: "PostgreSQL", ...report.checks.database },
        { name: "Cache e filas", description: "Redis (opcional)", ...report.checks.redis },
      ]
    : [{ name: "API", description: "Backend REST /api/v1", status: "down" }];

  const summary = report ? overall[report.status] : { label: "API inacessível", tone: "danger" as const };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-8 px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between">
        <BrandMark />
        <Link
          href="/entrar"
          className="inline-flex min-h-10 items-center rounded-control bg-inverse px-5 text-sm font-semibold text-inverse-foreground hover:opacity-90"
        >
          Entrar
        </Link>
      </header>

      <section aria-labelledby="status-title" className="rounded-card bg-surface p-5 shadow-card sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 id="status-title" className="text-2xl font-bold tracking-tight">
              Status da plataforma
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {report ? `Verificado às ${formatTime(report.timestamp)}` : result.ok ? "" : result.error.message}
            </p>
          </div>
          <StatusBadge tone={summary.tone}>{summary.label}</StatusBadge>
        </div>

        <ul className="mt-6 divide-y divide-border">
          {services.map((service) => {
            const state = dependency[service.status];
            return (
              <li key={service.name} className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="font-semibold">{service.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {service.description}
                    {service.latencyMs !== undefined ? ` · ${service.latencyMs} ms` : ""}
                  </p>
                </div>
                <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
              </li>
            );
          })}
        </ul>

        <Link
          href="/"
          prefetch={false}
          className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-control bg-primary px-6 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary-hover sm:w-auto"
        >
          Verificar novamente
        </Link>
      </section>

      <section aria-labelledby="brand-title">
        <h2 id="brand-title" className="text-lg font-bold tracking-tight">
          Identidade visual
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Tokens institucionais centralizados em <code className="font-mono text-foreground">src/styles/tokens.css</code>.
        </p>
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {brandPalette.map((color) => (
            <li key={color.token} className="overflow-hidden rounded-card border border-border bg-surface">
              <span aria-hidden="true" className="block h-16 border-b border-border" style={{ background: `var(${color.token})` }} />
              <div className="p-3">
                <p className="text-sm font-semibold">{color.name}</p>
                <p className="font-mono text-xs text-muted-foreground">{color.hex}</p>
                <p className="mt-1 text-xs text-muted-foreground">{color.usage}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <footer className="mt-auto text-center text-xs text-muted-foreground">
        Loja virtual, painel do estabelecimento, painel SaaS e KDS serão entregues nas próximas fases.
      </footer>
    </div>
  );
}
