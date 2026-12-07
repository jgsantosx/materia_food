import { userSchema } from "@/modules/auth/auth.schemas";
import { storeSummarySchema } from "@/modules/stores/stores.schemas";
import { personNameSchema, phoneSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const updateMeBodySchema = z
  .object({ name: personNameSchema, phone: phoneSchema.nullable() })
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateMeInput = z.output<typeof updateMeBodySchema>;

const roleSchema = z.object({ key: z.string(), name: z.string() });

export const meSchema = z
  .object({
    user: userSchema,
    platform: z
      .object({ membershipId: z.uuid(), role: roleSchema, permissions: z.array(z.string()) })
      .nullable()
      .meta({ description: "Presente apenas para administradores da plataforma." }),
    memberships: z.array(
      z.object({
        id: z.uuid(),
        role: roleSchema,
        permissions: z.array(z.string()),
        tenant: z.object({ id: z.uuid(), name: z.string(), status: z.enum(["ACTIVE", "SUSPENDED", "CANCELED"]) }),
        restrictedToStoreId: z.uuid().nullable(),
        stores: z.array(storeSummarySchema).meta({ description: "Lojas que este vínculo pode acessar." }),
      }),
    ),
  })
  .meta({ id: "Me" });
