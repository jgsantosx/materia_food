"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SelectField, Switch } from "@/components/ui/fields";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { ApiErrorPayload, Courier, CourierCandidate } from "@/lib/api/types";

import { SmallButton } from "../cardapio/shared";

/**
 * Entregadores da empresa. Pode ser só um contato (parceiro avulso) ou estar
 * vinculado a um membro da equipe com papel Entregador — aí ele entra no painel
 * e vê as entregas dele em "Minhas entregas".
 */
export function CouriersManager({ storeId, couriers, onChanged }: { storeId: string; couriers: Courier[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<Courier | "new" | null>(null);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function remove(courier: Courier) {
    if (!window.confirm(`Remover ${courier.name} da equipe de entrega?`)) return;
    setBusyId(courier.id);
    const result = await apiFetch(`/api/v1/stores/${storeId}/couriers/${courier.id}`, { method: "DELETE" });
    setBusyId(null);
    setError(result.ok ? null : result.error);
    onChanged();
  }

  async function toggle(courier: Courier) {
    setBusyId(courier.id);
    const result = await apiFetch(`/api/v1/stores/${storeId}/couriers/${courier.id}`, { method: "PATCH", body: { isActive: !courier.isActive } });
    setBusyId(null);
    setError(result.ok ? null : result.error);
    onChanged();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Entregadores inativos não recebem pedidos novos.</p>
        <Button onClick={() => setEditing("new")}>Novo entregador</Button>
      </div>
      {error ? <Alert tone="danger">{error.message}</Alert> : null}
      {couriers.length === 0 ? (
        <Alert tone="info">Nenhum entregador cadastrado.</Alert>
      ) : (
        <ul className="divide-y divide-border rounded-card bg-surface shadow-card">
          {couriers.map((courier) => (
            <li key={courier.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="font-semibold">{courier.name}</span>
                {!courier.isActive ? <span className="ml-2 rounded-control bg-surface-muted px-2 py-0.5 text-xs font-semibold">Inativo</span> : null}
                <span className="block text-sm text-muted-foreground">
                  {courier.phone}
                  {courier.vehicleType ? ` · ${courier.vehicleType}` : ""}
                  {courier.userName ? ` · acesso ao painel: ${courier.userName}` : ""}
                </span>
                <span className="block text-xs text-muted-foreground">{courier.activeDeliveries > 0 ? `${courier.activeDeliveries} entrega(s) em andamento` : "Livre"}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                <SmallButton onClick={() => setEditing(courier)}>Editar</SmallButton>
                <SmallButton onClick={() => void toggle(courier)} disabled={busyId === courier.id}>
                  {courier.isActive ? "Desativar" : "Ativar"}
                </SmallButton>
                <SmallButton tone="danger" onClick={() => void remove(courier)} disabled={busyId === courier.id}>
                  Remover
                </SmallButton>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <CourierSheet
          key={editing === "new" ? "new" : editing.id}
          storeId={storeId}
          courier={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

function CourierSheet({ storeId, courier, onClose, onSaved }: { storeId: string; courier: Courier | null; onClose: () => void; onSaved: () => void }) {
  const [candidates, setCandidates] = useState<CourierCandidate[]>([]);
  const [active, setActive] = useState(courier?.isActive ?? true);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const errors = error ? fieldErrors(error) : {};

  useEffect(() => {
    void apiFetch<CourierCandidate[]>(`/api/v1/stores/${storeId}/couriers/candidates`).then((result) => {
      if (result.ok) setCandidates(result.data);
    });
  }, [storeId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const vehicle = String(form.get("vehicleType") ?? "").trim();
    const body = {
      name: String(form.get("name") ?? "").trim(),
      phone: String(form.get("phone") ?? "").trim(),
      vehicleType: vehicle || null,
      userId: String(form.get("userId") ?? "") || null,
      isActive: active,
    };
    setBusy(true);
    const result = await apiFetch<Courier>(courier ? `/api/v1/stores/${storeId}/couriers/${courier.id}` : `/api/v1/stores/${storeId}/couriers`, {
      method: courier ? "PATCH" : "POST",
      body,
    });
    setBusy(false);
    if (result.ok) onSaved();
    else setError(result.error);
  }

  // O membro já vinculado continua na lista (a API só lista quem está livre).
  const options = courier?.userId && !candidates.some((entry) => entry.userId === courier.userId) ? [{ userId: courier.userId, name: courier.userName ?? "Membro vinculado" }, ...candidates] : candidates;

  return (
    <Sheet
      open
      onClose={onClose}
      title={courier ? "Editar entregador" : "Novo entregador"}
      footer={
        <Button type="submit" form="courier-form" className="w-full" loading={busy}>
          Salvar
        </Button>
      }
    >
      <form id="courier-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && Object.keys(errors).length === 0 ? <Alert tone="danger">{error.message}</Alert> : null}
        <TextField label="Nome" name="name" required maxLength={160} defaultValue={courier?.name ?? ""} error={errors.name} />
        <TextField label="Celular" name="phone" inputMode="tel" required placeholder="(21) 99999-8888" defaultValue={courier?.phone ?? ""} error={errors.phone} />
        <TextField label="Veículo (opcional)" name="vehicleType" maxLength={40} placeholder="Moto, bicicleta…" defaultValue={courier?.vehicleType ?? ""} error={errors.vehicleType} />
        <SelectField label="Acesso ao painel (opcional)" name="userId" defaultValue={courier?.userId ?? ""} error={errors.userId}>
          <option value="">Sem acesso — só contato</option>
          {options.map((candidate) => (
            <option key={candidate.userId} value={candidate.userId}>
              {candidate.name}
            </option>
          ))}
        </SelectField>
        <p className="-mt-2 text-xs text-muted-foreground">
          Aparecem aqui os membros da equipe com papel Entregador. Vinculado, ele vê no celular só as entregas atribuídas a ele.
        </p>
        <Switch checked={active} onChange={setActive} label="Ativo" description="Inativo não pode receber pedidos novos." />
      </form>
    </Sheet>
  );
}
