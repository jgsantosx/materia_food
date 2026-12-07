"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Painel modal acessível sobre <dialog> nativo (foco preso, Esc fecha, fundo
 * inerte). No celular abre como "bottom sheet"; em telas largas, centralizado.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose(); // clique no fundo
      }}
      aria-label={title}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-card bg-surface p-0 text-foreground shadow-card backdrop:bg-black/50 sm:m-auto sm:max-w-xl sm:rounded-card"
    >
      {open ? (
        <div className="flex max-h-[92dvh] flex-col">
          <header className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
            <h2 className="text-lg font-bold tracking-tight">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              className="grid size-10 place-items-center rounded-full text-xl hover:bg-surface-muted"
              aria-label="Fechar"
            >
              ×
            </button>
          </header>
          <div className="overflow-y-auto px-5 py-5">{children}</div>
          {footer ? <footer className="border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
