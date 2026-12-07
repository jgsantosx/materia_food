import { paginationQuerySchema } from "@/shared/http/pagination";
import { uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const customerParamsSchema = z.object({ storeId: uuidSchema, customerId: uuidSchema });

export const listCustomersQuerySchema = paginationQuerySchema.extend({
  /** Parte do nome ou do telefone. */
  q: z.string().trim().min(1).max(100).optional(),
});
export type ListCustomersQuery = z.output<typeof listCustomersQuerySchema>;

const moneyOut = z.string().meta({ example: "129.90" });

export const customerSummarySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string().nullable(),
    ordersCount: z.number().int().meta({ description: "Pedidos nesta loja (exceto cancelados/recusados)" }),
    totalSpent: moneyOut,
    lastOrderAt: z.iso.datetime().nullable(),
    anonymizedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "CustomerSummary" });

export const customerAddressSchema = z
  .object({
    id: z.uuid(),
    street: z.string(),
    number: z.string(),
    complement: z.string().nullable(),
    district: z.string(),
    city: z.string(),
    state: z.string(),
    postalCode: z.string().nullable(),
    reference: z.string().nullable(),
    lastUsedAt: z.iso.datetime(),
  })
  .meta({ id: "CustomerAddress" });

export const customerDetailSchema = customerSummarySchema
  .extend({
    addresses: z.array(customerAddressSchema),
    recentOrders: z.array(
      z.object({ id: z.uuid(), number: z.number().int(), status: z.string(), total: moneyOut, fulfillmentType: z.string(), createdAt: z.iso.datetime() }),
    ),
  })
  .meta({ id: "CustomerDetail" });

/** Anonimização é irreversível: a requisição precisa confirmar explicitamente. */
export const anonymizeCustomerBodySchema = z.object({
  confirmation: z.literal("ANONIMIZAR", { error: 'digite ANONIMIZAR para confirmar' }),
});
