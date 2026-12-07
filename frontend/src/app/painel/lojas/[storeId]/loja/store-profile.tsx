"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField } from "@/components/ui/fields";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { ApiErrorPayload, StoreDetails } from "@/lib/api/types";

import { useMutation } from "../cardapio/shared";

/** Fusos do Brasil (IANA). O backend aceita qualquer fuso válido. */
const TIMEZONES: Array<{ value: string; label: string }> = [
  { value: "America/Sao_Paulo", label: "Brasília (SP, RJ, MG, Sul, GO, DF…)" },
  { value: "America/Bahia", label: "Bahia" },
  { value: "America/Fortaleza", label: "Fortaleza (CE, RN, PB, PI, MA)" },
  { value: "America/Recife", label: "Recife (PE)" },
  { value: "America/Maceio", label: "Maceió (AL, SE)" },
  { value: "America/Belem", label: "Belém (PA leste, AP)" },
  { value: "America/Araguaina", label: "Araguaína (TO)" },
  { value: "America/Cuiaba", label: "Cuiabá (MT)" },
  { value: "America/Campo_Grande", label: "Campo Grande (MS)" },
  { value: "America/Manaus", label: "Manaus (AM)" },
  { value: "America/Porto_Velho", label: "Porto Velho (RO)" },
  { value: "America/Boa_Vista", label: "Boa Vista (RR)" },
  { value: "America/Rio_Branco", label: "Rio Branco (AC)" },
  { value: "America/Noronha", label: "Fernando de Noronha" },
];

/** "(21) 99999-8888" → "+5521999998888"; o formato final é validado no servidor. */
function toE164(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("+")) return `+${trimmed.replace(/\D/g, "")}`;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11 ? `+55${digits}` : trimmed;
}

const text = (value: FormDataEntryValue | null) => {
  const trimmed = String(value ?? "").trim();
  return trimmed === "" ? null : trimmed;
};

export function StoreProfileForm({ store }: { store: StoreDetails }) {
  const { mutate, pending } = useMutation();
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [done, setDone] = useState(false);
  const errors = error ? fieldErrors(error) : {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setDone(false);
    const result = await mutate(() =>
      apiFetch<StoreDetails>(`/api/v1/stores/${store.id}`, {
        method: "PATCH",
        body: {
          name: String(form.get("name") ?? "").trim(),
          description: text(form.get("description")),
          phone: toE164(String(form.get("phone") ?? "")),
          whatsappNumber: toE164(String(form.get("whatsappNumber") ?? "")),
          email: text(form.get("email")),
          timezone: String(form.get("timezone")),
          address: {
            street: text(form.get("street")),
            number: text(form.get("number")),
            complement: text(form.get("complement")),
            district: text(form.get("district")),
            city: text(form.get("city")),
            state: text(form.get("state")),
            postalCode: text(form.get("postalCode")),
          },
        },
      }),
    );
    setError(result.ok ? null : result.error);
    setDone(result.ok);
  }

  const timezoneKnown = TIMEZONES.some((zone) => zone.value === store.timezone);

  return (
    <section className="rounded-card bg-surface p-5 shadow-card" aria-labelledby="dados">
      <h2 id="dados" className="font-bold">
        Dados da loja
      </h2>
      <p className="text-sm text-muted-foreground">Aparecem no cardápio e no acompanhamento do pedido.</p>
      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
        <TextField className="sm:col-span-2" label="Nome" name="name" required maxLength={120} defaultValue={store.name} error={errors.name} />
        <div className="sm:col-span-2">
          <TextAreaField label="Descrição" name="description" maxLength={1000} defaultValue={store.description ?? ""} error={errors.description} />
        </div>
        <TextField label="Telefone" name="phone" inputMode="tel" autoComplete="off" placeholder="(21) 3333-4444" defaultValue={store.phone ?? ""} error={errors.phone} />
        <TextField label="WhatsApp" name="whatsappNumber" inputMode="tel" autoComplete="off" placeholder="(21) 99999-8888" defaultValue={store.whatsappNumber ?? ""} error={errors.whatsappNumber} />
        <TextField label="E-mail" name="email" type="email" defaultValue={store.email ?? ""} error={errors.email} />
        <SelectField label="Fuso horário" name="timezone" defaultValue={store.timezone} error={errors.timezone}>
          {timezoneKnown ? null : <option value={store.timezone}>{store.timezone}</option>}
          {TIMEZONES.map((zone) => (
            <option key={zone.value} value={zone.value}>
              {zone.label}
            </option>
          ))}
        </SelectField>
        <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-6">
          <legend className="mb-2 text-sm font-semibold">Endereço (para retirada)</legend>
          <TextField className="sm:col-span-4" label="Rua" name="street" defaultValue={store.address.street ?? ""} error={errors["address.street"]} />
          <TextField className="sm:col-span-2" label="Número" name="number" defaultValue={store.address.number ?? ""} error={errors["address.number"]} />
          <TextField className="sm:col-span-3" label="Complemento" name="complement" defaultValue={store.address.complement ?? ""} error={errors["address.complement"]} />
          <TextField className="sm:col-span-3" label="Bairro" name="district" defaultValue={store.address.district ?? ""} error={errors["address.district"]} />
          <TextField className="sm:col-span-3" label="Cidade" name="city" defaultValue={store.address.city ?? ""} error={errors["address.city"]} />
          <TextField className="sm:col-span-1" label="UF" name="state" maxLength={2} defaultValue={store.address.state ?? ""} error={errors["address.state"]} />
          <TextField className="sm:col-span-2" label="CEP" name="postalCode" inputMode="numeric" defaultValue={store.address.postalCode ?? ""} error={errors["address.postalCode"]} />
        </fieldset>
        {error && Object.keys(errors).length === 0 ? (
          <div className="sm:col-span-2">
            <Alert tone="danger">{error.message}</Alert>
          </div>
        ) : null}
        {done ? (
          <div className="sm:col-span-2">
            <Alert tone="success">Dados salvos.</Alert>
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <Button type="submit" loading={pending}>
            Salvar dados
          </Button>
        </div>
      </form>
    </section>
  );
}
