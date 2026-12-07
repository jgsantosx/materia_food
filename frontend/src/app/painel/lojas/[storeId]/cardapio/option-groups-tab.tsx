"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Switch, TextAreaField } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { OptionGroup, ProductOption } from "@/lib/api/types";
import { formatMoney, moneyToInput, normalizeMoneyInput } from "@/lib/format";

import type { CatalogPermissions } from "./catalog-manager";
import { ErrorBanner, MoveButtons, moveId, SmallButton, useMutation } from "./shared";

type GroupEditing = { group: OptionGroup | null } | null;
type OptionEditing = { group: OptionGroup; option: ProductOption | null } | null;

function ruleText(group: OptionGroup): string {
  if (group.minSelections === 0) return `Opcional · até ${group.maxSelections}`;
  if (group.minSelections === group.maxSelections) return `Obrigatório · escolher ${group.minSelections}`;
  return `Obrigatório · de ${group.minSelections} a ${group.maxSelections}`;
}

export function OptionGroupsTab({ storeId, groups, permissions }: { storeId: string; groups: OptionGroup[]; permissions: CatalogPermissions }) {
  const { mutate, pending, error } = useMutation();
  const [editingGroup, setEditingGroup] = useState<GroupEditing>(null);
  const [editingOption, setEditingOption] = useState<OptionEditing>(null);
  const base = `/api/v1/stores/${storeId}/option-groups`;
  const groupIds = groups.map((group) => group.id);

  return (
    <div className="flex flex-col gap-5">
      <ErrorBanner error={error} />
      <p className="text-sm text-muted-foreground">
        Grupos de adicionais são cadastrados uma vez e usados em vários produtos (ex.: “Ponto da carne”, “Molhos”). Vincule-os na edição de cada produto.
      </p>
      {permissions.manage ? (
        <div>
          <Button type="button" onClick={() => setEditingGroup({ group: null })}>
            + Novo grupo
          </Button>
        </div>
      ) : null}

      {groups.length === 0 ? <p className="rounded-card bg-surface p-6 text-center text-muted-foreground shadow-card">Nenhum grupo de adicionais ainda.</p> : null}

      {groups.map((group, groupIndex) => {
        const optionIds = group.options.map((option) => option.id);
        const blocking = group.isActive && group.isRequired && !group.isSatisfiable;
        return (
          <section key={group.id} aria-labelledby={`grupo-${group.id}`} className="rounded-card bg-surface shadow-card">
            <header className="flex flex-wrap items-center gap-3 border-b border-border p-4">
              <div className="min-w-0 flex-1">
                <h2 id={`grupo-${group.id}`} className="font-bold">
                  {group.name}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {ruleText(group)} · usado em {group.productsCount} {group.productsCount === 1 ? "produto" : "produtos"}
                  {group.isActive ? "" : " · desativado"}
                </p>
              </div>
              {permissions.manage ? (
                <div className="flex items-center gap-1">
                  <MoveButtons
                    label={group.name}
                    index={groupIndex}
                    total={groups.length}
                    disabled={pending}
                    onMove={(delta) => {
                      const order = moveId(groupIds, groupIndex, delta);
                      if (order) void mutate(() => apiFetch(`${base}/order`, { method: "PUT", body: { optionGroupIds: order } }));
                    }}
                  />
                  <SmallButton onClick={() => setEditingGroup({ group })}>Editar</SmallButton>
                </div>
              ) : null}
            </header>
            {blocking ? (
              <p role="status" className="bg-warning-soft px-4 py-2 text-sm text-warning-text">
                Não há opções disponíveis suficientes para o mínimo exigido: os produtos com este grupo aparecem como esgotados.
              </p>
            ) : null}
            <ul className="divide-y divide-border">
              {group.options.map((option, index) => (
                <li key={option.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{option.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {option.additionalPrice === "0.00" ? "Sem custo" : `+ ${formatMoney(option.additionalPrice)}`}
                      {option.maxQuantity > 1 ? ` · até ${option.maxQuantity}×` : ""}
                    </p>
                  </div>
                  {permissions.availability ? (
                    <Switch
                      checked={option.isAvailable}
                      disabled={pending}
                      label={option.isAvailable ? "Disponível" : "Esgotado"}
                      onChange={(isAvailable) =>
                        void mutate(() => apiFetch(`${base}/${group.id}/options/${option.id}/availability`, { method: "PATCH", body: { isAvailable } }))
                      }
                    />
                  ) : null}
                  {permissions.manage ? (
                    <>
                      <MoveButtons
                        label={option.name}
                        index={index}
                        total={group.options.length}
                        disabled={pending}
                        onMove={(delta) => {
                          const order = moveId(optionIds, index, delta);
                          if (order) void mutate(() => apiFetch(`${base}/${group.id}/options/order`, { method: "PUT", body: { optionIds: order } }));
                        }}
                      />
                      <SmallButton onClick={() => setEditingOption({ group, option })}>Editar</SmallButton>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
            {permissions.manage ? (
              <div className="p-4">
                <SmallButton onClick={() => setEditingOption({ group, option: null })}>+ Opção</SmallButton>
              </div>
            ) : null}
          </section>
        );
      })}

      {editingGroup ? <GroupEditor storeId={storeId} group={editingGroup.group} onClose={() => setEditingGroup(null)} /> : null}
      {editingOption ? <OptionEditor storeId={storeId} group={editingOption.group} option={editingOption.option} onClose={() => setEditingOption(null)} /> : null}
    </div>
  );
}

function GroupEditor({ storeId, group, onClose }: { storeId: string; group: OptionGroup | null; onClose: () => void }) {
  const { mutate, pending, error } = useMutation();
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [required, setRequired] = useState(group?.isRequired ?? false);
  const [min, setMin] = useState(String(group?.minSelections || 1));
  const [max, setMax] = useState(String(group?.maxSelections ?? 1));
  const [isActive, setIsActive] = useState(group?.isActive ?? true);
  const errors = error ? fieldErrors(error) : {};
  const base = `/api/v1/stores/${storeId}/option-groups`;

  async function save() {
    const body = { name, description, minSelections: required ? Number(min) : 0, maxSelections: Number(max), isActive };
    const result = await mutate(() => (group ? apiFetch(`${base}/${group.id}`, { method: "PATCH", body }) : apiFetch(base, { method: "POST", body })));
    if (result.ok) onClose();
  }

  async function remove() {
    if (!group || !window.confirm(`Excluir o grupo "${group.name}"? Ele será removido de ${group.productsCount} produto(s).`)) return;
    const result = await mutate(() => apiFetch(`${base}/${group.id}`, { method: "DELETE" }));
    if (result.ok) onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={group ? "Editar grupo" : "Novo grupo de adicionais"}
      footer={
        <Button type="submit" form="group-form" className="w-full" loading={pending}>
          {group ? "Salvar alterações" : "Criar grupo"}
        </Button>
      }
    >
      <form
        id="group-form"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {error && Object.keys(errors).length === 0 ? <ErrorBanner error={error} /> : null}
        <TextField label="Nome" required maxLength={120} placeholder="Ex.: Ponto da carne" value={name} onChange={(event) => setName(event.target.value)} error={errors.name} />
        <TextAreaField label="Descrição (opcional)" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} error={errors.description} />
        <Switch checked={required} onChange={setRequired} label="Escolha obrigatória" description="O cliente precisa escolher antes de adicionar ao pedido." />
        <div className="grid grid-cols-2 gap-3">
          {required ? (
            <TextField label="Mínimo de escolhas" type="number" inputMode="numeric" min={1} max={50} value={min} onChange={(event) => setMin(event.target.value)} error={errors.minSelections} />
          ) : null}
          <TextField label="Máximo de escolhas" type="number" inputMode="numeric" min={1} max={50} value={max} onChange={(event) => setMax(event.target.value)} error={errors.maxSelections} />
        </div>
        <Switch checked={isActive} onChange={setIsActive} label="Grupo ativo" description="Desativado, o grupo deixa de aparecer nos produtos." />
        {group ? (
          <div className="border-t border-border pt-4">
            <SmallButton tone="danger" disabled={pending} onClick={() => void remove()}>
              Excluir grupo
            </SmallButton>
          </div>
        ) : null}
      </form>
    </Sheet>
  );
}

function OptionEditor({ storeId, group, option, onClose }: { storeId: string; group: OptionGroup; option: ProductOption | null; onClose: () => void }) {
  const { mutate, pending, error } = useMutation();
  const [name, setName] = useState(option?.name ?? "");
  const [description, setDescription] = useState(option?.description ?? "");
  const [price, setPrice] = useState(option ? moneyToInput(option.additionalPrice) : "0,00");
  const [maxQuantity, setMaxQuantity] = useState(String(option?.maxQuantity ?? 1));
  const [isAvailable, setIsAvailable] = useState(option?.isAvailable ?? true);
  const errors = error ? fieldErrors(error) : {};
  const base = `/api/v1/stores/${storeId}/option-groups/${group.id}/options`;

  async function save() {
    const body = { name, description, additionalPrice: normalizeMoneyInput(price || "0"), maxQuantity: Number(maxQuantity), isAvailable };
    const result = await mutate(() => (option ? apiFetch(`${base}/${option.id}`, { method: "PATCH", body }) : apiFetch(base, { method: "POST", body })));
    if (result.ok) onClose();
  }

  async function remove() {
    if (!option || !window.confirm(`Excluir a opção "${option.name}"?`)) return;
    const result = await mutate(() => apiFetch(`${base}/${option.id}`, { method: "DELETE" }));
    if (result.ok) onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={option ? `Editar opção · ${group.name}` : `Nova opção · ${group.name}`}
      footer={
        <Button type="submit" form="option-form" className="w-full" loading={pending}>
          {option ? "Salvar alterações" : "Criar opção"}
        </Button>
      }
    >
      <form
        id="option-form"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {error && Object.keys(errors).length === 0 ? <ErrorBanner error={error} /> : null}
        <TextField label="Nome" required maxLength={120} placeholder="Ex.: Bacon extra" value={name} onChange={(event) => setName(event.target.value)} error={errors.name} />
        <TextAreaField label="Descrição (opcional)" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} error={errors.description} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Preço adicional (R$)" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} error={errors.additionalPrice} />
          <TextField
            label="Máx. por pedido"
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            value={maxQuantity}
            onChange={(event) => setMaxQuantity(event.target.value)}
            error={errors.maxQuantity}
            hint="Quantas vezes a mesma opção pode ser escolhida."
          />
        </div>
        <Switch checked={isAvailable} onChange={setIsAvailable} label="Disponível" />
        {option ? (
          <div className="border-t border-border pt-4">
            <SmallButton tone="danger" disabled={pending} onClick={() => void remove()}>
              Excluir opção
            </SmallButton>
          </div>
        ) : null}
      </form>
    </Sheet>
  );
}
