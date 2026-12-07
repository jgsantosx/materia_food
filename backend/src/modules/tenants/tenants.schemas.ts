import { createStoreBodySchema, storeSchema } from "@/modules/stores/stores.schemas";
import { brDocumentSchema, optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const tenantParamsSchema = z.object({ tenantId: uuidSchema });

const tenantNameSchema = z.string().trim().min(2).max(160).meta({ example: "Hamburgueria do Zé" });

export const createTenantBodySchema = z.object({
  name: tenantNameSchema,
  legalName: optionalText(200).optional(),
  document: brDocumentSchema.nullable().optional(),
  store: createStoreBodySchema,
});
export type CreateTenantInput = z.output<typeof createTenantBodySchema>;

/** Campos cadastrais editáveis da empresa (reaproveitados pela plataforma). */
export const tenantEditableFields = {
  name: tenantNameSchema,
  legalName: optionalText(200),
  document: brDocumentSchema.nullable(),
};

export const updateTenantBodySchema = z
  .object(tenantEditableFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateTenantInput = z.output<typeof updateTenantBodySchema>;

export const TENANT_STATUSES = ["ACTIVE", "SUSPENDED", "CANCELED"] as const;

export const tenantSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    legalName: z.string().nullable(),
    document: z.string().nullable().meta({ description: "Visível apenas para quem pode editar a empresa." }),
    status: z.enum(TENANT_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "Tenant" });

export const onboardingResultSchema = z.object({
  tenant: tenantSchema,
  store: storeSchema,
  membership: z.object({ id: z.uuid(), roleKey: z.literal("OWNER") }),
});
