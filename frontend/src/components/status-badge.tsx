export type StatusTone = "success" | "warning" | "danger" | "neutral";

const toneClasses: Record<StatusTone, string> = {
  success: "bg-success-soft text-success-text",
  warning: "bg-warning-soft text-warning-text",
  danger: "bg-danger-soft text-danger-text",
  neutral: "bg-surface-muted text-muted-foreground",
};

const dotClasses: Record<StatusTone, string> = {
  success: "bg-success",
  warning: "bg-primary",
  danger: "bg-danger",
  neutral: "bg-muted-foreground",
};

export function StatusBadge({ tone, children }: { tone: StatusTone; children: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-control px-3 py-1 text-sm font-semibold ${toneClasses[tone]}`}
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dotClasses[tone]}`} />
      {children}
    </span>
  );
}
