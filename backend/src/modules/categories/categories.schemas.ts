import { optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

import { CATALOG_LIMITS } from "@/modules/catalog/catalog-shared";

export const categoryParamsSchema = z.object({ storeId: uuidSchema, categoryId: uuidSchema });

const categoryNameSchema = z.string().trim().min(1).max(120).meta({ example: "Hambúrgueres" });

export const createCategoryBodySchema = z.object({
  name: categoryNameSchema,
  description: optionalText(500).optional(),
  isActive: z.boolean().optional(),
});
export type CreateCategoryInput = z.output<typeof createCategoryBodySchema>;

export const updateCategoryBodySchema = createCategoryBodySchema
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateCategoryInput = z.output<typeof updateCategoryBodySchema>;

export const reorderCategoriesBodySchema = z.object({
  categoryIds: z.array(uuidSchema).min(1).max(CATALOG_LIMITS.categoriesPerStore),
});

// ----------------------------------------------------------------------------- saída

export const categorySchema = z
  .object({
    id: z.uuid(),
    storeId: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    imageUrl: z.string().nullable(),
    thumbnailUrl: z.string().nullable(),
    position: z.number().int(),
    isActive: z.boolean(),
    productsCount: z.number().int(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "Category" });
