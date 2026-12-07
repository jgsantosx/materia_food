import { CATALOG_LIMITS } from "@/modules/catalog/catalog-shared";
import { sortQuerySchema, paginationQuerySchema } from "@/shared/http/pagination";
import { compareMoney, moneySchema, optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const productParamsSchema = z.object({ storeId: uuidSchema, productId: uuidSchema });
export const productImageParamsSchema = productParamsSchema.extend({ imageId: uuidSchema });
export const categoryProductsParamsSchema = z.object({ storeId: uuidSchema, categoryId: uuidSchema });

const skuSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[A-Za-z0-9._\-/]+$/, "use letras, números, ponto, hífen, barra ou sublinhado")
  .meta({ example: "HB-CLASSICO" });

const stockSchema = z.number().int().min(0).max(1_000_000);

const productFields = {
  categoryId: uuidSchema,
  name: z.string().trim().min(1).max(160).meta({ example: "X-Burger Clássico" }),
  description: optionalText(2000),
  price: moneySchema,
  promotionalPrice: moneySchema.nullable(),
  sku: skuSchema.nullable(),
  isAvailable: z.boolean(),
  isFeatured: z.boolean(),
  isBestSeller: z.boolean(),
  preparationTimeMinutes: z.number().int().min(1).max(600).nullable(),
  trackStock: z.boolean(),
  stockQuantity: stockSchema.nullable(),
};

/** Regras entre campos (aplicadas também ao estado final numa edição parcial). */
export function productRuleIssues(state: {
  price: string;
  promotionalPrice: string | null;
  trackStock: boolean;
  stockQuantity: number | null;
}): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];
  if (state.promotionalPrice !== null && compareMoney(state.promotionalPrice, state.price) >= 0) {
    issues.push({ path: "promotionalPrice", message: "o preço promocional deve ser menor que o preço" });
  }
  if (state.trackStock && state.stockQuantity === null) {
    issues.push({ path: "stockQuantity", message: "informe a quantidade em estoque ao controlar estoque" });
  }
  return issues;
}

export const createProductBodySchema = z
  .object({
    ...productFields,
    description: productFields.description.optional(),
    promotionalPrice: productFields.promotionalPrice.optional(),
    sku: productFields.sku.optional(),
    isAvailable: productFields.isAvailable.optional(),
    isFeatured: productFields.isFeatured.optional(),
    isBestSeller: productFields.isBestSeller.optional(),
    preparationTimeMinutes: productFields.preparationTimeMinutes.optional(),
    trackStock: productFields.trackStock.optional(),
    stockQuantity: productFields.stockQuantity.optional(),
  })
  .superRefine((input, ctx) => {
    for (const issue of productRuleIssues({
      price: input.price,
      promotionalPrice: input.promotionalPrice ?? null,
      trackStock: input.trackStock ?? false,
      stockQuantity: input.stockQuantity ?? null,
    })) {
      ctx.addIssue({ code: "custom", path: [issue.path], message: issue.message });
    }
  });
export type CreateProductInput = z.output<typeof createProductBodySchema>;

export const updateProductBodySchema = z
  .object(productFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateProductInput = z.output<typeof updateProductBodySchema>;

/** Esgotar/reativar e ajustar estoque (equipe operacional: catalog.availability.update). */
export const productAvailabilityBodySchema = z
  .object({ isAvailable: z.boolean(), stockQuantity: stockSchema })
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe isAvailable e/ou stockQuantity");
export type ProductAvailabilityInput = z.output<typeof productAvailabilityBodySchema>;

const booleanQuery = z.enum(["true", "false"]).transform((value) => value === "true");

export const listProductsQuerySchema = paginationQuerySchema.extend({
  categoryId: uuidSchema.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  isAvailable: booleanQuery.optional(),
  isFeatured: booleanQuery.optional(),
  sort: sortQuerySchema(["position", "name", "price", "createdAt"], "position"),
});
export type ListProductsQuery = z.output<typeof listProductsQuerySchema>;

export const reorderProductsBodySchema = z.object({
  productIds: z.array(uuidSchema).min(1).max(CATALOG_LIMITS.productsPerStore),
});

export const productOptionGroupsBodySchema = z.object({
  optionGroupIds: z
    .array(uuidSchema)
    .max(CATALOG_LIMITS.optionGroupsPerProduct)
    .refine((ids) => new Set(ids).size === ids.length, "grupos repetidos"),
});

export const imageFieldsSchema = z.object({ altText: optionalText(200).optional() });
export const updateImageBodySchema = z.object({ altText: optionalText(200) });
export const reorderImagesBodySchema = z.object({
  imageIds: z.array(uuidSchema).min(1).max(CATALOG_LIMITS.imagesPerProduct),
});

// ----------------------------------------------------------------------------- saída

export const productImageSchema = z
  .object({
    id: z.uuid(),
    url: z.string(),
    thumbnailUrl: z.string(),
    altText: z.string().nullable(),
    position: z.number().int(),
  })
  .meta({ id: "ProductImage" });

export const productSchema = z
  .object({
    id: z.uuid(),
    storeId: z.uuid(),
    categoryId: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    price: z.string().meta({ example: "29.90" }),
    promotionalPrice: z.string().nullable(),
    sku: z.string().nullable(),
    isAvailable: z.boolean(),
    inStock: z.boolean().meta({ description: "false quando o estoque é controlado e chegou a zero" }),
    isFeatured: z.boolean(),
    isBestSeller: z.boolean(),
    preparationTimeMinutes: z.number().int().nullable(),
    trackStock: z.boolean(),
    stockQuantity: z.number().int().nullable(),
    position: z.number().int(),
    images: z.array(productImageSchema),
    optionGroups: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        minSelections: z.number().int(),
        maxSelections: z.number().int(),
        isActive: z.boolean(),
      }),
    ),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "Product" });
