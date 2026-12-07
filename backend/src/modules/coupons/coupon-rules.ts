import { Prisma } from "@/generated/prisma/client";

/**
 * Regras de cupom — funções PURAS (docs/ARCHITECTURE.md §10, passo 5).
 *
 * Ordem de verificação (a primeira falha é a mensagem mostrada):
 *   ativo → vigência → limite total → limite por cliente → valor mínimo →
 *   itens elegíveis → desconto > 0.
 *
 *  • Valor mínimo: comparado ao SUBTOTAL do pedido (itens), sem a taxa de entrega.
 *  • Escopo ITEMS: o desconto incide só sobre as linhas de produtos/categorias
 *    elegíveis; ORDER: sobre o subtotal inteiro. Nunca sobre a taxa de entrega.
 *  • Percentual: arredondamento half-up em centavos, teto `maxDiscountAmount`.
 *  • Valor fixo: no máximo o subtotal elegível (o total nunca fica negativo).
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

export const COUPON_ISSUES = {
  NOT_FOUND: "COUPON_NOT_FOUND",
  INACTIVE: "COUPON_INACTIVE",
  NOT_STARTED: "COUPON_NOT_STARTED",
  EXPIRED: "COUPON_EXPIRED",
  USAGE_LIMIT: "COUPON_USAGE_LIMIT",
  CUSTOMER_LIMIT: "COUPON_CUSTOMER_LIMIT",
  MINIMUM_NOT_MET: "COUPON_MINIMUM_NOT_MET",
  NOT_APPLICABLE: "COUPON_NOT_APPLICABLE",
} as const;
export type CouponIssueCode = (typeof COUPON_ISSUES)[keyof typeof COUPON_ISSUES];

export interface CouponRule {
  id: string;
  code: string;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  discountValue: Decimal;
  maxDiscountAmount: Decimal | null;
  minimumOrderAmount: Decimal | null;
  scope: "ORDER" | "ITEMS";
  startsAt: Date | null;
  expiresAt: Date | null;
  usageLimit: number | null;
  usageLimitPerCustomer: number | null;
  usageCount: number;
  isActive: boolean;
  productIds: ReadonlySet<string>;
  categoryIds: ReadonlySet<string>;
}

export interface CouponLine {
  productId: string;
  categoryId: string | null;
  totalPrice: Decimal;
}

export interface CouponContext {
  now: Date;
  subtotal: Decimal;
  lines: readonly CouponLine[];
  /** Usos anteriores deste cliente; null = cliente ainda não identificado (revisão). */
  customerUsageCount: number | null;
}

export type CouponEvaluation =
  | { ok: true; discount: Decimal; eligibleSubtotal: Decimal }
  | { ok: false; code: CouponIssueCode; message: string };

function brl(value: Decimal): string {
  return `R$ ${value.toFixed(2).replace(".", ",")}`;
}

const fail = (code: CouponIssueCode, message: string): CouponEvaluation => ({ ok: false, code, message });

export function eligibleSubtotal(rule: Pick<CouponRule, "scope" | "productIds" | "categoryIds">, context: Pick<CouponContext, "subtotal" | "lines">): Decimal {
  if (rule.scope === "ORDER") return context.subtotal;
  return context.lines
    .filter((line) => rule.productIds.has(line.productId) || (line.categoryId !== null && rule.categoryIds.has(line.categoryId)))
    .reduce((total, line) => total.plus(line.totalPrice), ZERO);
}

export function discountFor(rule: Pick<CouponRule, "discountType" | "discountValue" | "maxDiscountAmount">, eligible: Decimal): Decimal {
  let discount =
    rule.discountType === "PERCENTAGE"
      ? eligible.times(rule.discountValue).dividedBy(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : rule.discountValue;
  if (rule.maxDiscountAmount && discount.greaterThan(rule.maxDiscountAmount)) discount = rule.maxDiscountAmount;
  return Prisma.Decimal.min(discount, eligible);
}

export function evaluateCoupon(rule: CouponRule, context: CouponContext): CouponEvaluation {
  if (!rule.isActive) return fail(COUPON_ISSUES.INACTIVE, "Este cupom não está ativo.");
  if (rule.startsAt && context.now < rule.startsAt) return fail(COUPON_ISSUES.NOT_STARTED, "Este cupom ainda não está valendo.");
  if (rule.expiresAt && context.now >= rule.expiresAt) return fail(COUPON_ISSUES.EXPIRED, "Este cupom expirou.");
  if (rule.usageLimit !== null && rule.usageCount >= rule.usageLimit) return fail(COUPON_ISSUES.USAGE_LIMIT, "Este cupom esgotou.");
  if (context.customerUsageCount !== null && rule.usageLimitPerCustomer !== null && context.customerUsageCount >= rule.usageLimitPerCustomer) {
    return fail(
      COUPON_ISSUES.CUSTOMER_LIMIT,
      rule.usageLimitPerCustomer === 1 ? "Este cupom vale uma vez por cliente e já foi usado." : `Este cupom vale ${rule.usageLimitPerCustomer} vezes por cliente e já foi usado todas elas.`,
    );
  }
  if (rule.minimumOrderAmount && context.subtotal.lessThan(rule.minimumOrderAmount)) {
    return fail(COUPON_ISSUES.MINIMUM_NOT_MET, `Este cupom vale para pedidos a partir de ${brl(rule.minimumOrderAmount)} (sem a entrega).`);
  }
  const eligible = eligibleSubtotal(rule, context);
  if (eligible.lessThanOrEqualTo(0)) return fail(COUPON_ISSUES.NOT_APPLICABLE, "Nenhum item do carrinho participa deste cupom.");
  const discount = discountFor(rule, eligible);
  if (discount.lessThanOrEqualTo(0)) return fail(COUPON_ISSUES.NOT_APPLICABLE, "Este cupom não gera desconto para este pedido.");
  return { ok: true, discount, eligibleSubtotal: eligible };
}

/** Normaliza o código digitado: sem espaços, maiúsculas. */
export function normalizeCouponCode(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}
