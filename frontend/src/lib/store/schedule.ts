import type { OpeningInterval, StoreSchedule } from "@/lib/api/types";

/** Horários de funcionamento: exibição. Quem decide se a loja está aberta é o backend. */

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
export const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

/** "18:00 – 02:00", "24 horas". */
export function formatInterval(interval: Pick<OpeningInterval, "opensAt" | "closesAt">): string {
  if (interval.opensAt === "00:00" && (interval.closesAt === "24:00" || interval.closesAt === "00:00")) return "24 horas";
  const closes = interval.closesAt === "24:00" ? "00:00" : interval.closesAt;
  return `${interval.opensAt} – ${closes}`;
}

/** Uma linha por dia (segunda primeiro, como se lê no Brasil). */
export function weeklyLines(intervals: OpeningInterval[]): Array<{ dayOfWeek: number; label: string; text: string }> {
  return [1, 2, 3, 4, 5, 6, 0].map((day) => {
    const own = intervals.filter((interval) => interval.dayOfWeek === day).sort((a, b) => a.opensAt.localeCompare(b.opensAt));
    return { dayOfWeek: day, label: WEEKDAYS[day] ?? "", text: own.length ? own.map(formatInterval).join(" · ") : "Fechado" };
  });
}

/** Selo curto do cabeçalho da loja. */
export function scheduleBadge(schedule: StoreSchedule, isAcceptingOrders: boolean): string {
  if (!isAcceptingOrders) return schedule.configured && !schedule.isOpenNow ? "Fechada agora" : "Pausada no momento";
  if (schedule.configured && schedule.closesAt) return `Aberta até ${schedule.closesAt === "24:00" ? "00:00" : schedule.closesAt}`;
  return "Aberta";
}
