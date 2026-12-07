import { Prisma } from "@/generated/prisma/client";
import { isProductOrderable } from "@/modules/catalog/availability";

/**
 * Cálculo do preço de um item — funções PURAS, sem banco. Usadas pelo carrinho
 * (validação ao adicionar e revisão) e pelo checkout (valor cobrado).
 *
 * Regras (docs/ARCHITECTURE.md §10):
 *  • preço base = promocional, se houver, senão o preço;
 *  • cada adicional escolhido pertence a um grupo ATIVO vinculado ao produto,
 *    está disponível, não excluído e respeita a quantidade máxima da opção;
 *  • por grupo, a soma das quantidades fica entre o mínimo e o máximo;
 *  • unitário = base + Σ(adicional × quantidade); linha = unitário × quantidade.
 * Valores enviados pelo cliente nunca entram aqui: só IDs e quantidades.
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

export interface PricingOption {
  id: string;
  name: string;
  additionalPrice: Decimal;
  maxQuantity: number;
  isAvailable: boolean;
}

/** Grupo ATIVO e não excluído vinculado ao produto (grupos inativos não chegam aqui). */
export interface PricingGroup {
  id: string;
  name: string;
  minSelections: number;
  maxSelections: number;
  options: PricingOption[];
}

export interface PricingProduct {
  id: string;
  name: string;
  sku: string | null;
  categoryId: string;
  categoryName: string;
  /** Categoria ativa e não excluída. */
  categoryActive: boolean;
  price: Decimal;
  promotionalPrice: Decimal | null;
  isAvailable: boolean;
  trackStock: boolean;
  stockQuantity: number | null;
  groups: PricingGroup[];
}

export interface SelectedOption {
  optionId: string;
  quantity: number;
}

export const LINE_ISSUES = {
  PRODUCT_UNAVAILABLE: "PRODUCT_UNAVAILABLE",
  OPTION_UNAVAILABLE: "OPTION_UNAVAILABLE",
  OPTION_NOT_ALLOWED: "OPTION_NOT_ALLOWED",
  OPTION_DUPLICATED: "OPTION_DUPLICATED",
  OPTION_QUANTITY_EXCEEDED: "OPTION_QUANTITY_EXCEEDED",
  GROUP_MIN_NOT_MET: "GROUP_MIN_NOT_MET",
  GROUP_MAX_EXCEEDED: "GROUP_MAX_EXCEEDED",
  INSUFFICIENT_STOCK: "INSUFFICIENT_STOCK",
} as const;
export type LineIssueCode = (typeof LINE_ISSUES)[keyof typeof LINE_ISSUES];

export interface LineIssue {
  code: LineIssueCode;
  message: string;
  groupId?: string;
  optionId?: string;
}

export interface PricedOption {
  optionId: string;
  groupId: string;
  groupName: string;
  optionName: string;
  unitPrice: Decimal;
  /** Quantidade por unidade do item. */
  quantity: number;
  /** unitPrice × quantity (por unidade do item). */
  totalPrice: Decimal;
}

export interface PricedLine {
  /** Preço base efetivamente cobrado (promocional, se houver). */
  unitPrice: Decimal;
  /** Soma dos adicionais por unidade. */
  optionsTotal: Decimal;
  /** unitPrice + optionsTotal. */
  unitTotal: Decimal;
  /** unitTotal × quantidade. */
  totalPrice: Decimal;
  options: PricedOption[];
}

export interface PriceLineResult {
  line: PricedLine | null;
  issues: LineIssue[];
}

export function basePrice(product: Pick<PricingProduct, "price" | "promotionalPrice">): Decimal {
  return product.promotionalPrice ?? product.price;
}

/**
 * Valida a escolha de adicionais e calcula o item. Devolve TODOS os problemas
 * encontrados (o carrinho mostra cada um); `line` só vem quando não há nenhum.
 * O estoque é conferido à parte (checkStock), somando as linhas do mesmo produto.
 */
