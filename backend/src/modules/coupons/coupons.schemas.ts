import { moneySchema, optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

import { normalizeCouponCode } from "./coupon-rules";

export const COUPONS_PER_STORE = 200;

export const couponParamsSchema = z.object({ storeId: uuidSchema, couponId: uuidSchema });

/** Código digitado pelo cliente ou pelo lojista: sem espaços, maiúsculas, 3–40 de A-Z 0-9 _ -. */
export const couponCodeSchema = z
  .string()
  .transform(normalizeCouponCode)
  .pipe(z.string().regex(/^[A-Z0-9_-]{3,40}$/, "use de 3 a 40 letras, números, - ou _"))
  .meta({ type: "string", example: "BEMVINDO10" });

const couponFields = {
  code: couponCodeSchema,
  description: optionalText(255),
  discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
  /** Percentual (1–100) ou valor em reais, conforme o tipo. */
  discountValue: moneySchema,
  /** Teto do desconto percentual (opcional). */
  maxDiscountAmount: moneySchema.nullable(),
  /** Subtotal mínimo dos itens (sem entrega). */
  minimumOrderAmount: moneySchema.nullable(),
  /** ORDER = pedido inteiro; ITEMS = só produtos/categorias escolhidos. */
  scope: z.enum(["ORDER", "ITEMS"]),
  productIds: z.array(uuidSchema).max(200),
  categoryIds: z.array(uuidSchema).max(100),
  startsAt: z.iso.datetime({ offset: true }).nullable(),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  usageLimit: z.number().int().min(1).max(1_000_000).nullable(),
  usageLimitPerCustomer: z.number().int().min(1).max(1000).nullable(),
  isActive: z.boolean(),
};

export interface CouponState {
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  discountValue: string;
  maxDiscountAmount: string | null;
  scope: "ORDER" | "ITEMS";
  productIds: readonly string[];
  categoryIds: readonly string[];
  startsAt: string | null;
  expiresAt: string | null;
}

/** Regras entre campos — usadas na criação e, com o estado final, na edição. */
export function couponRuleIssues(state: CouponState): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];
  const value = Number(state.discountValue);
  if (value <= 0) issues.push({ path: "discountValue", message: "o desconto precisa ser maior que zero" });
  if (state.discountType === "PERCENTAGE" && value > 100) issues.push({ path: "discountValue", message: "percentual de 1 a 100" });
  if (state.discountType === "FIXED_AMOUNT" && state.maxDiscountAmount !== null) {
    issues.push({ path: "maxDiscountAmount", message: "teto de desconto só se aplica a cupom percentual" });
  }
  if (state.maxDiscountAmount !== null && Number(state.maxDiscountAmount) <= 0) {
    issues.push({ path: "maxDiscountAmount", message: "o teto precisa ser maior que zero" });
  }
  if (state.scope === "ITEMS" && state.productIds.length === 0 && state.categoryIds.length === 0) {
    issues.push({ path: "productIds", message: "escolha ao menos um produto ou categoria" });
  }
  if (state.startsAt && state.expiresAt && new Date(state.expiresAt) <= new Date(state.startsAt)) {
    issues.push({ path: "expiresAt", message: "o fim da validade precisa ser depois do início" });
  }
  return issues;
}

export const createCouponBodySchema = z
  .object({
    ...couponFields,
    description: couponFields.description.optional().default(null),
    maxDiscountAmount: couponFields.maxDiscountAmount.optional().default(null),
    minimumOrderAmount: couponFields.minimumOrderAmount.optional().default(null),
    scope: couponFields.scope.optional().default("ORDER"),
    productIds: couponFields.productIds.optional().default([]),
    categoryIds: couponFields.categoryIds.optional().default([]),
    startsAt: couponFields.startsAt.optional().default(null),
    expiresAt: couponFields.expiresAt.optional().default(null),
    usageLimit: couponFields.usageLimit.optional().default(null),
    usageLimitPerCustomer: couponFields.usageLimitPerCustomer.optional().default(null),
    isActive: couponFields.isActive.optional().default(true),
  })
  .superRefine((input, context) => {
    for (const issue of couponRuleIssues(input)) context.addIssue({ code: "custom", path: [issue.path], message: issue.message });
  });
export type CreateCouponInput = z.output<typeof createCouponBodySchema>;

export const updateCouponBodySchema = z
  .object(couponFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateCouponInput = z.output<typeof updateCouponBodySchema>;

// ----------------------------------------------------------------------------- saída

export const couponSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    description: z.string().nullable(),
    discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
    discountValue: z.string(),
    maxDiscountAmount: z.string().nullable(),
    minimumOrderAmount: z.string().nullable(),
    scope: z.enum(["ORDER", "ITEMS"]),
    productIds: z.array(z.uuid()),
    categoryIds: z.array(z.uuid()),
    startsAt: z.string().nullable(),
    expiresAt: z.string().nullable(),
    usageLimit: z.number().int().nullable(),
    usageLimitPerCustomer: z.number().int().nullable(),
    usageCount: z.number().int(),
    isActive: z.boolean(),
    state: z.enum(["ACTIVE", "SCHEDULED", "EXPIRED", "EXHAUSTED", "INACTIVE"]).meta({ description: "Situação calculada agora" }),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .meta({ id: "Coupon" });
