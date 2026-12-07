"use client";

import { useState } from "react";

import type { Category, OptionGroup, Product, StoreDetails } from "@/lib/api/types";

import { OptionGroupsTab } from "./option-groups-tab";
import { ProductsTab } from "./products-tab";
import { StoreTab } from "./store-tab";

export interface CatalogPermissions {
  /** catalog.manage — criar/editar/excluir/reordenar. */
  manage: boolean;
  /** catalog.availability.update — esgotar/reativar e estoque. */
  availability: boolean;
  /** store.settings.manage — status, logo e banner da loja. */
  settings: boolean;
}

type Tab = "produtos" | "adicionais" | "loja";

export function CatalogManager(props: {
  store: StoreDetails;
  categories: Category[];
  products: Product[];
  optionGroups: OptionGroup[];
  permissions: CatalogPermissions;
}) {
  const [tab, setTab] = useState<Tab>("produtos");
  const tabs: Array<{ id: Tab; label: string; visible: boolean }> = [
    { id: "produtos", label: "Produtos", visible: true },
    { id: "adicionais", label: "Adicionais", visible: true },
    { id: "loja", label: "Loja", visible: props.permissions.settings },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="Seções do cardápio" className="flex gap-2 overflow-x-auto">
        {tabs
          .filter((item) => item.visible)
          .map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`aba-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls={`painel-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`min-h-11 rounded-control px-5 text-sm font-semibold ${tab === item.id ? "bg-inverse text-inverse-foreground" : "bg-surface"}`}
            >
              {item.label}
            </button>
          ))}
      </div>

      <div role="tabpanel" id={`painel-${tab}`} aria-labelledby={`aba-${tab}`}>
        {tab === "produtos" ? (
          <ProductsTab storeId={props.store.id} categories={props.categories} products={props.products} optionGroups={props.optionGroups} permissions={props.permissions} />
        ) : null}
        {tab === "adicionais" ? <OptionGroupsTab storeId={props.store.id} groups={props.optionGroups} permissions={props.permissions} /> : null}
        {tab === "loja" && props.permissions.settings ? <StoreTab store={props.store} /> : null}
      </div>
    </div>
  );
}