export function priceLine(product: PricingProduct | null, selection: readonly SelectedOption[], quantity: number): PriceLineResult {
  if (!product) {
    return { line: null, issues: [{ code: LINE_ISSUES.PRODUCT_UNAVAILABLE, message: "Este produto não está mais no cardápio." }] };
  }
  const issues: LineIssue[] = [];
  const orderable =
    product.categoryActive &&
    isProductOrderable(
      product,
      product.groups.map((group) => ({ isActive: true, minSelections: group.minSelections, options: group.options })),
    );
  if (!orderable) {
    issues.push({ code: LINE_ISSUES.PRODUCT_UNAVAILABLE, message: `${product.name} está indisponível no momento.` });
  }

  const optionIndex = new Map<string, { group: PricingGroup; option: PricingOption }>();
  for (const group of product.groups) {
    for (const option of group.options) optionIndex.set(option.id, { group, option });
  }

  const seen = new Set<string>();
  const perGroup = new Map<string, number>();
  const chosen: PricedOption[] = [];
  for (const selected of selection) {
    if (seen.has(selected.optionId)) {
      issues.push({ code: LINE_ISSUES.OPTION_DUPLICATED, message: "O mesmo adicional foi informado mais de uma vez.", optionId: selected.optionId });
      continue;
    }
    seen.add(selected.optionId);
    const entry = optionIndex.get(selected.optionId);
    if (!entry) {
      issues.push({ code: LINE_ISSUES.OPTION_NOT_ALLOWED, message: "Um dos adicionais escolhidos não está disponível para este produto.", optionId: selected.optionId });
      continue;
    }
    const { group, option } = entry;
    if (!option.isAvailable) {
      issues.push({ code: LINE_ISSUES.OPTION_UNAVAILABLE, message: `${option.name} está esgotado.`, groupId: group.id, optionId: option.id });
    }
    if (selected.quantity > option.maxQuantity) {
      issues.push({
        code: LINE_ISSUES.OPTION_QUANTITY_EXCEEDED,
        message: `${option.name}: no máximo ${option.maxQuantity}.`,
        groupId: group.id,
        optionId: option.id,
      });
    }
    perGroup.set(group.id, (perGroup.get(group.id) ?? 0) + selected.quantity);
    const unitPrice = option.additionalPrice;
    chosen.push({
      optionId: option.id,
      groupId: group.id,
      groupName: group.name,
      optionName: option.name,
      unitPrice,
      quantity: selected.quantity,
      totalPrice: unitPrice.times(selected.quantity),
    });
  }

  for (const group of product.groups) {
    const total = perGroup.get(group.id) ?? 0;
    if (total < group.minSelections) {
      issues.push({
        code: LINE_ISSUES.GROUP_MIN_NOT_MET,
        message: group.minSelections === 1 ? `Escolha uma opção em "${group.name}".` : `Escolha ${group.minSelections} opções em "${group.name}".`,
        groupId: group.id,
      });
    }
    if (total > group.maxSelections) {
      issues.push({ code: LINE_ISSUES.GROUP_MAX_EXCEEDED, message: `"${group.name}": no máximo ${group.maxSelections}.`, groupId: group.id });
    }
  }

  if (issues.length > 0) return { line: null, issues };

  // Ordem estável: a do cardápio (grupo, depois opção), não a do pedido do cliente.
  const order = new Map<string, number>();
  let position = 0;
  for (const group of product.groups) for (const option of group.options) order.set(option.id, position++);
  chosen.sort((a, b) => (order.get(a.optionId) ?? 0) - (order.get(b.optionId) ?? 0));

  const unitPrice = basePrice(product);
  const optionsTotal = chosen.reduce((sum, option) => sum.plus(option.totalPrice), ZERO);
  const unitTotal = unitPrice.plus(optionsTotal);
  return { line: { unitPrice, optionsTotal, unitTotal, totalPrice: unitTotal.times(quantity), options: chosen }, issues: [] };
}

/**
 * Estoque: soma a quantidade pedida de cada produto em TODAS as linhas e compara
 * com o disponível. Devolve os IDs de produto sem estoque suficiente.
 */
export function productsWithoutStock(
  products: ReadonlyMap<string, Pick<PricingProduct, "trackStock" | "stockQuantity">>,
  lines: ReadonlyArray<{ productId: string; quantity: number }>,
): Set<string> {
  const requested = new Map<string, number>();
  for (const line of lines) requested.set(line.productId, (requested.get(line.productId) ?? 0) + line.quantity);
  const short = new Set<string>();
  for (const [productId, quantity] of requested) {
    const product = products.get(productId);
    if (product?.trackStock && (product.stockQuantity ?? 0) < quantity) short.add(productId);
  }
  return short;
}

export function sumMoney(values: Iterable<Decimal>): Decimal {
  let total = ZERO;
  for (const value of values) total = total.plus(value);
  return total;
}
