import { TEAM_ROLE_KEYS } from "@/modules/access/permissions";
import { storeSummarySchema } from "@/modules/stores/stores.schemas";
import { paginationQuerySchema } from "@/shared/http/pagination";
import { emailSchema, personNameSchema, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const membersParamsSchema = z.object({ tenantId: uuidSchema });
export const memberParamsSchema = z.object({ tenantId: uuidSchema, membershipId: uuidSchema });

const roleKeySchema = z.enum(TEAM_ROLE_KEYS).meta({ description: "OWNER sempre tem acesso à empresa inteira." });

export const listMembersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["INVITED", "ACTIVE", "REVOKED"]).optional(),
  roleKey: roleKeySchema.optional(),
  storeId: uuidSchema.optional(),
});
export type ListMembersQuery = z.output<typeof listMembersQuerySchema>;

export const inviteMemberBodySchema = z
  .object({
    email: emailSchema,
    name: personNameSchema,
    roleKey: roleKeySchema,
    storeId: uuidSchema.nullable().optional().meta({ description: "Restringe o acesso a uma loja. Omitido/null = todas." }),
  })
  .refine((input) => !(input.roleKey === "OWNER" && input.storeId), {
    path: ["storeId"],
    message: "o proprietário (OWNER) não pode ser restrito a uma loja",
  });
export type InviteMemberInput = z.output<typeof inviteMemberBodySchema>;

export const updateMemberBodySchema = z
  .object({ roleKey: roleKeySchema, storeId: uuidSchema.nullable() })
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe roleKey e/ou storeId");
export type UpdateMemberInput = z.output<typeof updateMemberBodySchema>;

export const memberSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(["INVITED", "ACTIVE", "REVOKED"]),
    role: z.object({ key: z.string(), name: z.string() }),
    store: storeSummarySchema.nullable(),
    user: z.object({ id: z.uuid(), name: z.string(), email: z.string() }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "Member" });
