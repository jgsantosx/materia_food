"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SelectField, Switch, TextAreaField } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { DeliveryFeeMode, DeliveryZone, PaymentMethod, StoreSettings } from "@/lib/api/types";
import { formatMoney, moneyToInput, normalizeMoneyInput, PAYMENT_METHOD_LABELS } from "@/lib/format";

import { ErrorBanner, useMutation } from "../cardapio/shared";

/**
 * Configurações de pedido e zonas de entrega. Cada salvamento vai para a API e a
 * página recarrega do servidor; os avisos (ex.: "entrega sem zona ativa") são
 * calculados pelo backend.
 */

const IN_PERSON: PaymentMethod[] = ["CASH", "CARD_IN_PERSON", "PIX_IN_PERSON"];

export function DeliveryManager({
  storeId,
  settings,
  zones,
  canManageSettings,
  canManageZones,
}: {
  storeId: string;
  settings: StoreSettings;
  zones: DeliveryZone[];
  canManageSettings: boolean;
  canManageZones: boolean;
}) {
  const zoneType = settings.deliveryFeeMode === "DISTANCE" ? "RADIUS" : "NEIGHBORHOOD";
  const visibleZones = zones.filter((zone) => zone.type === zoneType);
  const otherZones = zones.length - visibleZones.length;
  const [editing, setEditing] = useState<DeliveryZone | "new" | null>(null);

  return (
    <div className="flex flex-col gap-6">
      {settings.warnings.length > 0 ? (
        <Alert tone="danger" title="Atenção">
          <ul className="list-disc pl-4">
            {settings.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <SettingsForm key={JSON.stringify(settings)} storeId={storeId} settings={settings} disabled={!canManageSettings} />

      <section className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Zonas de entrega</h2>
            <p className="text-sm text-muted-foreground">
              {zoneType === "NEIGHBORHOOD" ? "Taxa por bairro: o cliente informa o bairro no endereço." : "Taxa por distância: o cliente compartilha a localização; vale o menor raio que o cobre."}
            </p>
          </div>
          {canManageZones ? (
            <Button variant="secondary" className="min-h-11 px-4 text-sm" onClick={() => setEditing("new")}>
              Nova zona
            </Button>
          ) : null}
        </div>
        {visibleZones.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma zona {zoneType === "NEIGHBORHOOD" ? "por bairro" : "por raio"} cadastrada.</p> : null}
        <ul className="divide-y divide-border">
          {visibleZones.map((zone) => (
            <li key={zone.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {zone.name} {!zone.isActive ? <span className="ml-1 rounded-control bg-surface-muted px-2 py-0.5 text-xs">Inativa</span> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {zone.type === "NEIGHBORHOOD" ? `${zone.neighborhoods.join(", ")}${zone.city ? ` · ${zone.city}` : ""}` : `Até ${zone.maxDistanceKm?.replace(".", ",")} km`}
                </p>
                <p className="text-sm">
                  Taxa {zone.fee === "0.00" ? "grátis" : formatMoney(zone.fee)}
                  {zone.freeDeliveryFrom ? ` · grátis acima de ${formatMoney(zone.freeDeliveryFrom)}` : ""}
                  {zone.minimumOrderAmount ? ` · mínimo ${formatMoney(zone.minimumOrderAmount)}` : ""} · {zone.estimatedMinMinutes}–{zone.estimatedMaxMinutes} min
                </p>
              </div>
              {canManageZones ? (
                <Button variant="ghost" className="min-h-10 px-4 text-sm" onClick={() => setEditing(zone)}>
                  Editar
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {otherZones > 0 ? (
          <p className="text-xs text-muted-foreground">
            {otherZones} zona(s) do outro modo de cobrança ficam guardadas e voltam a valer se você trocar o modo.
          </p>
        ) : null}
      </section>

      {editing ? <ZoneSheet key={editing === "new" ? "new" : editing.id} storeId={storeId} zone={editing === "new" ? null : editing} type={zoneType} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function SettingsForm({ storeId, settings, disabled }: { storeId: string; settings: StoreSettings; disabled: boolean }) {
  const { mutate, pending, error } = useMutation();
  const [form, setForm] = useState({
    isOrderingEnabled: settings.isOrderingEnabled,
    acceptsDelivery: settings.acceptsDelivery,
    acceptsPickup: settings.acceptsPickup,
    autoAcceptOrders: settings.autoAcceptOrders,
    deliveryFeeMode: settings.deliveryFeeMode,
    minimumOrderAmount: moneyToInput(settings.minimumOrderAmount),
    defaultPreparationMinutes: String(settings.defaultPreparationMinutes),
    acceptedPaymentMethods: settings.acceptedPaymentMethods,
    pickupInstructions: settings.pickupInstructions ?? "",
  });
  const [saved, setSaved] = useState(false);
  const errors = error ? fieldErrors(error) : {};
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setSaved(false);
    setForm((current) => ({ ...current, [key]: value }));
  };

  async function save() {
    const result = await mutate(() =>
      apiFetch<StoreSettings>(`/api/v1/stores/${storeId}/settings`, {
        method: "PATCH",
        body: {
          ...form,
          minimumOrderAmount: normalizeMoneyInput(form.minimumOrderAmount || "0"),
          defaultPreparationMinutes: Number(form.defaultPreparationMinutes),
        },
      }),
    );
    if (result.ok) setSaved(true);
  }

  return (
    <section className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card sm:p-7">
      <div>
        <h2 className="text-lg font-bold tracking-tight">Pedidos</h2>
        {disabled ? <p className="text-sm text-muted-foreground">Somente leitura: seu papel não altera as configurações da loja.</p> : null}
      </div>
      <ErrorBanner error={error} />
      {saved ? <Alert tone="success">Configurações salvas.</Alert> : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <Switch label="Receber pedidos pela loja virtual" checked={form.isOrderingEnabled} disabled={disabled} onChange={(value) => set("isOrderingEnabled", value)} />
        <Switch label="Aceitar pedidos automaticamente" description="Sem precisar clicar em Aceitar" checked={form.autoAcceptOrders} disabled={disabled} onChange={(value) => set("autoAcceptOrders", value)} />
        <Switch label="Entrega" checked={form.acceptsDelivery} disabled={disabled} onChange={(value) => set("acceptsDelivery", value)} />
        <Switch label="Retirada na loja" checked={form.acceptsPickup} disabled={disabled} onChange={(value) => set("acceptsPickup", value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField label="Taxa de entrega" value={form.deliveryFeeMode} disabled={disabled} onChange={(event) => set("deliveryFeeMode", event.target.value as DeliveryFeeMode)}>
          <option value="NEIGHBORHOOD">Por bairro</option>
          <option value="DISTANCE">Por distância (raio)</option>
        </SelectField>
        <TextField label="Pedido mínimo (R$)" inputMode="decimal" value={form.minimumOrderAmount} disabled={disabled} onChange={(event) => set("minimumOrderAmount", event.target.value)} error={errors.minimumOrderAmount} />
        <TextField
          label="Tempo de preparo (min)"
          inputMode="numeric"
          value={form.defaultPreparationMinutes}
          disabled={disabled}
          onChange={(event) => set("defaultPreparationMinutes", event.target.value.replace(/\D/g, ""))}
          error={errors.defaultPreparationMinutes}
        />
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-semibold">Formas de pagamento (na entrega/retirada)</legend>
        <div className="flex flex-wrap gap-x-5">
          {IN_PERSON.map((method) => (
            <label key={method} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-foreground"
                disabled={disabled}
                checked={form.acceptedPaymentMethods.includes(method)}
                onChange={(event) =>
                  set("acceptedPaymentMethods", event.target.checked ? [...form.acceptedPaymentMethods, method] : form.acceptedPaymentMethods.filter((item) => item !== method))
                }
              />
              {PAYMENT_METHOD_LABELS[method]}
            </label>
          ))}
        </div>
        {errors.acceptedPaymentMethods ? <p className="text-sm text-danger-text">{errors.acceptedPaymentMethods}</p> : null}
        <p className="text-xs text-muted-foreground">Pagamento online (Pix/cartão) chega na Fase 6.</p>
      </fieldset>
      <TextAreaField
        label="Instruções para retirada (opcional)"
        rows={2}
        maxLength={500}
        value={form.pickupInstructions}
        disabled={disabled}
        onChange={(event) => set("pickupInstructions", event.target.value)}
        error={errors.pickupInstructions}
      />
      {!disabled ? (
        <div>
          <Button onClick={save} loading={pending}>
            Salvar
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ZoneSheet({ storeId, zone, type, onClose }: { storeId: string; zone: DeliveryZone | null; type: "NEIGHBORHOOD" | "RADIUS"; onClose: () => void }) {
  const { mutate, pending, error } = useMutation();
  const zoneKind = zone?.type ?? type;
  const [form, setForm] = useState({
    name: zone?.name ?? "",
    neighborhoods: zone?.neighborhoods.join("\n") ?? "",
    city: zone?.city ?? "",
    maxDistanceKm: zone?.maxDistanceKm?.replace(".", ",") ?? "",
    fee: moneyToInput(zone?.fee ?? null),
    minimumOrderAmount: moneyToInput(zone?.minimumOrderAmount ?? null),
    freeDeliveryFrom: moneyToInput(zone?.freeDeliveryFrom ?? null),
    estimatedMinMinutes: String(zone?.estimatedMinMinutes ?? 30),
    estimatedMaxMinutes: String(zone?.estimatedMaxMinutes ?? 50),
    isActive: zone?.isActive ?? true,
  });
  const errors = error ? fieldErrors(error) : {};
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const optionalMoney = (value: string) => (value.trim() ? normalizeMoneyInput(value) : null);

  async function save() {
    const common = {
      name: form.name,
      fee: normalizeMoneyInput(form.fee || "0"),
      minimumOrderAmount: optionalMoney(form.minimumOrderAmount),
      freeDeliveryFrom: optionalMoney(form.freeDeliveryFrom),
      estimatedMinMinutes: Number(form.estimatedMinMinutes),
      estimatedMaxMinutes: Number(form.estimatedMaxMinutes),
      isActive: form.isActive,
    };
    const specific =
      zoneKind === "NEIGHBORHOOD"
        ? { neighborhoods: form.neighborhoods.split(/[\n,;]/).map((item) => item.trim()).filter(Boolean), city: form.city }
        : { maxDistanceKm: form.maxDistanceKm };
    const result = await mutate(() =>
      zone
        ? apiFetch(`/api/v1/stores/${storeId}/delivery-zones/${zone.id}`, { method: "PATCH", body: { ...common, ...specific } })
        : apiFetch(`/api/v1/stores/${storeId}/delivery-zones`, { method: "POST", body: { type: zoneKind, ...common, ...specific } }),
    );
    if (result.ok) onClose();
  }

  async function remove() {
    if (!zone || !window.confirm(`Excluir a zona "${zone.name}"?`)) return;
    const result = await mutate(() => apiFetch(`/api/v1/stores/${storeId}/delivery-zones/${zone.id}`, { method: "DELETE" }));
    if (result.ok) onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={zone ? `Editar zona` : zoneKind === "NEIGHBORHOOD" ? "Nova zona por bairro" : "Nova zona por raio"}
      footer={
        <div className="flex gap-2">
          {zone ? (
            <Button variant="ghost" onClick={remove} disabled={pending}>
              Excluir
            </Button>
          ) : null}
          <Button className="flex-1" onClick={save} loading={pending}>
            Salvar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <ErrorBanner error={error} />
        <TextField label="Nome da zona" value={form.name} onChange={(event) => set("name", event.target.value)} error={errors.name} placeholder="Ex.: Zona Sul" />
        {zoneKind === "NEIGHBORHOOD" ? (
          <>
            <TextAreaField
              label="Bairros atendidos"
              hint="Um por linha (ou separados por vírgula). Acentos e maiúsculas não importam."
              rows={4}
              value={form.neighborhoods}
              onChange={(event) => set("neighborhoods", event.target.value)}
              error={errors.neighborhoods}
            />
            <TextField label="Cidade (opcional)" value={form.city} onChange={(event) => set("city", event.target.value)} error={errors.city} />
          </>
        ) : (
          <TextField label="Raio máximo (km)" inputMode="decimal" value={form.maxDistanceKm} onChange={(event) => set("maxDistanceKm", event.target.value)} error={errors.maxDistanceKm} placeholder="5,5" />
        )}
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Taxa (R$)" inputMode="decimal" value={form.fee} onChange={(event) => set("fee", event.target.value)} error={errors.fee} placeholder="0,00" />
          <TextField label="Grátis a partir de (R$)" inputMode="decimal" value={form.freeDeliveryFrom} onChange={(event) => set("freeDeliveryFrom", event.target.value)} error={errors.freeDeliveryFrom} />
          <TextField label="Pedido mínimo da zona (R$)" inputMode="decimal" value={form.minimumOrderAmount} onChange={(event) => set("minimumOrderAmount", event.target.value)} error={errors.minimumOrderAmount} />
          <div />
          <TextField label="Entrega: mínimo (min)" inputMode="numeric" value={form.estimatedMinMinutes} onChange={(event) => set("estimatedMinMinutes", event.target.value.replace(/\D/g, ""))} error={errors.estimatedMinMinutes} />
          <TextField label="Entrega: máximo (min)" inputMode="numeric" value={form.estimatedMaxMinutes} onChange={(event) => set("estimatedMaxMinutes", event.target.value.replace(/\D/g, ""))} error={errors.estimatedMaxMinutes} />
        </div>
        <Switch label="Zona ativa" checked={form.isActive} onChange={(value) => set("isActive", value)} />
      </div>
    </Sheet>
  );
}
