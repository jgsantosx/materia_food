import {
  coordinateSchema,
  emailSchema,
  hostnameSchema,
  optionalText,
  phoneSchema,
  postalCodeSchema,
  slugSchema,
  stateSchema,
  timezoneSchema,
  uuidSchema,
} from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const storeParamsSchema = z.object({ storeId: uuidSchema });
export const brandingParamsSchema = storeParamsSchema.extend({ image: z.enum(["logo", "banner"]) });
export const publicStoreParamsSchema = z.object({ slug: slugSchema });

const storeNameSchema = z.string().trim().min(2).max(160).meta({ example: "Hamburgueria do Zé — Centro" });

export const createStoreBodySchema = z.object({ name: storeNameSchema, slug: slugSchema });
export type CreateStoreInput = z.output<typeof createStoreBodySchema>;

const addressSchema = z
  .object({
    street: optionalText(200),
    number: optionalText(20),
    complement: optionalText(120),
    district: optionalText(120),
    city: optionalText(120),
    state: stateSchema.nullable(),
    postalCode: postalCodeSchema.nullable(),
  })
  .partial();

/** Status que a própria empresa pode definir. DISABLED é exclusivo da plataforma. */
export const OWNER_STORE_STATUSES = ["DRAFT", "ACTIVE", "PAUSED"] as const;

export const updateStoreBodySchema = z
  .object({
    name: storeNameSchema,
    slug: slugSchema,
    customDomain: hostnameSchema.nullable(),
    status: z.enum(OWNER_STORE_STATUSES),
    description: optionalText(1000),
    phone: phoneSchema.nullable(),
    whatsappNumber: phoneSchema.nullable(),
    email: emailSchema.nullable(),
    timezone: timezoneSchema,
    address: addressSchema,
    latitude: coordinateSchema(90).nullable(),
    longitude: coordinateSchema(180).nullable(),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar")
  .refine((input) => ("latitude" in input) === ("longitude" in input), {
    path: ["longitude"],
    message: "latitude e longitude devem ser informadas juntas",
  });
export type UpdateStoreInput = z.output<typeof updateStoreBodySchema>;

export const platformUpdateStoreBodySchema = z.object({
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "DISABLED"]),
});

// ----------------------------------------------------------------------------- saída

export const storeSummarySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    slug: z.string(),
    status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "DISABLED"]),
  })
  .meta({ id: "StoreSummary" });

export const storeSchema = z
  .object({
    id: z.uuid(),
    tenantId: z.uuid(),
    name: z.string(),
    slug: z.string(),
    customDomain: z.string().nullable(),
    status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "DISABLED"]),
    description: z.string().nullable(),
    logoUrl: z.string().nullable(),
    bannerUrl: z.string().nullable(),
    phone: z.string().nullable(),
    whatsappNumber: z.string().nullable(),
    email: z.string().nullable(),
    timezone: z.string(),
    currency: z.string(),
    address: z.object({
      street: z.string().nullable(),
      number: z.string().nullable(),
      complement: z.string().nullable(),
      district: z.string().nullable(),
      city: z.string().nullable(),
      state: z.string().nullable(),
      postalCode: z.string().nullable(),
    }),
    latitude: z.string().nullable(),
    longitude: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "Store" });
