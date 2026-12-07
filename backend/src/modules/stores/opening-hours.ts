/**
 * Horários de funcionamento — funções PURAS (docs/ARCHITECTURE.md §12.1).
 *
 *  • Um intervalo é (dia da semana, abre, fecha) em minutos desde 00:00 no fuso
 *    da loja; dia 0 = domingo (mesma convenção de Date#getDay).
 *  • `fecha` menor que `abre` = turno que passa da meia-noite (18:00 → 02:00
 *    abre no dia e fecha no dia seguinte). `fecha` = 1440 = até a meia-noite.
 *  • Loja SEM horários cadastrados = sempre aberta (compatível com a Fase 4;
 *    o lojista ainda controla pela situação da loja e por "receber pedidos").
 *
 * Internamente cada intervalo vira uma faixa em "minutos da semana"
 * (0 = domingo 00:00 … 10080 = domingo seguinte), comparada também com a
 * semana seguinte para tratar o turno de sábado que entra no domingo.
 */

export const MINUTES_PER_DAY = 1440;
const WEEK = 7 * MINUTES_PER_DAY;
export const MAX_INTERVALS_PER_DAY = 3;

export interface OpeningInterval {
  dayOfWeek: number;
  opensAt: number;
  closesAt: number;
}

export interface LocalTime {
  dayOfWeek: number;
  minutes: number;
}

interface Range {
  start: number;
  end: number;
}

function toRange(interval: OpeningInterval): Range {
  const start = interval.dayOfWeek * MINUTES_PER_DAY + interval.opensAt;
  const length = interval.closesAt > interval.opensAt ? interval.closesAt - interval.opensAt : interval.closesAt + MINUTES_PER_DAY - interval.opensAt;
  return { start, end: start + length };
}

/** "18:30" → 1110; "24:00" → 1440. */
export function timeToMinutes(value: string): number {
  const [hours = "0", minutes = "0"] = value.split(":");
  return Number(hours) * 60 + Number(minutes);
}

/** 1110 → "18:30"; 1440 → "24:00". */
export function minutesToTime(value: number): string {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Dia da semana e minutos do instante `now` no fuso IANA da loja. */
export function localTimeIn(timeZone: string, now: Date = new Date()): LocalTime {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "0";
  return { dayOfWeek: WEEKDAY_INDEX[part("weekday")] ?? 0, minutes: Number(part("hour")) * 60 + Number(part("minute")) };
}

function overlaps(a: Range, b: Range): boolean {
  for (const shift of [-WEEK, 0, WEEK]) {
    if (a.start < b.end + shift && b.start + shift < a.end) return true;
  }
  return false;
}

/** Problemas de uma grade semanal: sobreposição e excesso de turnos no dia. */
export function openingHoursIssues(intervals: readonly OpeningInterval[]): string[] {
  const issues: string[] = [];
  const perDay = new Map<number, number>();
  for (const interval of intervals) perDay.set(interval.dayOfWeek, (perDay.get(interval.dayOfWeek) ?? 0) + 1);
  for (const [day, count] of perDay) {
    if (count > MAX_INTERVALS_PER_DAY) issues.push(`${WEEKDAY_NAMES[day]}: no máximo ${MAX_INTERVALS_PER_DAY} turnos por dia.`);
  }
  const ranges = intervals.map(toRange);
  for (let i = 0; i < ranges.length; i += 1) {
    for (let j = i + 1; j < ranges.length; j += 1) {
      const a = ranges[i] as Range;
      const b = ranges[j] as Range;
      if (overlaps(a, b)) {
        const first = intervals[i] as OpeningInterval;
        const second = intervals[j] as OpeningInterval;
        issues.push(
          `Os turnos ${WEEKDAY_NAMES[first.dayOfWeek]} ${minutesToTime(first.opensAt)}–${minutesToTime(first.closesAt)} e ` +
            `${WEEKDAY_NAMES[second.dayOfWeek]} ${minutesToTime(second.opensAt)}–${minutesToTime(second.closesAt)} se sobrepõem.`,
        );
      }
    }
  }
  return issues;
}

export const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;

/** Faixa (com a semana seguinte considerada) que contém o instante, se houver. */
function containingRange(ranges: readonly Range[], now: number): Range | null {
  for (const range of ranges) {
    if (range.start <= now && now < range.end) return range;
    if (range.start <= now + WEEK && now + WEEK < range.end) return { start: range.start - WEEK, end: range.end - WEEK };
  }
  return null;
}

export interface StoreSchedule {
  /** false = sem horários cadastrados (sempre aberta). */
  configured: boolean;
  isOpenNow: boolean;
  /** Horário de fechamento do turno atual ("23:00"), quando aberta por horário. */
  closesAt: string | null;
  /** Próxima abertura, quando fechada por horário. daysAhead 0 = hoje, 1 = amanhã… */
  nextOpening: { dayOfWeek: number; opensAt: string; daysAhead: number } | null;
}

export function scheduleAt(intervals: readonly OpeningInterval[], local: LocalTime): StoreSchedule {
  if (intervals.length === 0) return { configured: false, isOpenNow: true, closesAt: null, nextOpening: null };
  const ranges = intervals.map(toRange);
  const now = local.dayOfWeek * MINUTES_PER_DAY + local.minutes;

  const current = containingRange(ranges, now);
  if (current) {
    // Turnos encostados (11:00–15:00 e 15:00–23:00, ou 00:00–24:00 todo dia) não fecham entre um e outro.
    let end = current.end;
    for (let guard = 0; guard < ranges.length && end - current.start < WEEK; guard += 1) {
      const next = ranges.find((range) => (((range.start - end) % WEEK) + WEEK) % WEEK === 0);
      if (!next) break;
      end += next.end - next.start;
    }
    const alwaysOpen = end - current.start >= WEEK;
    return { configured: true, isOpenNow: true, closesAt: alwaysOpen ? null : minutesToTime(end % MINUTES_PER_DAY), nextOpening: null };
  }

  let best: number | null = null;
  for (const range of ranges) {
    for (const start of [range.start, range.start + WEEK]) {
      if (start > now && (best === null || start < best)) best = start;
    }
  }
  if (best === null) return { configured: true, isOpenNow: false, closesAt: null, nextOpening: null };
  const absoluteDay = Math.floor(best / MINUTES_PER_DAY);
  return {
    configured: true,
    isOpenNow: false,
    closesAt: null,
    nextOpening: { dayOfWeek: absoluteDay % 7, opensAt: minutesToTime(best % MINUTES_PER_DAY), daysAhead: absoluteDay - local.dayOfWeek },
  };
}

const WEEKDAY_WITH_ARTICLE = ["no domingo", "na segunda", "na terça", "na quarta", "na quinta", "na sexta", "no sábado"] as const;

/** "hoje às 18:00", "amanhã às 11:00", "na sexta às 11:00". */
export function describeOpening(next: NonNullable<StoreSchedule["nextOpening"]>): string {
  const day = next.daysAhead === 0 ? "hoje" : next.daysAhead === 1 ? "amanhã" : WEEKDAY_WITH_ARTICLE[next.dayOfWeek];
  return `${day} às ${next.opensAt}`;
}

/** Mensagem para o cliente quando a loja está fora do horário. */
export function closedMessage(schedule: StoreSchedule): string {
  return schedule.nextOpening ? `A loja está fechada agora. Abre ${describeOpening(schedule.nextOpening)}.` : "A loja está fechada agora.";
}

export function storeScheduleNow(intervals: readonly OpeningInterval[], timeZone: string, now: Date = new Date()): StoreSchedule {
  return scheduleAt(intervals, localTimeIn(timeZone, now));
}
