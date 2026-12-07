import type { ReactNode } from "react";

type Tone = "danger" | "success" | "info";

const tones: Record<Tone, string> = {
  danger: "bg-danger-soft text-danger-text",
  success: "bg-success-soft text-success-text",
  info: "bg-surface-muted text-foreground",
};

export function Alert({ tone, title, children }: { tone: Tone; title?: string; children: ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`rounded-xl px-4 py-3 text-sm ${tones[tone]}`}>
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}
