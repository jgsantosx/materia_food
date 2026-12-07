import { publicScheduleSchema, storeThemeSchema } from "@/modules/stores/stores.schemas";
import { z } from "@/shared/validators/zod";

/** Schemas de SAÍDA do cardápio público (documentação OpenAPI). */

const publicOptionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  additionalPrice: z.string().meta({ example: "4.50" }),
  maxQuantity: z.number().int(),
  isAvailable: z.boolean(),
});

const publicOptionGroupSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  minSelections: z.number().int(),
  maxSelections: z.number().int(),
  isRequired: z.boolean(),
  options: z.array(publicOptionSchema),
});

const publicProductSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    price: z.string().meta({ example: "32.90" }),
    promotionalPrice: z.string().nullable().meta({ example: "27.90" }),
    images: z.array(z.object({ url: z.string(), thumbnailUrl: z.string(), altText: z.string().nullable() })),
    isAvailable: z.boolean().meta({
      description: "Pode ser pedido agora: disponível, com estoque e com os adicionais obrigatórios atendíveis.",
    }),
    isFeatured: z.boolean(),
    isBestSeller: z.boolean(),
    preparationTimeMinutes: z.number().int().nullable(),
    optionGroups: z.array(publicOptionGroupSchema),
  })
  .meta({ id: "PublicProduct" });

export const publicMenuSchema = z
  .object({
    store: z.object({
      id: z.uuid(),
      slug: z.string(),
      name: z.string(),
      description: z.string().nullable(),
      logoUrl: z.string().nullable(),
      bannerUrl: z.string().nullable(),
      phone: z.string().nullable(),
      whatsappNumber: z.string().nullable(),
      address: z.object({
        street: z.string().nullable(),
        number: z.string().nullable(),
        complement: z.string().nullable(),
        district: z.string().nullable(),
        city: z.string().nullable(),
        state: z.string().nullable(),
      }),
      status: z.enum(["ACTIVE", "PAUSED"]),
      isAcceptingOrders: z.boolean(),
      closedMessage: z.string().nullable(),
      schedule: publicScheduleSchema,
      openingHours: z.array(z.object({ dayOfWeek: z.number().int(), opensAt: z.string(), closesAt: z.string() })),
      theme: storeThemeSchema,
      acceptsDelivery: z.boolean(),
      acceptsPickup: z.boolean(),
      minimumOrderAmount: z.string(),
      defaultPreparationMinutes: z.number().int(),
      deliveryFeeMode: z.enum(["NEIGHBORHOOD", "DISTANCE"]).meta({ description: "DISTANCE: o checkout pede a localização do cliente" }),
      acceptedPaymentMethods: z.array(z.string()),
      pickupInstructions: z.string().nullable(),
    }),
    categories: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        description: z.string().nullable(),
        imageUrl: z.string().nullable(),
        thumbnailUrl: z.string().nullable(),
        products: z.array(publicProductSchema),
      }),
    ),
  })
  .meta({ id: "PublicMenu" });
