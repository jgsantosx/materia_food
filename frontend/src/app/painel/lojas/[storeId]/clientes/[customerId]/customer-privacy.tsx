"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFetch } from "@/lib/api/browser";

import { useMutation } from "../../cardapio/shared";

/**
 * Direitos do titular (LGPD), só para o proprietário: baixar os dados do cliente
 * e anonimizá-lo. A anonimização é irreversível e exige digitar ANONIMIZAR; o
 * servidor confere de novo e recusa com pedido em andamento.
 */
export function CustomerPrivacy({ storeId, customerId }: { storeId: string; customerId: string }) {
  const { mutate, pending, error } = useMutation();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const base = `/api/v1/stores/${storeId}/customers/${customerId}`;

  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card sm:p-7" aria-labelledby="privacidade">
      <h2 id="privacidade" className="font-bold">
        Privacidade (LGPD)
      </h2>
      <p className="text-sm text-muted-foreground">
        A pedido do cliente: entregue uma cópia dos dados dele ou anonimize o cadastro. A anonimização apaga nome, telefone, e-mail, endereços e observações; os pedidos
        continuam nos relatórios sem identificar a pessoa.
      </p>
      {error ? <Alert tone="danger">{error.message}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <a href={`${base}/export`} download className="inline-flex min-h-12 items-center rounded-control border border-border bg-surface px-5 font-semibold hover:bg-surface-muted">
          Baixar dados (JSON)
        </a>
        {!confirming ? (
          <Button variant="ghost" className="text-danger-text" onClick={() => setConfirming(true)}>
            Anonimizar cliente
          </Button>
        ) : null}
      </div>
      {confirming ? (
        <div className="flex flex-col gap-3 rounded-xl bg-danger-soft p-4">
          <p className="text-sm font-semibold text-danger-text">Isso não pode ser desfeito. Para confirmar, digite ANONIMIZAR.</p>
          <TextField label="Confirmação" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => (setConfirming(false), setTyped(""))} disabled={pending}>
              Voltar
            </Button>
            <Button
              className="flex-1"
              loading={pending}
              disabled={typed.trim() !== "ANONIMIZAR"}
              onClick={() => void mutate(() => apiFetch(`${base}/anonymize`, { method: "POST", body: { confirmation: "ANONIMIZAR" } }))}
            >
              Anonimizar definitivamente
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
