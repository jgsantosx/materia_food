"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { CatalogImage } from "@/components/catalog-image";
import { Alert } from "@/components/ui/alert";
import { Sheet } from "@/components/ui/sheet";
import { apiFetch, type BrowserApiResult } from "@/lib/api/browser";
import type { Cart, PublicMenu } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";

/**
 * Carrinho da loja virtual. O estado mora no SERVIDOR (sessão de visitante em
 * cookie HttpOnly); aqui só há a cópia da última resposta da API. Preços,
 * disponibilidade e problemas de cada item vêm calculados pelo backend.
 */

type StoreInfo = PublicMenu["store"];

const EMPTY_CART: Cart = { items: [], itemsCount: 0, subtotal: "0.00", isValid: false };

interface CartContextValue {
  slug: string;
  store: StoreInfo;
  cart: Cart;
  busy: boolean;
  notice: string | null;
  open: () => void;
  addItem: (body: { productId: string; quantity: number; options: Array<{ optionId: string; quantity: number }>; notes?: string }) => Promise<BrowserApiResult<Cart>>;
  updateItem: (itemId: string, body: { quantity?: number; notes?: string | null }) => Promise<BrowserApiResult<Cart>>;
  removeItem: (itemId: string) => Promise<BrowserApiResult<Cart>>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function useCart(): CartContextValue {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart fora do CartProvider");
  return value;
}

export function cartPath(slug: string, suffix = ""): string {
  return `/api/v1/public/stores/${encodeURIComponent(slug)}/cart${suffix}`;
}

export function CartProvider({ slug, store, children }: { slug: string; store: StoreInfo; children: ReactNode }) {
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<Cart>(cartPath(slug)).then((result) => {
      if (active && result.ok) setCart(result.data);
    });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  const run = useCallback(async (request: () => Promise<BrowserApiResult<Cart>>) => {
    setBusy(true);
    try {
      const result = await request();
      if (result.ok) setCart(result.data);
      return result;
    } finally {
      setBusy(false);
    }
  }, []);

  const value = useMemo<CartContextValue>(
    () => ({
      slug,
      store,
      cart,
      busy,
      notice,
      open: () => setSheetOpen(true),
      addItem: async (body) => {
        const result = await run(() => apiFetch<Cart>(cartPath(slug, "/items"), { method: "POST", body }));
        if (result.ok) setNotice("Adicionado ao carrinho");
        return result;
      },
      updateItem: (itemId, body) => run(() => apiFetch<Cart>(cartPath(slug, `/items/${itemId}`), { method: "PATCH", body })),
      removeItem: (itemId) => run(() => apiFetch<Cart>(cartPath(slug, `/items/${itemId}`), { method: "DELETE" })),
    }),
    [slug, store, cart, busy, notice, run],
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <CartBar />
      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Seu carrinho" footer={cart.items.length > 0 ? <CartFooter /> : undefined}>
        <CartContents />
      </Sheet>
    </CartContext.Provider>
  );
}

/** Barra fixa no rodapé: carrinho sempre à mão no celular. */
function CartBar() {
  const { cart, notice, open } = useCart();
  if (cart.itemsCount === 0 && !notice) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-3xl flex-col items-stretch gap-2">
        {notice ? (
          <p role="status" className="pointer-events-auto self-center rounded-control bg-success-soft px-4 py-2 text-sm font-semibold text-success-text shadow-card">
            ✓ {notice}
          </p>
        ) : null}
        {cart.itemsCount > 0 ? (
          <button
            type="button"
            onClick={open}
            className="pointer-events-auto flex min-h-14 items-center justify-between gap-3 rounded-control bg-primary px-5 text-base font-semibold text-primary-foreground shadow-card hover:bg-primary-hover"
          >
            <span className="flex items-center gap-2">
              <span className="grid min-w-7 place-items-center rounded-full bg-inverse px-2 py-0.5 text-sm text-inverse-foreground">{cart.itemsCount}</span>
              Ver carrinho
            </span>
            <span>{formatMoney(cart.subtotal)}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

function CartContents() {
  const { cart, busy, updateItem, removeItem } = useCart();
  const [error, setError] = useState<string | null>(null);

  if (cart.items.length === 0) {
    return <p className="py-6 text-center text-muted-foreground">Seu carrinho está vazio.</p>;
  }

  async function change(promise: Promise<BrowserApiResult<Cart>>) {
    const result = await promise;
    setError(result.ok ? null : result.error.message);
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <ul className="divide-y divide-border">
        {cart.items.map((item) => (
          <li key={item.id} className="flex gap-3 py-3">
            {item.thumbnailUrl ? (
              <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-surface-muted">
                <CatalogImage url={item.thumbnailUrl} thumbnailUrl={item.thumbnailUrl} alt="" sizes="64px" className="size-full" />
              </div>
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold leading-snug">{item.productName}</p>
                <p className="shrink-0 font-semibold">{item.totalPrice ? formatMoney(item.totalPrice) : "—"}</p>
              </div>
              {item.options.length > 0 ? (
                <p className="text-sm text-muted-foreground">
                  {item.options.map((option) => `${option.quantity > 1 ? `${option.quantity}× ` : ""}${option.name}`).join(", ")}
                </p>
              ) : null}
              {item.notes ? <p className="text-sm text-muted-foreground">Obs.: {item.notes}</p> : null}
              {item.previousUnitPrice && item.unitPrice ? (
                <p className="mt-1 text-sm font-semibold text-warning-text">
                  Preço atualizado: era {formatMoney(item.previousUnitPrice)}, agora {formatMoney(item.unitPrice)} cada.
                </p>
              ) : null}
              {item.issues.map((issue) => (
                <p key={issue.code + (issue.optionId ?? "")} className="mt-1 text-sm font-semibold text-danger-text">
                  {issue.message}
                </p>
              ))}
              <div className="mt-2 flex items-center gap-2">
                <QuantityStepper
                  value={item.quantity}
                  min={1}
                  max={99}
                  disabled={busy}
                  label={item.productName}
                  onChange={(quantity) => change(updateItem(item.id, { quantity }))}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => change(removeItem(item.id))}
                  className="min-h-10 rounded-control px-3 text-sm font-semibold text-danger-text hover:bg-danger-soft"
                >
                  Remover
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CartFooter() {
  const { cart, store, slug } = useCart();
  const blocked = !store.isAcceptingOrders ? (store.closedMessage ?? "A loja não está aceitando pedidos agora.") : !cart.isValid ? "Remova ou ajuste os itens indisponíveis para continuar." : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-base">
        <span>Subtotal</span>
        <strong>{formatMoney(cart.subtotal)}</strong>
      </div>
      {blocked ? <p className="text-sm font-semibold text-warning-text">{blocked}</p> : null}
      {blocked ? (
        <span className="inline-flex min-h-12 items-center justify-center rounded-control bg-surface-muted px-6 font-semibold text-muted-foreground">Fechar pedido</span>
      ) : (
        <Link
          href={`/loja/${slug}/checkout`}
          className="inline-flex min-h-12 items-center justify-center rounded-control bg-primary px-6 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          Fechar pedido
        </Link>
      )}
    </div>
  );
}

export function QuantityStepper({
  value,
  min,
  max,
  disabled,
  label,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  label: string;
  onChange: (value: number) => void;
}) {
  const button = "grid size-10 place-items-center rounded-full border border-border text-lg font-semibold disabled:opacity-40";
  return (
    <span className="inline-flex items-center gap-2" role="group" aria-label={`Quantidade de ${label}`}>
      <button type="button" className={button} disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label={`Diminuir ${label}`}>
        −
      </button>
      <span className="min-w-6 text-center font-semibold" aria-live="polite">
        {value}
      </span>
      <button type="button" className={button} disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label={`Aumentar ${label}`}>
        +
      </button>
    </span>
  );
}

// -----------------------------------------------------------------------------
// Pedidos recentes neste aparelho (para "Acompanhar pedido")
// -----------------------------------------------------------------------------

export interface RecentOrder {
  token: string;
  number: number;
  placedAt: string;
}

const recentKey = (slug: string) => `fc:pedidos:${slug}`;

export function rememberOrder(slug: string, order: RecentOrder): void {
  try {
    const list = readRecentOrders(slug).filter((entry) => entry.token !== order.token);
    localStorage.setItem(recentKey(slug), JSON.stringify([order, ...list].slice(0, 5)));
  } catch {
    // armazenamento indisponível (modo privado): o link do pedido continua valendo
  }
}

export function readRecentOrders(slug: string): RecentOrder[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(recentKey(slug)) ?? "[]");
    return Array.isArray(parsed) ? (parsed as RecentOrder[]).filter((entry) => typeof entry?.token === "string") : [];
  } catch {
    return [];
  }
}

function subscribeStorage(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** Atalho para o último pedido feito neste aparelho (nas últimas 24 h). */
export function RecentOrderBanner({ slug }: { slug: string }) {
  // Snapshot como string (comparável por valor); null no servidor e sem pedido recente.
  const snapshot = useSyncExternalStore(
    subscribeStorage,
    () => {
      const latest = readRecentOrders(slug)[0];
      return latest && Date.now() - new Date(latest.placedAt).getTime() < 24 * 60 * 60 * 1000 ? `${latest.number}:${latest.token}` : null;
    },
    () => null,
  );
  const [number, token] = snapshot ? snapshot.split(":") : [];
  const order = number && token ? { number, token } : null;
  if (!order) return null;
  return (
    <Link
      href={`/loja/${slug}/pedido#token=${order.token}`}
      className="mt-3 flex min-h-12 items-center justify-between rounded-xl bg-inverse px-4 text-sm font-semibold text-inverse-foreground"
    >
      <span>Acompanhar pedido #{order.number}</span>
      <span aria-hidden="true">→</span>
    </Link>
  );
}
