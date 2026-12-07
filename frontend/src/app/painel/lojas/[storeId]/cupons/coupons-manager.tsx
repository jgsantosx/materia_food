"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch, TextAreaField } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { ApiErrorPayload, Coupon, CouponState } from "@/lib/api/types";
import { formatDateTime, formatMoney, isoToZonedInput, moneyToInput, normalizeMoneyInput, zonedInputToIso } from "@/lib/format";

import { ErrorBanner, SmallButton, useMutation } from "../cardapio/shared";

/**
 * Cupons: o painel só edita as regras. Se um cupom vale para um carrinho, e
 * quanto desconta, quem decide é o backend na revisão e na criação do pedido —
 * inclusive o limite de usos, travado no banco para não estourar em pedidos
 * simultâneos.
 */

const STATE: Record<CouponState, { label: string; tone: string }> = {
  ACTIVE: { label: "Ativo", tone: "bg-success-soft text-success-text" },
  SCHEDULED: { label: "Agendado", tone: "bg-warning-soft text-warning-text" },
  EXPIRED: { label: "Vencido", tone: "bg-surface-muted text-muted-foreground" },
  EXHAUSTED: { label: "Esgotado", tone: "bg-surface-muted text-muted-foreground" },
  INACTIVE: { label: "Desativado", tone: "bg-surface-muted text-muted-foreground" },
};

type Named = { id: string; name: string };

function percentText(value: string): string {
  return `${value.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1").replace(".", ",")}%`;
}

function summary(coupon: Coupon): string {
  const value =
    coupon.discountType === "PERCENTAGE"
      ? `${percentText(coupon.discountValue)}${coupon.maxDiscountAmount ? ` (máx. ${formatMoney(coupon.maxDiscountAmount)})` : ""}`
      : formatMoney(coupon.discountValue);
  const parts = [`${value} de desconto`];
  if (coupon.scope === "ITEMS") parts.push(`em ${coupon.productIds.length + coupon.categoryIds.length} item(ns) escolhido(s)`);
  if (coupon.minimumOrderAmount) parts.push(`pedido mínimo ${formatMoney(coupon.minimumOrderAmount)}`);
  return parts.join(" · ");
}

