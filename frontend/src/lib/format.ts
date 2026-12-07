/**
 * Formatação para exibição. Valores monetários chegam da API como string decimal
 * ("1234.50") e são formatados como texto — nunca passam por float.
 */
export function formatMoney(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return value;
  const [, sign = "", integer = "0", fraction = ""] = match;
  const grouped = integer.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}R$ ${grouped},${fraction.padEnd(2, "0")}`;
}

/** "29,9" ou "29.90" → "29.90" (o backend valida de novo). */
export function normalizeMoneyInput(value: string): string {
  return value.trim().replace(/\s|R\$/g, "").replace(",", ".");
}

/** Para preencher campos de edição: "29.90" → "29,90". */
export function moneyToInput(value: string | null): string {
  return value === null ? "" : value.replace(".", ",");
}

/**
 * Soma para EXIBIÇÃO (prévia do preço no detalhe do produto), em centavos
 * inteiros — sem float. O valor cobrado é sempre o calculado pelo servidor.
 */
export function toCents(value: string): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return 0;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export function centsToMoney(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: "Dinheiro",
  CARD_IN_PERSON: "Cartão na entrega/retirada",
  PIX_IN_PERSON: "Pix na entrega/retirada",
  PIX_ONLINE: "Pix online",
  CREDIT_CARD_ONLINE: "Cartão online",
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: "Aguardando pagamento",
  PAYMENT_FAILED: "Pagamento recusado",
  PLACED: "Recebido",
  CONFIRMED: "Aceito",
  PREPARING: "Em preparo",
  READY: "Pronto",
  OUT_FOR_DELIVERY: "Saiu para entrega",
  DELIVERED: "Concluído",
  CANCELED: "Cancelado",
  REJECTED: "Recusado",
};

/** Link do WhatsApp (wa.me) a partir de um número E.164. */
export function whatsappLink(e164: string, text?: string): string {
  const digits = e164.replace(/\D/g, "");
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/**
 * Horários. No painel, passe o fuso da LOJA: páginas renderizadas no servidor
 * rodariam no fuso do container (UTC). Sem fuso, vale o do navegador.
 */
export function formatTime(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));
}

export function formatDateTime(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));
}

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  PENDING: "Aguardando entregador",
  ASSIGNED: "Entregador definido",
  PICKED_UP: "Em rota",
  DELIVERED: "Entregue",
  FAILED: "Não entregue",
  CANCELED: "Cancelada",
};

/** Partes de data/hora de um instante no fuso informado (sem bibliotecas). */
function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") % 24, minute: get("minute"), second: get("second") };
}

/** Diferença (ms) entre o relógio do fuso e UTC naquele instante. */
function offsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2026-12-07T18:30" no fuso da loja → ISO com offset para a API. */
export function zonedInputToIso(value: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, m, d, h, min] = match.map(Number) as [number, number, number, number, number, number];
  const guess = Date.UTC(y, m - 1, d, h, min);
  // Duas passadas acertam a virada de horário de verão.
  let instant = guess - offsetMs(new Date(guess), timeZone);
  instant = guess - offsetMs(new Date(instant), timeZone);
  return new Date(instant).toISOString();
}

/** ISO → valor de <input type="datetime-local"> no fuso da loja. */
export function isoToZonedInput(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const p = zonedParts(new Date(iso), timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Início do dia de hoje no fuso da loja (filtro "finalizados hoje"). */
export function startOfTodayIso(timeZone: string): string {
  const p = zonedParts(new Date(), timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return zonedInputToIso(`${p.year}-${pad(p.month)}-${pad(p.day)}T00:00`, timeZone) ?? new Date().toISOString();
}
