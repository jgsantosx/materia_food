import { storeSummarySchema } from "@/modules/stores/stores.schemas";
import { createTenantBodySchema, TENANT_STATUSES, tenantEditableFields, tenantSchema } from "@/modules/tenants/tenants.schemas";
import { paginationQuerySchema, sortQuerySchema } from "@/shared/http/pagination";
import { emailSchema, personNameSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const listTenantsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(160).optional().meta({ description: "Busca por nome, razão social ou documento" }),
  status: z.enum(TENANT_STATUSES).optional(),
  sort: sortQuerySchema(["createdAt", "name"], "-createdAt"),
});
export type ListTenantsQuery = z.output<typeof listTenantsQuerySchema>;

export const platformCreateTenantBodySchema = createTenantBodySchema.extend({
  owner: z.object({ name: personNameSchema, email: emailSchema }),
});
export type PlatformCreateTenantInput = z.output<typeof platformCreateTenantBodySchema>;

export const platformUpdateTenantBodySchema = z
  .object({ ...tenantEditableFields, status: z.enum(TENANT_STATUSES) })
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type PlatformUpdateTenantInput = z.output<typeof platformUpdateTenantBodySchema>;

export const platformTenantSchema = tenantSchema.extend({ storesCount: z.number().int() }).meta({ id: "PlatformTenant" });

export const platformTenantDetailsSchema = tenantSchema
  .extend({
    stores: z.array(storeSummarySchema),
    owners: z.array(z.object({ membershipId: z.uuid(), status: z.string(), user: z.object({ id: z.uuid(), name: z.string(), email: z.string() }) })),
  })
  .meta({ id: "PlatformTenantDetails" });
