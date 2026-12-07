"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tempo real do painel (SSE): GET /api/v1/stores/{id}/events, mesma origem, com o
 * cookie de sessão. O evento só AVISA que algo mudou (tipo, pedido, status,
 * versão) — a tela busca os dados pela API normal, com as permissões de sempre.
 *
 * O hook faz a carga inicial e chama `refresh` a cada mudança (agrupando rajadas).
 *
 * Rede de segurança: com o fluxo ativo, uma releitura a cada 60 s (cobre eventos
 * perdidos numa reconexão); sem ele (proxy que não repassa SSE, servidor fora),
 * volta ao polling de 10 s e tenta reabrir o fluxo a cada 30 s.
 */

export type LiveStatus = "connecting" | "live" | "polling";

export interface StoreEventMessage {
  type: "order.created" | "order.updated";
  orderId: string;
  number: number;
  status: string;
  version: number;
  at: string;
}

const LIVE_SAFETY_MS = 60_000;
const POLL_MS = 10_000;
const RETRY_STREAM_MS = 30_000;

export function useStoreEvents(storeId: string, refresh: () => void, onEvent?: (event: StoreEventMessage) => void): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const refreshRef = useRef(refresh);
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    refreshRef.current = refresh;
    onEventRef.current = onEvent;
  });

  useEffect(() => {
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const visible = () => document.visibilityState === "visible";
    const scheduleRefresh = () => {
      // Várias mudanças seguidas (aceitar + iniciar preparo) viram uma releitura.
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => refreshRef.current(), 250);
    };
    const poll = (ms: number) => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (visible()) refreshRef.current();
      }, ms);
    };

    const handle = (message: MessageEvent<string>) => {
      try {
        const data = JSON.parse(message.data) as StoreEventMessage;
        onEventRef.current?.(data);
      } catch {
        /* evento malformado: a releitura abaixo resolve */
      }
      scheduleRefresh();
    };

    const open = () => {
      if (disposed || typeof EventSource === "undefined") {
        setStatus("polling");
        poll(POLL_MS);
        return;
      }
      setStatus("connecting");
      source = new EventSource(`/api/v1/stores/${storeId}/events`);
      source.addEventListener("ready", () => {
        setStatus("live");
        poll(LIVE_SAFETY_MS);
        scheduleRefresh(); // pega o que mudou enquanto estava desconectado
      });
      source.addEventListener("order.created", handle as EventListener);
      source.addEventListener("order.updated", handle as EventListener);
      source.onerror = () => {
        if (!source) return;
        if (source.readyState === EventSource.CLOSED) {
          // Recusado (sessão expirada, limite) ou proxy sem SSE: polling e nova tentativa depois.
          source.close();
          source = null;
          setStatus("polling");
          poll(POLL_MS);
          retryTimer = setTimeout(open, RETRY_STREAM_MS);
        } else {
          // O navegador reconecta sozinho (retry do servidor); enquanto isso, polling.
          setStatus("connecting");
          poll(POLL_MS);
        }
      };
    };

    const onVisible = () => {
      if (visible()) refreshRef.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    refreshRef.current(); // carga inicial
    poll(POLL_MS);
    open();

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      source?.close();
      if (retryTimer) clearTimeout(retryTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (debounce) clearTimeout(debounce);
    };
  }, [storeId]);

  return status;
}

export function liveStatusLabel(status: LiveStatus): string {
  return status === "live" ? "Ao vivo" : status === "connecting" ? "Conectando…" : "Atualizando a cada 10 s";
}
