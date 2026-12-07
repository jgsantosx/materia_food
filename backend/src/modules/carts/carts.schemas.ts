import { optionalText, slugSchema, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const CART_LIMITS = {
  /** Linhas distintas no carrinho. */
  lines: 30,
  /** Quantidade por linha (o banco aceita até 999; a loja virtual limita a 99). */
  quantity: 99,
} as const;

export const publicCartParamsSchema = z.object({ slug: slugSchema });
export const publicCartItemParamsSchema = publicCartParamsSchema.extend({ itemId: uuidSchema });

export const selectedOptionSchema = z.object({
  optionId: uuidSchema,
  /** Quantas vezes esta opção (ex.: 2× bacon), limitado pelo maxQuantity da opção. */
  quantity: z.number().int().min(1).max(50).default(1),
});

const optionsSchema = z.array(selectedOptionSchema).max(100);

export const addCartItemBodySchema = z.object({
  productId: uuidSchema,
  quantity: z.number().int().min(1).max(CART_LIMITS.quantity).default(1),
  options: optionsSchema.default([]),
  notes: optionalText(280).optional(),
});
export type AddCartItemInput = z.output<typeof addCartItemBodySchema>;

export const updateCartItemBodySchema = z
  .object({
    quantity: z.number().int().min(1).max(CART_LIMITS.quantity),
    options: optionsSchema,
    notes: optionalText(280),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateCartItemInput = z.output<typeof updateCartItemBodySchema>;

// ----------------------------------------------------------------------------- saída

const moneyOut = z.string().meta({ example: "29.90" });

export const lineIssueSchema = z
  .object({
    code: z.string().meta({ example: "OPTION_UNAVAILABLE" }),
    message: z.string(),
    groupId: z.uuid().optional(),
    optionId: z.uuid().optional(),
  })
  .meta({ id: "LineIssue" });

export const cartItemSchema = z
  .object({
    id: z.uuid(),
    productId: z.uuid(),
    productName: z.string(),
    thumbnailUrl: z.string().nullable(),
    quantity: z.number().int(),
    notes: z.string().nullable(),
    options: z.array(
      z.object({ optionId: z.uuid(), groupName: z.string(), name: z.string(), quantity: z.number().int(), unitPrice: moneyOut.nullable() }),
    ),
    unitPrice: moneyOut.nullable().meta({ description: "Preço atual por unidade (base + adicionais); null se o item estiver inválido" }),
    totalPrice: moneyOut.nullable(),
    previousUnitPrice: moneyOut.nullable().meta({ description: "Preço quando o item entrou no carrinho, se mudou desde então" }),
    issues: z.array(lineIssueSchema),
  })
  .meta({ id: "CartItem" });

export const cartSchema = z
  .object({
    items: z.array(cartItemSchema),
    itemsCount: z.number().int(),
    subtotal: moneyOut.meta({ description: "Soma dos itens válidos, com os preços atuais" }),
    isValid: z.boolean().meta({ description: "Nenhum item com problema (pronto para o checkout)" }),
  })
  .meta({ id: "Cart" });