export function CouponsManager({
  storeId,
  timeZone,
  coupons,
  categories,
  products,
}: {
  storeId: string;
  timeZone: string;
  coupons: Coupon[];
  categories: Named[];
  products: Array<Named & { categoryId: string }>;
}) {
  const { mutate, pending, error } = useMutation();
  const [editing, setEditing] = useState<Coupon | "new" | null>(null);

  async function remove(coupon: Coupon) {
    const message =
      coupon.usageCount > 0
        ? `Excluir o cupom ${coupon.code}? Ele já foi usado: os pedidos mantêm o registro e o código fica reservado.`
        : `Excluir o cupom ${coupon.code}?`;
    if (!window.confirm(message)) return;
    await mutate(() => apiFetch(`/api/v1/stores/${storeId}/coupons/${coupon.id}`, { method: "DELETE" }));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">O cliente digita o código na revisão do pedido.</p>
        <Button onClick={() => setEditing("new")}>Novo cupom</Button>
      </div>
      <ErrorBanner error={error} />
      {coupons.length === 0 ? (
        <Alert tone="info">Nenhum cupom criado ainda.</Alert>
      ) : (
        <ul className="flex flex-col gap-3">
          {coupons.map((coupon) => (
            <li key={coupon.id} className="flex flex-col gap-2 rounded-card bg-surface p-4 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-lg font-bold tracking-wide">{coupon.code}</span>
                <span className={`rounded-control px-3 py-1 text-xs font-semibold ${STATE[coupon.state].tone}`}>{STATE[coupon.state].label}</span>
              </div>
              {coupon.description ? <p className="text-sm">{coupon.description}</p> : null}
              <p className="text-sm">{summary(coupon)}</p>
              <p className="text-xs text-muted-foreground">
                {coupon.usageCount} uso(s){coupon.usageLimit ? ` de ${coupon.usageLimit}` : ""}
                {coupon.usageLimitPerCustomer ? ` · até ${coupon.usageLimitPerCustomer} por cliente` : ""}
                {coupon.startsAt ? ` · de ${formatDateTime(coupon.startsAt, timeZone)}` : ""}
                {coupon.expiresAt ? ` · até ${formatDateTime(coupon.expiresAt, timeZone)}` : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                <SmallButton onClick={() => setEditing(coupon)}>Editar</SmallButton>
                <SmallButton
                  disabled={pending}
                  onClick={() => void mutate(() => apiFetch(`/api/v1/stores/${storeId}/coupons/${coupon.id}`, { method: "PATCH", body: { isActive: !coupon.isActive } }))}
                >
                  {coupon.isActive ? "Desativar" : "Ativar"}
                </SmallButton>
                <SmallButton tone="danger" disabled={pending} onClick={() => void remove(coupon)}>
                  Excluir
                </SmallButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <CouponSheet
          key={editing === "new" ? "new" : editing.id}
          storeId={storeId}
          timeZone={timeZone}
          coupon={editing === "new" ? null : editing}
          categories={categories}
          products={products}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function CouponSheet({
  storeId,
  timeZone,
  coupon,
  categories,
  products,
  onClose,
}: {
  storeId: string;
  timeZone: string;
  coupon: Coupon | null;
  categories: Named[];
  products: Array<Named & { categoryId: string }>;
  onClose: () => void;
}) {
  const { mutate, pending } = useMutation();
  const [type, setType] = useState<Coupon["discountType"]>(coupon?.discountType ?? "PERCENTAGE");
  const [scope, setScope] = useState<Coupon["scope"]>(coupon?.scope ?? "ORDER");
  const [productIds, setProductIds] = useState<Set<string>>(new Set(coupon?.productIds ?? []));
  const [categoryIds, setCategoryIds] = useState<Set<string>>(new Set(coupon?.categoryIds ?? []));
  const [active, setActive] = useState(coupon?.isActive ?? true);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const errors = error ? fieldErrors(error) : {};

  const toggle = (set: Set<string>, id: string, update: (next: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const money = (name: string) => {
      const value = normalizeMoneyInput(String(form.get(name) ?? ""));
      return value === "" ? null : value;
    };
    const integer = (name: string) => {
      const value = String(form.get(name) ?? "").trim();
      return value === "" ? null : Number(value);
    };
    const when = (name: string) => {
      const value = String(form.get(name) ?? "");
      return value ? zonedInputToIso(value, timeZone) : null;
    };
    const description = String(form.get("description") ?? "").trim();
    const body = {
      code: String(form.get("code") ?? ""),
      description: description || null,
      discountType: type,
      discountValue: normalizeMoneyInput(String(form.get("discountValue") ?? "")),
      maxDiscountAmount: type === "PERCENTAGE" ? money("maxDiscountAmount") : null,
      minimumOrderAmount: money("minimumOrderAmount"),
      scope,
      productIds: scope === "ITEMS" ? [...productIds] : [],
      categoryIds: scope === "ITEMS" ? [...categoryIds] : [],
      startsAt: when("startsAt"),
      expiresAt: when("expiresAt"),
      usageLimit: integer("usageLimit"),
      usageLimitPerCustomer: integer("usageLimitPerCustomer"),
      isActive: active,
    };
    const result = await mutate(() =>
      apiFetch<Coupon>(coupon ? `/api/v1/stores/${storeId}/coupons/${coupon.id}` : `/api/v1/stores/${storeId}/coupons`, {
        method: coupon ? "PATCH" : "POST",
        body,
      }),
    );
    if (result.ok) onClose();
    else setError(result.error);
  }

  const shown = filter.trim() ? products.filter((product) => product.name.toLowerCase().includes(filter.trim().toLowerCase())) : products;

  return (
    <Sheet
      open
      onClose={onClose}
      title={coupon ? `Editar ${coupon.code}` : "Novo cupom"}
      footer={
        <Button type="submit" form="coupon-form" className="w-full" loading={pending}>
          Salvar cupom
        </Button>
      }
    >
      <form id="coupon-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && Object.keys(errors).length === 0 ? <Alert tone="danger">{error.message}</Alert> : null}
        <TextField
          label="Código"
          name="code"
          required
          maxLength={40}
          autoCapitalize="characters"
          defaultValue={coupon?.code ?? ""}
          hint="Letras, números, - e _. Maiúsculas e minúsculas são iguais."
          error={errors.code}
          className="[&_input]:font-mono [&_input]:uppercase"
        />
        <TextAreaField label="Descrição interna (opcional)" name="description" rows={2} maxLength={255} defaultValue={coupon?.description ?? ""} error={errors.description} />

        <fieldset>
          <legend className="text-sm font-semibold">Tipo de desconto</legend>
          <div className="mt-1.5 flex gap-2">
            {(
              [
                ["PERCENTAGE", "Percentual (%)"],
                ["FIXED_AMOUNT", "Valor fixo (R$)"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className={`flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${type === value ? "border-foreground bg-surface-muted" : "border-border"}`}>
                <input type="radio" name="discountType" checked={type === value} onChange={() => setType(value)} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={type === "PERCENTAGE" ? "Percentual" : "Valor do desconto (R$)"}
            name="discountValue"
            inputMode="decimal"
            required
            placeholder={type === "PERCENTAGE" ? "10" : "5,00"}
            defaultValue={coupon ? (coupon.discountType === "PERCENTAGE" ? coupon.discountValue.replace(/\.00$/, "").replace(".", ",") : moneyToInput(coupon.discountValue)) : ""}
            error={errors.discountValue}
          />
          {type === "PERCENTAGE" ? (
            <TextField label="Desconto máximo (R$, opcional)" name="maxDiscountAmount" inputMode="decimal" defaultValue={moneyToInput(coupon?.maxDiscountAmount ?? null)} error={errors.maxDiscountAmount} />
          ) : null}
          <TextField
            label="Pedido mínimo (R$, opcional)"
            name="minimumOrderAmount"
            inputMode="decimal"
            hint="Soma dos itens, sem a taxa de entrega."
            defaultValue={moneyToInput(coupon?.minimumOrderAmount ?? null)}
            error={errors.minimumOrderAmount}
          />
        </div>

        <fieldset>
          <legend className="text-sm font-semibold">Vale para</legend>
          <div className="mt-1.5 flex gap-2">
            {(
              [
                ["ORDER", "Pedido inteiro"],
                ["ITEMS", "Produtos ou categorias"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className={`flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${scope === value ? "border-foreground bg-surface-muted" : "border-border"}`}>
                <input type="radio" name="scope" checked={scope === value} onChange={() => setScope(value)} />
                {label}
              </label>
            ))}
          </div>
          {errors.scope ? <p className="mt-1 text-sm text-danger-text">{errors.scope}</p> : null}
        </fieldset>
        {scope === "ITEMS" ? (
          <div className="flex flex-col gap-3 rounded-xl bg-surface-muted p-3">
            <p className="text-sm font-semibold">Categorias</p>
            <div className="flex flex-wrap gap-2">
              {categories.map((category) => (
                <label key={category.id} className="flex min-h-10 items-center gap-2 rounded-control bg-surface px-3 text-sm">
                  <input type="checkbox" checked={categoryIds.has(category.id)} onChange={() => toggle(categoryIds, category.id, setCategoryIds)} />
                  {category.name}
                </label>
              ))}
            </div>
            <p className="text-sm font-semibold">Produtos</p>
            <TextField label="Filtrar produtos" value={filter} onChange={(event) => setFilter(event.target.value)} />
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {shown.map((product) => (
                <label key={product.id} className="flex min-h-10 items-center gap-2 text-sm">
                  <input type="checkbox" checked={productIds.has(product.id)} onChange={() => toggle(productIds, product.id, setProductIds)} />
                  {product.name}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {productIds.size} produto(s) e {categoryIds.size} categoria(s) escolhidos. O desconto incide só sobre esses itens.
            </p>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Começa em (opcional)" name="startsAt" type="datetime-local" defaultValue={isoToZonedInput(coupon?.startsAt ?? null, timeZone)} error={errors.startsAt} />
          <TextField label="Termina em (opcional)" name="expiresAt" type="datetime-local" defaultValue={isoToZonedInput(coupon?.expiresAt ?? null, timeZone)} error={errors.expiresAt} />
          <TextField label="Limite total de usos (opcional)" name="usageLimit" type="number" min={1} inputMode="numeric" defaultValue={coupon?.usageLimit ?? ""} error={errors.usageLimit} />
          <TextField
            label="Usos por cliente (opcional)"
            name="usageLimitPerCustomer"
            type="number"
            min={1}
            inputMode="numeric"
            hint="Conferido pelo telefone na hora do pedido."
            defaultValue={coupon?.usageLimitPerCustomer ?? ""}
            error={errors.usageLimitPerCustomer}
          />
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Datas no fuso da loja.</p>
        <Switch checked={active} onChange={setActive} label="Cupom ativo" />
      </form>
    </Sheet>
  );
}
