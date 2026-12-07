import { liveStatusLabel, type LiveStatus } from "@/lib/store/use-store-events";

/** Situação da conexão em tempo real do painel. */
export function LiveBadge({ status }: { status: LiveStatus }) {
  const dot = status === "live" ? "bg-success" : status === "connecting" ? "bg-primary" : "bg-muted-foreground";
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
      <span aria-hidden="true" className={`size-2 rounded-full ${dot} ${status === "live" ? "animate-pulse" : ""}`} />
      {liveStatusLabel(status)}
    </span>
  );
}
