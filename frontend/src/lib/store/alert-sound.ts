"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Aviso sonoro de pedido novo (Web Audio, sem arquivo de áudio). O navegador só
 * libera som depois de um gesto: ligar o aviso é esse gesto. A preferência fica
 * neste aparelho (localStorage), por tela.
 */
export function useAlertSound(key: string) {
  const storageKey = `fc:sound:${key}`;
  const [enabled, setEnabled] = useState(false);
  const context = useRef<AudioContext | null>(null);

  useEffect(() => {
    // A preferência salva só pode ser lida no navegador, depois da hidratação.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (localStorage.getItem(storageKey) === "1") setEnabled(true);
  }, [storageKey]);

  const toggle = useCallback(() => {
    setEnabled((current) => {
      const next = !current;
      localStorage.setItem(storageKey, next ? "1" : "0");
      if (next && !context.current && typeof AudioContext !== "undefined") context.current = new AudioContext();
      void context.current?.resume();
      return next;
    });
  }, [storageKey]);

  const play = useCallback(() => {
    if (!enabled || typeof AudioContext === "undefined") return;
    context.current ??= new AudioContext();
    const audio = context.current;
    if (audio.state === "suspended") void audio.resume();
    const start = audio.currentTime;
    for (const [offset, frequency] of [
      [0, 880],
      [0.18, 1175],
    ] as const) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.16);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.18);
    }
  }, [enabled]);

  return { enabled, toggle, play };
}
