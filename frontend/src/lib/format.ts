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
