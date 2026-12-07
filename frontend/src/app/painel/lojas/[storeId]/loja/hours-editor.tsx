"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/browser";
import type { ApiErrorPayload, OpeningHours, OpeningInterval } from "@/lib/api/types";
import { WEEKDAYS } from "@/lib/store/schedule";

import { SmallButton } from "../cardapio/shared";

/**
 * Grade semanal: até 3 turnos por dia. Fechar depois da meia-noite (18:00–02:00)
 * é um turno que vira a madrugada. A grade é validada de novo no servidor
 * (sobreposição, inclusive entre dias) e é ele quem decide se a loja está aberta.
 */

type Row = OpeningInterval & { key: string };

const MAX_PER_DAY = 3;
const ORDER = [1, 2, 3, 4, 5, 6, 0];

let counter = 0;
const withKey = (interval: OpeningInterval): Row => ({ ...interval, closesAt: interval.closesAt === "24:00" ? "00:00" : interval.closesAt, key: `r${(counter += 1)}` });

function scheduleText(hours: OpeningHours): string {
  const { schedule } = hours;
  if (!schedule.configured) return "Sem horários cadastrados: a loja recebe pedidos sempre que estiver aberta.";
  if (schedule.isOpenNow) return schedule.closesAt ? `Aberta agora, até ${schedule.closesAt === "24:00" ? "00:00" : schedule.closesAt}.` : "Aberta agora (24 horas).";
  const next = schedule.nextOpening;
  if (!next) return "Fechada agora.";
  const when = next.daysAhead === 0 ? "hoje" : next.daysAhead === 1 ? "amanhã" : WEEKDAYS[next.dayOfWeek]?.toLowerCase();
  return `Fechada agora. Abre ${when} às ${next.opensAt}.`;
}

export function HoursEditor({ storeId, initial }: { storeId: string; initial: OpeningHours }) {
  const [rows, setRows] = useState<Row[]>(() => initial.intervals.map(withKey));
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const update = (key: string, patch: Partial<OpeningInterval>) => {
    setDone(false);
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };
  const add = (dayOfWeek: number) => {
    setDone(false);
    const own = rows.filter((row) => row.dayOfWeek === dayOfWeek);
    const last = own.at(-1);
    setRows((current) => [...current, withKey(last ? { dayOfWeek, opensAt: "18:00", closesAt: "23:00" } : { dayOfWeek, opensAt: "11:00", closesAt: "23:00" })]);
  };
  const remove = (key: string) => {
    setDone(false);
    setRows((current) => current.filter((row) => row.key !== key));
  };
  const copyToAll = (dayOfWeek: number) => {
    setDone(false);
    const source = rows.filter((row) => row.dayOfWeek === dayOfWeek);
    setRows(ORDER.flatMap((day) => source.map((row) => withKey({ dayOfWeek: day, opensAt: row.opensAt, closesAt: row.closesAt }))));
  };

  async function save() {
    setBusy(true);
    setError(null);
    const result = await apiFetch<OpeningHours>(`/api/v1/stores/${storeId}/opening-hours`, {
      method: "PUT",
      body: { intervals: rows.map(({ dayOfWeek, opensAt, closesAt }) => ({ dayOfWeek, opensAt, closesAt })) },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaved(result.data);
    setRows(result.data.intervals.map(withKey));
    setDone(true);
  }

  const details = error && Array.isArray(error.details) ? (error.details as Array<{ message?: string }>).map((detail) => detail.message).filter(Boolean) : [];

  return (
    <section className="rounded-card bg-surface p-5 shadow-card" aria-labelledby="horarios">
      <h2 id="horarios" className="font-bold">
        Horários de funcionamento
      </h2>
      <p className="text-sm text-muted-foreground">
        Fora destes horários a loja mostra quando abre e não aceita pedidos. Fuso: {saved.timezone.replaceAll("_", " ")}.
      </p>
      <p className="mt-2 text-sm font-semibold" role="status">
        {scheduleText(saved)}
      </p>

      <ul className="mt-4 divide-y divide-border">
        {ORDER.map((day) => {
          const own = rows.filter((row) => row.dayOfWeek === day);
          return (
            <li key={day} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
              <span className="w-24 shrink-0 pt-2 text-sm font-semibold">{WEEKDAYS[day]}</span>
              <div className="flex flex-1 flex-col gap-2">
                {own.length === 0 ? <span className="pt-2 text-sm text-muted-foreground">Fechado</span> : null}
                {own.map((row) => {
                  const overnight = row.closesAt !== "00:00" && row.closesAt <= row.opensAt;
                  return (
                    <div key={row.key} className="flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor={`${row.key}-abre`}>
                        {WEEKDAYS[day]}: abre às
                      </label>
                      <input
                        id={`${row.key}-abre`}
                        type="time"
                        required
                        value={row.opensAt}
                        onChange={(event) => update(row.key, { opensAt: event.target.value })}
                        className="min-h-11 rounded-xl border border-border bg-surface px-3"
                      />
                      <span aria-hidden="true">–</span>
                      <label className="sr-only" htmlFor={`${row.key}-fecha`}>
                        {WEEKDAYS[day]}: fecha às
                      </label>
                      <input
                        id={`${row.key}-fecha`}
                        type="time"
                        required
                        value={row.closesAt}
                        onChange={(event) => update(row.key, { closesAt: event.target.value })}
                        className="min-h-11 rounded-xl border border-border bg-surface px-3"
                      />
                      {overnight || row.closesAt === "00:00" ? (
                        <span className="text-xs text-muted-foreground">
                          {row.closesAt !== "00:00" ? "vira a madrugada" : row.opensAt === "00:00" ? "24 horas" : "até meia-noite"}
                        </span>
                      ) : null}
                      <SmallButton tone="danger" onClick={() => remove(row.key)}>
                        Remover
                      </SmallButton>
                    </div>
                  );
                })}
                <div className="flex flex-wrap gap-2">
                  {own.length < MAX_PER_DAY ? <SmallButton onClick={() => add(day)}>{own.length === 0 ? "Abrir neste dia" : "Adicionar turno"}</SmallButton> : null}
                  {own.length > 0 ? <SmallButton onClick={() => copyToAll(day)}>Copiar para todos os dias</SmallButton> : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {error ? (
        <div className="mt-3">
          <Alert tone="danger" title={error.message}>
            {details.length ? (
              <ul className="list-disc pl-5">
                {details.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            ) : null}
          </Alert>
        </div>
      ) : null}
      {done ? (
        <div className="mt-3">
          <Alert tone="success">Horários salvos.</Alert>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={save} loading={busy}>
          Salvar horários
        </Button>
        {rows.length > 0 ? (
          <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setRows([])}>
            Limpar tudo (sem restrição de horário)
          </button>
        ) : null}
      </div>
    </section>
  );
}
