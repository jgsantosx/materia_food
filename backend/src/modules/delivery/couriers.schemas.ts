import { customerPhoneSchema, optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const COURIERS_PER_TENANT = 200;

export const courierParamsSchema = z.object({ storeId: uuidSchema, courierId: uuidSchema });
export const orderCourierParamsSchema = z.object({ storeId: uuidSchema, orderId: uuidSchema });

const courierFields = {
  name: z.string().trim().min(2).max(160).meta({ example: "Carlos Motoboy" }),
  /** Aceita (21) 99999-8888 e normaliza para E.164. */
  phone: customerPhoneSchema,
  vehicleType: optionalText(40).meta({ example: "Moto" }),
  /** Membro da equipe com papel Entregador: vê e atualiza as próprias entregas no painel. */
  userId: uuidSchema.nullable(),
  isActive: z.boolean(),
};

export const createCourierBodySchema = z.object({
  ...courierFields,
  vehicleType: courierFields.vehicleType.optional().default(null),
  userId: courierFields.userId.optional().default(null),
  isActive: courierFields.isActive.optional().default(true),
});
export type CreateCourierInput = z.output<typeof createCourierBodySchema>;

export const updateCourierBodySchema = z
  .object(courierFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, "informe ao menos um campo para alterar");
export type UpdateCourierInput = z.output<typeof updateCourierBodySchema>;

export const assignCourierBodySchema = z.object({
  /** null = remover a atribuição (só antes de sair para entrega). */
  courierId: uuidSchema.nullable(),
});
export type AssignCourierInput = z.output<typeof assignCourierBodySchema>;

// ----------------------------------------------------------------------------- saída

export const courierSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string(),
    vehicleType: z.string().nullable(),
    userId: z.uuid().nullable(),
    userName: z.string().nullable(),
    isActive: z.boolean(),
    activeDeliveries: z.number().int().meta({ description: "Entregas atribuídas ainda não concluídas (todas as lojas da empresa)" }),
    createdAt: z.string(),
  })
  .meta({ id: "Courier" });

export const courierCandidateSchema = z.object({ userId: z.uuid(), name: z.string() }).meta({ id: "CourierCandidate" });
