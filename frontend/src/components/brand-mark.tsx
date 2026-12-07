/** Marca institucional do Food Commerce (SaaS). Não usar na loja virtual de um estabelecimento. */
export function BrandMark() {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-card"
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M4 11h16a8 8 0 0 1-16 0Z" strokeLinejoin="round" />
          <path d="M8 4c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3M16 4c0 1.5 1 1.5 1 3" strokeLinecap="round" />
        </svg>
      </span>
      <span className="text-lg font-bold tracking-tight">Food Commerce</span>
    </div>
  );
}
