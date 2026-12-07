import Link from "next/link";
import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand-mark";
import { Alert } from "@/components/ui/alert";

/** Cabeçalho e navegação comuns às páginas de uma loja no painel. */

export type StoreSection = "pedidos" | "cozinha" | "entregas" | "cardapio" | "cupons" | "entrega" | "clientes" | "loja";

/**
 * Seções na ordem da operação. Cada papel vê o que faz no dia a dia (a cozinha
 * cai no KDS, o entregador nas entregas); o backend confere de novo cada chamada.
 */
const SECTIONS: Array<{ key: StoreSection; label: string; permission: string }> = [
  { key: "pedidos", label: "Pedidos", permission: "orders.accept" },
  { key: "cozinha", label: "Cozinha", permission: "orders.prepare" },
  { key: "entregas", label: "Entregas", permission: "orders.dispatch" },
  { key: "cardapio", label: "Cardápio", permission: "catalog.availability.update" },
  { key: "cupons", label: "Cupons", permission: "coupons.manage" },
  { key: "clientes", label: "Clientes", permission: "customers.read" },
  { key: "entrega", label: "Regras e zonas", permission: "delivery.manage" },
  { key: "loja", label: "Loja", permission: "store.settings.manage" },
];

export function storeSections(permissions: readonly string[]) {
  return SECTIONS.filter((item) => permissions.includes(item.permission));
}

export function StorePanelShell({
  storeId,
  storeName,
  tenantName,
  section,
  permissions,
  wide,
  children,
}: {
  storeId: string;
  storeName: string;
  tenantName: string;
  section: StoreSection;
  permissions: readonly string[];
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`mx-auto flex min-h-dvh w-full flex-col gap-5 px-4 pb-12 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-6 ${wide ? "max-w-7xl" : "max-w-4xl"}`}>
      <header className="flex items-center justify-between gap-3">
        <BrandMark />
        <Link href="/painel" className="inline-flex min-h-11 items-center rounded-control px-3 text-sm font-semibold hover:bg-surface-muted">
          ← Painel
        </Link>
      </header>
      <div>
        <p className="text-sm text-muted-foreground">{tenantName}</p>
        <h1 className="text-2xl font-bold tracking-tight">{storeName}</h1>
      </div>
      <nav aria-label="Seções da loja" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <ul className="flex gap-2">
          {storeSections(permissions).map((item) => (
            <li key={item.key}>
              <Link
                href={`/painel/lojas/${storeId}/${item.key}`}
                aria-current={item.key === section ? "page" : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-control px-4 text-sm font-semibold ${
                  item.key === section ? "bg-inverse text-inverse-foreground" : "bg-surface text-foreground hover:bg-surface-muted"
                }`}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {children}
    </div>
  );
}

export function PanelError({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-xl px-5 py-10">
      <Alert tone="danger" title="Não foi possível carregar">
        {message}
      </Alert>
    </div>
  );
}
