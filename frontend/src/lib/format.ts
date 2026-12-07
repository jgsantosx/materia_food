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
