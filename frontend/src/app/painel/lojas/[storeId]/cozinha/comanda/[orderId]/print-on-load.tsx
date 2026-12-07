"use client";

import { useEffect } from "react";

/** Abre a caixa de impressão ao carregar; o botão "Imprimir de novo" reabre. */
export function PrintOnLoad() {
  useEffect(() => {
    const again = document.querySelector("[data-print]");
    const onClick = () => window.print();
    again?.addEventListener("click", onClick);
    const timer = setTimeout(() => window.print(), 300);
    return () => {
      clearTimeout(timer);
      again?.removeEventListener("click", onClick);
    };
  }, []);
  return null;
}
