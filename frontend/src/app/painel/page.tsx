import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { BrandMark } from "@/components/brand-mark";
import { StatusBadge, type StatusTone } from "@/components/status-badge";
import { Alert } from "@/components/ui/alert";
import { fetchMe } from "@/lib/api/session";
import type { StoreStatus, TenantStatus } from "@/lib/api/types";

import { LogoutButton } from "./logout-button";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "Painel" };
export const dynamic = "force-dynamic";

const storeStatus: Record<StoreStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Em configuração", tone: "neutral" },
  ACTIVE: { label: "Aberta a pedidos", tone: "success" },
  PAUSED: { label: "Pausada", tone: "warning" },
  DISABLED: { label: "Desativada", tone: "danger" },
};

const tenantStatus: Record<TenantStatus, { label: string; tone: StatusTone } | null> = {
  ACTIVE: null,
  SUSPENDED: { label: "Empresa suspensa", tone: "danger" },
  CANCELED: { label: "Empresa cancelada", tone: "danger" },
};

/**
 * Ponto de entrada após o login. Mostra as empresas/lojas às quais o usuário tem
 * acesso (dados de GET /api/v1/me) ou, se ainda não tiver nenhuma, o cadastro da
 * primeira empresa. Cada ação continua sendo autorizada pelo backend.
 */
export default async function PanelPage() {
  const me = await fetchMe();
  if (!me.ok) {
    if (me.status === 401) redirect("/entrar?next=/painel");
    return (
      <div className="mx-auto max-w-xl px-5 py-10">
        <Alert tone="danger" title="Não foi possível carregar o painel">
          {me.error.message}
        </Alert>
      </div>
    );
  }

  const { user, memberships, platform } = me.data;
  const firstName = user.name.split(" ")[0];

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-8 px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between gap-4">
        <BrandMark />
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-muted-foreground sm:inline">{user.email}</span>
          <LogoutButton />
        </div>
      </header>

      <section>
        <h1 className="text-2xl font-bold tracking-tight">Olá, {firstName}!</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {memberships.length > 0 ? "Escolha a empresa e a loja com que você quer trabalhar." : "Vamos cadastrar o seu negócio."}
        </p>
      </section>

      {platform ? (
        <section className="rounded-card bg-inverse p-5 text-inverse-foreground shadow-card sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-wider opacity-80">{platform.role.name}</p>
          <h2 className="mt-1 text-lg font-bold">Administração da plataforma</h2>
          <p className="mt-1 text-sm opacity-80">
            Empresas, lojas e auditoria da plataforma estão disponíveis na API (/api/v1/platform). O painel SaaS chega na Fase 5.
          </p>
        </section>
      ) : null}

      {memberships.length === 0 && !platform ? (
        <section className="rounded-card bg-surface p-5 shadow-card sm:p-7" aria-labelledby="onboarding-title">
          <h2 id="onboarding-title" className="text-lg font-bold tracking-tight">
            Cadastre sua empresa e a primeira loja
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            A loja começa em configuração: ela só recebe pedidos quando você abrir. Depois é possível adicionar outras unidades.
          </p>
          <div className="mt-6">
            <OnboardingForm />
          </div>
        </section>
      ) : null}

      {memberships.map((membership) => {
        const inactive = tenantStatus[membership.tenant.status];
        return (
          <section key={membership.id} className="rounded-card bg-surface p-5 shadow-card sm:p-7" aria-label={membership.tenant.name}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight">{membership.tenant.name}</h2>
                <p className="text-sm text-muted-foreground">
                  Seu papel: <strong className="text-foreground">{membership.role.name}</strong>
                  {membership.restrictedToStoreId ? " · acesso a uma unidade" : ""}
                </p>
              </div>
              {inactive ? <StatusBadge tone={inactive.tone}>{inactive.label}</StatusBadge> : null}
            </div>
            {inactive ? (
              <div className="mt-4">
                <Alert tone="danger">O acesso a esta empresa está bloqueado. Fale com o suporte da plataforma.</Alert>
              </div>
            ) : (
              <ul className="mt-5 divide-y divide-border">
                {membership.stores.map((store) => (
                  <li key={store.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div>
                      <p className="font-semibold">{store.name}</p>
                      <p className="font-mono text-xs text-muted-foreground">{store.slug}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={storeStatus[store.status].tone}>{storeStatus[store.status].label}</StatusBadge>
                      {membership.permissions.includes("orders.read") ? (
                        <Link
                          href={`/painel/lojas/${store.id}/pedidos`}
                          className="inline-flex min-h-11 items-center rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                        >
                          Pedidos
                        </Link>
                      ) : null}
                      {membership.permissions.includes("store.read") ? (
                        <Link
                          href={`/painel/lojas/${store.id}/cardapio`}
                          className="inline-flex min-h-11 items-center rounded-control border border-border bg-surface px-4 text-sm font-semibold hover:bg-surface-muted"
                        >
                          Cardápio
                        </Link>
                      ) : null}
                      {membership.permissions.includes("store.read") ? (
                        <Link
                          href={`/painel/lojas/${store.id}/entrega`}
                          className="inline-flex min-h-11 items-center rounded-control border border-border bg-surface px-4 text-sm font-semibold hover:bg-surface-muted"
                        >
                          Entrega
                        </Link>
                      ) : null}
                      {store.status === "ACTIVE" || store.status === "PAUSED" ? (
                        <Link
                          href={`/loja/${store.slug}`}
                          target="_blank"
                          className="inline-flex min-h-11 items-center rounded-control px-3 text-sm font-semibold underline"
                        >
                          Ver loja
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <footer className="mt-auto text-center text-xs text-muted-foreground">
        KDS, entregadores, relatórios e pagamento online serão liberados nas próximas fases.
      </footer>
    </div>
  );
}
