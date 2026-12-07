import { moneySchema, optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const DELIVERY_ZONES_PER_STORE = 100;

export const deliveryZoneParamsSchema = z.object({ storeId: uuidSchema, zoneId: uuidSchema });

const neighborhoodsSchema = z
  .array(z.string().trim().min(2).max(120))
  .min(1, "informe ao menos um bairro")
  .max(200)
  .meta({ example: ["Centro", "Laranjeiras"] });

/** Raio em km como string decimal (até 3 casas), sem float no banco. */
const distanceSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}(?:[.,]\d{1,3})?$/, 'use o formato "5.5" (km, até 3 casas)')
  .transform((value) => value.replace(",", "."))
  .refine((value) => Number(value) > 0 && Number(value) <= 100, "o raio deve ser maior que 0 e no máximo 100 km")
  .meta({ type: "string", example: "5.5" });

const zoneFields = {
  name: z.string().trim().min(1).max(120).meta({ example: "Zona Sul" }),
  neighborhoods: neighborhoodsSchema,
  city: optionalText(120),
  maxDistanceKm: distanceSchema,
  fee: moneySchema,
  minimumOrderAmount: moneySchema.nullable(),
  freeDeliveryFrom: moneySchema.nullable(),
  estimatedMinMinutes: z.number().int().min(1).max(300),
  estimatedMaxMinutes: z.number().int().min(1).max(600),
  isActive: z.boolean(),
};

export function zoneRuleIssues(state: {
  type: "NEIGHBORHOOD" | "RADIUS";
  neighborhoods: readonly string[];
  maxDistanceKm: string | null;
  estimatedMinMinutes: number;
  estimatedMaxMinutes: number;
}): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];
  if (state.type === "NEIGHBORHOOD" && state.neighborhoods.length === 0) issues.push({ path: "neighborhoods", message: "informe ao menos um bairro" });
  if (state.type === "RADIUS" && !state.maxDistanceKm) issues.push({ path: "maxDistanceKm", message: "informe o raio em km" });
  if (state.estimatedMaxMinutes < state.estimatedMinMinutes) {
    issues.push({ path: "estimatedMaxMinutes", message: "o tempo máximo deve ser maior ou igual ao mínimo" });
  }
  return issues;
}

export const createDeliveryZoneBodySchema = z
  .discriminatedUnion("type", [
    z.object({
      type: z.literal("NEIGHBORHOOD"),
      name: zoneFields.name,
      neighborhoods: zoneFields.neighborhoods,
      city: zoneFields.city.optional(),
      fee: zoneFields.fee,
      minimumOrderAmount: zoneFields.minimumOrderAmount.optional(),
      freeDeliveryFrom: zoneFields.freeDeliveryFrom.optional(),
      estimatedMinMinutes: zoneFields.estimatedMinMinutes,
      estimatedMaxMinutes: zoneFields.estimatedMaxMinutes,
      isActive: zoneFields.isActive.default(true),
    }),
    z.object({
      type: z.literal("RADIUS"),
      name: zoneFields.name,
      maxDistanceKm: zoneFields.maxDistanceKm,
      fee: zoneFields.fee,
      minimumOrderAmount: zoneFields.minimumOrderAmount.optional(),
      freeDeliveryFrom: zoneFields.freeDeliveryFrom.optional(),
      estimatedMinMinutes: zoneFields.estimatedMinMinutes,
      estimatedMaxMinutes: zoneFields.estimatedMaxMinutes,
      isActive: zoneFields.isActive.default(true),
    }),
  ])
  .superRefine((input, context) => {
    for (const issue of zoneRuleIssues({
      type: input.type,
      neighborhoods: input.type === "NEIGHBORHOOD" ? input.neighborhoods : [],
      maxDistanceKm: input.type === "RADIUS" ? input.maxDistanceKm : null,
      estimatedMinMinutes: input.estimatedMinMinutes,
      estimatedMaxMinutes: input.estimatedMaxMinutes,
    })) {
      context.addIssue({ code: "custom", path: [issue.path], message: issue.message });
    }
  });
export type CreateDeliveryZoneInput = z.output<typeof createDeliveryZoneBodySchema>;

/** Edição parcial; o tipo da zona não muda (crie outra). Regras conferidas no estado final, no service. */
export const updateDeliveryZoneBodySchema = z
  .object(zoneFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateDeliveryZoneInput = z.output<typeof updateDeliveryZoneBodySchema>;

const moneyOut = z.string().meta({ example: "7.00" });

export const deliveryZoneSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    type: z.enum(["NEIGHBORHOOD", "RADIUS"]),
    neighborhoods: z.array(z.string()),
    city: z.string().nullable(),
    maxDistanceKm: z.string().nullable(),
    fee: moneyOut,
    minimumOrderAmount: moneyOut.nullable(),
    freeDeliveryFrom: moneyOut.nullable(),
    estimatedMinMinutes: z.number().int(),
    estimatedMaxMinutes: z.number().int(),
    isActive: z.boolean(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "DeliveryZone" });
