import { describe, expect, it } from "vitest";

import {
  closedMessage,
  localTimeIn,
  openingHoursIssues,
  scheduleAt,
  storeScheduleNow,
  timeToMinutes,
  type OpeningInterval,
} from "@/modules/stores/opening-hours";
import { replaceOpeningHoursBodySchema } from "@/modules/stores/stores.schemas";

const h = (value: string) => timeToMinutes(value);
const interval = (dayOfWeek: number, opensAt: string, closesAt: string): OpeningInterval => ({
  dayOfWeek,
  opensAt: h(opensAt),
  closesAt: closesAt === "24:00" ? 1440 : h(closesAt),
});
const at = (dayOfWeek: number, time: string) => ({ dayOfWeek, minutes: h(time) });

// Seg a sex 11:00–15:00 e 18:00–23:00; sábado 18:00–02:00 (entra no domingo).
const WEEK: OpeningInterval[] = [
  ...[1, 2, 3, 4, 5].flatMap((day) => [interval(day, "11:00", "15:00"), interval(day, "18:00", "23:00")]),
  interval(6, "18:00", "02:00"),
];

describe("horários de funcionamento", () => {
  it("sem horários cadastrados a loja não tem restrição", () => {
    expect(scheduleAt([], at(3, "04:00"))).toEqual({ configured: false, isOpenNow: true, closesAt: null, nextOpening: null });
  });

  it("aberta dentro do turno, informando o fechamento", () => {
    expect(scheduleAt(WEEK, at(2, "12:30"))).toMatchObject({ isOpenNow: true, closesAt: "15:00" });
    expect(scheduleAt(WEEK, at(2, "11:00")).isOpenNow).toBe(true);
    expect(scheduleAt(WEEK, at(2, "15:00")).isOpenNow).toBe(false); // fechamento é exclusivo
  });

  it("no intervalo entre turnos mostra a próxima abertura de hoje", () => {
    expect(scheduleAt(WEEK, at(2, "16:00"))).toMatchObject({ isOpenNow: false, nextOpening: { dayOfWeek: 2, opensAt: "18:00", daysAhead: 0 } });
  });

  it("turno que passa da meia-noite, inclusive de sábado para domingo", () => {
    expect(scheduleAt(WEEK, at(6, "23:30"))).toMatchObject({ isOpenNow: true, closesAt: "02:00" });
    expect(scheduleAt(WEEK, at(0, "01:00"))).toMatchObject({ isOpenNow: true, closesAt: "02:00" });
    expect(scheduleAt(WEEK, at(0, "02:00")).isOpenNow).toBe(false);
  });

  it("próxima abertura atravessa a semana (domingo → segunda)", () => {
    expect(scheduleAt(WEEK, at(0, "10:00"))).toMatchObject({ isOpenNow: false, nextOpening: { dayOfWeek: 1, opensAt: "11:00", daysAhead: 1 } });
    expect(scheduleAt([interval(5, "18:00", "23:00")], at(6, "10:00")).nextOpening).toEqual({ dayOfWeek: 5, opensAt: "18:00", daysAhead: 6 });
  });

  it("turnos encostados não fecham entre si; 24 horas todos os dias não tem fechamento", () => {
    const glued = [interval(1, "11:00", "15:00"), interval(1, "15:00", "23:00")];
    expect(scheduleAt(glued, at(1, "14:00"))).toMatchObject({ isOpenNow: true, closesAt: "23:00" });
    const always = [0, 1, 2, 3, 4, 5, 6].map((day) => interval(day, "00:00", "24:00"));
    expect(scheduleAt(always, at(4, "03:00"))).toMatchObject({ isOpenNow: true, closesAt: null });
  });

  it("mensagem de loja fechada", () => {
    expect(closedMessage(scheduleAt(WEEK, at(2, "16:00")))).toBe("A loja está fechada agora. Abre hoje às 18:00.");
    expect(closedMessage(scheduleAt(WEEK, at(0, "10:00")))).toBe("A loja está fechada agora. Abre amanhã às 11:00.");
    expect(closedMessage(scheduleAt([interval(5, "18:00", "23:00")], at(1, "10:00")))).toBe("A loja está fechada agora. Abre na sexta às 18:00.");
  });

  it("recusa sobreposição (inclusive pela madrugada) e mais de 3 turnos no dia", () => {
    expect(openingHoursIssues(WEEK)).toEqual([]);
    expect(openingHoursIssues([interval(1, "11:00", "15:00"), interval(1, "14:00", "16:00")])).toHaveLength(1);
    expect(openingHoursIssues([interval(1, "22:00", "03:00"), interval(2, "02:00", "05:00")])).toHaveLength(1);
    expect(openingHoursIssues([interval(6, "22:00", "03:00"), interval(0, "01:00", "05:00")])).toHaveLength(1);
    const four = ["08:00", "10:00", "12:00", "14:00"].map((start) => interval(3, start, `${String(h(start) / 60 + 1).padStart(2, "0")}:00`));
    expect(openingHoursIssues(four)[0]).toContain("no máximo 3 turnos");
  });

  it("usa o fuso da loja, não o do servidor", () => {
    // 2026-12-07T02:30Z = domingo 23:30 em São Paulo (UTC−3) e segunda 02:30 em UTC.
    const now = new Date("2026-12-07T02:30:00Z");
    expect(localTimeIn("America/Sao_Paulo", now)).toEqual({ dayOfWeek: 0, minutes: h("23:30") });
    expect(storeScheduleNow([interval(0, "18:00", "24:00")], "America/Sao_Paulo", now).isOpenNow).toBe(true);
    expect(storeScheduleNow([interval(0, "18:00", "24:00")], "UTC", now).isOpenNow).toBe(false);
  });

  it("entrada da API: HH:MM, fechar 00:00 = meia-noite, abrir e fechar iguais é recusado", () => {
    const parsed = replaceOpeningHoursBodySchema.parse({ intervals: [{ dayOfWeek: 5, opensAt: "18:00", closesAt: "00:00" }] });
    expect(parsed.intervals[0]).toEqual({ dayOfWeek: 5, opensAt: 1080, closesAt: 1440 });
    expect(replaceOpeningHoursBodySchema.parse({ intervals: [{ dayOfWeek: 0, opensAt: "00:00", closesAt: "24:00" }] }).intervals[0]?.closesAt).toBe(1440);
    expect(replaceOpeningHoursBodySchema.safeParse({ intervals: [{ dayOfWeek: 1, opensAt: "18:00", closesAt: "18:00" }] }).success).toBe(false);
    expect(replaceOpeningHoursBodySchema.safeParse({ intervals: [{ dayOfWeek: 7, opensAt: "18:00", closesAt: "20:00" }] }).success).toBe(false);
    expect(replaceOpeningHoursBodySchema.safeParse({ intervals: [{ dayOfWeek: 1, opensAt: "24:00", closesAt: "20:00" }] }).success).toBe(false);
    expect(replaceOpeningHoursBodySchema.safeParse({ intervals: [{ dayOfWeek: 1, opensAt: "9:00", closesAt: "20:00" }] }).success).toBe(false);
  });
});
