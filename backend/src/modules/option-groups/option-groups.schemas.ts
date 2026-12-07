import { CATALOG_LIMITS } from "@/modules/catalog/catalog-shared";
import { moneySchema, optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

/**
 * Grupos de adicionais (ex.: "Escolha o pão", "Adicionais") reutilizáveis entre
 * produtos da mesma loja.
 *   minSelections = 0 → opcional; ≥ 1 → obrigatório.
 *   maxSelections = limite de escolhas no grupo (soma das quantidades).
 *   option.maxQuantity = quantas vezes a mesma opção pode ser escolhida (2× bacon).
 */

export const optionGroupParamsSchema = z.object({ storeId: uuidSchema, groupId: uuidSchema });
export const optionParamsSchema = optionGroupParamsSchema.extend({ optionId: uuidSchema });

const MAX_SELECTIONS = 50;

const groupFields = {
  name: z.string().trim().min(1).max(120).meta({ example: "Escolha o ponto da carne" }),
  description: optionalText(500),
  minSelections: z.number().int().min(0).max(MAX_SELECTIONS),
  maxSelections: z.number().int().min(1).max(MAX_SELECTIONS),
  isActive: z.boolean(),
};

export function selectionIssues(minSelections: number, maxSelections: number): Array<{ path: string; message: string }> {
  return minSelections > maxSelections
    ? [{ path: "maxSelections", message: "o máximo de escolhas deve ser maior ou igual ao mínimo" }]
    : [];
}

export const createOptionGroupBodySchema = z
  .object({
    ...groupFields,
    description: groupFields.description.optional(),
    minSelections: groupFields.minSelections.default(0),
    maxSelections: groupFields.maxSelections.default(1),
    isActive: groupFields.isActive.optional(),
  })
  .superRefine((input, ctx) => {
    for (const issue of selectionIssues(input.minSelections, input.maxSelections)) {
      ctx.addIssue({ code: "custom", path: [issue.path], message: issue.message });
    }
  });
export type CreateOptionGroupInput = z.output<typeof createOptionGroupBodySchema>;

export const updateOptionGroupBodySchema = z
  .object(groupFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateOptionGroupInput = z.output<typeof updateOptionGroupBodySchema>;

export const reorderOptionGroupsBodySchema = z.object({
  optionGroupIds: z.array(uuidSchema).min(1).max(CATALOG_LIMITS.optionGroupsPerStore),
});

const optionFields = {
  name: z.string().trim().min(1).max(120).meta({ example: "Bacon extra" }),
  description: optionalText(500),
  additionalPrice: moneySchema,
  maxQuantity: z.number().int().min(1).max(MAX_SELECTIONS),
  isAvailable: z.boolean(),
};

export const createOptionBodySchema = z.object({
  ...optionFields,
  description: optionFields.description.optional(),
  additionalPrice: optionFields.additionalPrice.default("0.00"),
  maxQuantity: optionFields.maxQuantity.default(1),
  isAvailable: optionFields.isAvailable.optional(),
});
export type CreateOptionInput = z.output<typeof createOptionBodySchema>;

export const updateOptionBodySchema = z
  .object(optionFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateOptionInput = z.output<typeof updateOptionBodySchema>;

export const optionAvailabilityBodySchema = z.object({ isAvailable: z.boolean() });

export const reorderOptionsBodySchema = z.object({
  optionIds: z.array(uuidSchema).min(1).max(CATALOG_LIMITS.optionsPerGroup),
});

// ----------------------------------------------------------------------------- saída

export const productOptionSchema = z
  .object({
    id: z.uuid(),
    optionGroupId: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    additionalPrice: z.string().meta({ example: "4.50" }),
    maxQuantity: z.number().int(),
    isAvailable: z.boolean(),
    position: z.number().int(),
  })
  .meta({ id: "ProductOption" });

export const optionGroupSchema = z
  .object({
    id: z.uuid(),
    storeId: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    minSelections: z.number().int(),
    maxSelections: z.number().int(),
    isRequired: z.boolean(),
    isActive: z.boolean(),
    isSatisfiable: z.boolean().meta({
      description:
        "false quando as opções disponíveis não alcançam o mínimo exigido: os produtos que usam o grupo ficam indisponíveis no cardápio",
    }),
    position: z.number().int(),
    productsCount: z.number().int(),
    options: z.array(productOptionSchema),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "OptionGroup" });
