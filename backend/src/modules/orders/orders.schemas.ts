import { OrderStatus } from "@/generated/prisma/enums";
import { paginationQuerySchema, sortQuerySchema } from "@/shared/http/pagination";
import { optionalText, uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

import { REASON_REQUIRED } from "./order-state";

export const orderParamsSchema = z.object({ storeId: uuidSchema, orderId: uuidSchema });

const statusSchema = z.enum(Object.values(OrderStatus) as [OrderStatus, ...OrderStatus[]]);

export const listOrdersQuerySchema = paginationQuerySchema.extend({
  /** Um ou mais status separados por vírgula, ou os grupos `active` / `finished`. */
  status: z
    .string()
    .trim()
    .transform((value, context) => {
      if (value === "active" || value === "finished") return value;
      const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
      const parsed = z.array(statusSchema).min(1).safeParse(parts);
      if (!parsed.success) {
        context.addIssue({ code: "custom", message: "status inválido (use active, finished ou status separados por vírgula)" });
        return z.NEVER;
      }
      return parsed.data;
    })
    .optional(),
  fulfillmentType: z.enum(["DELIVERY", "PICKUP"]).optional(),
  /** Número do pedido ou parte do nome do cliente. */
  q: z.string().trim().min(1).max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  sort: sortQuerySchema(["createdAt", "number"], "-createdAt"),
});
export type ListOrdersQuery = z.output<typeof listOrdersQuerySchema>;

export const changeOrderStatusBodySchema = z
  .object({
    status: statusSchema,
    reason: optionalText(500).optional(),
    /** Versão que a tela mostrava; se outra pessoa alterou o pedido antes, 409. */
    expectedVersion: z.number().int().min(0).optional(),
  })
  .refine((input) => !REASON_REQUIRED.has(input.status) || Boolean(input.reason), {
    path: ["reason"],
    message: "informe o motivo",
  });
export type ChangeOrderStatusInput = z.output<typeof changeOrderStatusBodySchema>;

export const trackOrderBodySchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "token inválido"),
});

export const cancelOrderBodySchema = trackOrderBodySchema.extend({
  reason: optionalText(500).optional(),
});

// ----------------------------------------------------------------------------- saída

const moneyOut = z.string().meta({ example: "29.90" });

export const orderItemSchema = z
  .object({
    productId: z.uuid(),
    name: z.string(),
    quantity: z.number().int(),
    notes: z.string().nullable(),
    unitPrice: moneyOut,
    optionsTotal: moneyOut,
    totalPrice: moneyOut,
    options: z.array(z.object({ groupName: z.string(), name: z.string(), quantity: z.number().int(), unitPrice: moneyOut })),
  })
  .meta({ id: "OrderItem" });

const amounts = {
  subtotal: moneyOut,
  discountTotal: moneyOut,
  deliveryFee: moneyOut,
  total: moneyOut,
  changeFor: moneyOut.nullable(),
};
const timestamps = {
  createdAt: z.iso.datetime(),
  placedAt: z.iso.datetime().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  readyAt: z.iso.datetime().nullable(),
  dispatchedAt: z.iso.datetime().nullable(),
  deliveredAt: z.iso.datetime().nullable(),
  canceledAt: z.iso.datetime().nullable(),
};
const enums = {
  status: statusSchema,
  fulfillmentType: z.enum(["DELIVERY", "PICKUP"]),
  paymentMethod: z.string().meta({ example: "CASH" }),
  paymentStatus: z.string().meta({ example: "PENDING" }),
};

export const orderTrackingSchema = z
  .object({
    number: z.number().int(),
    ...enums,
    customerFirstName: z.string(),
    items: z.array(orderItemSchema),
    ...amounts,
    couponCode: z.string().nullable(),
    notes: z.string().nullable(),
    estimatedMinutes: z.number().int().nullable(),
    deliveryArea: z.object({ district: z.string(), city: z.string() }).nullable(),
    canCancel: z.boolean(),
    cancellationReason: z.string().nullable(),
    timeline: z.array(z.object({ status: statusSchema, at: z.iso.datetime() })),
    ...timestamps,
    store: z.object({
      name: z.string(),
      slug: z.string(),
      phone: z.string().nullable(),
      whatsappNumber: z.string().nullable(),
      address: z.record(z.string(), z.string().nullable()),
      pickupInstructions: z.string().nullable(),
    }),
  })
  .meta({ id: "OrderTracking" });

export const placedOrderSchema = z
  .object({
    order: orderTrackingSchema,
    trackingToken: z.string().meta({ description: "Guarde-o: é a única forma de acompanhar o pedido sem conta. Devolvido de novo em repetições com a mesma Idempotency-Key." }),
    replayed: z.boolean(),
  })
  .meta({ id: "PlacedOrder" });

export const orderListItemSchema = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    version: z.number().int(),
    ...enums,
    customerName: z.string(),
    district: z.string().nullable(),
    total: moneyOut,
    discountTotal: moneyOut,
    couponCode: z.string().nullable(),
    itemsCount: z.number().int(),
    items: z.array(orderItemSchema),
    notes: z.string().nullable(),
    estimatedMinutes: z.number().int().nullable(),
    delivery: z
      .object({ status: z.string(), courierId: z.uuid().nullable(), courierName: z.string().nullable(), failureReason: z.string().nullable() })
      .nullable(),
    createdAt: z.iso.datetime(),
    confirmedAt: z.iso.datetime().nullable().meta({ description: "Entrada na cozinha (aceite)" }),
    readyAt: z.iso.datetime().nullable(),
    dispatchedAt: z.iso.datetime().nullable(),
    deliveredAt: z.iso.datetime().nullable(),
    allowedTransitions: z.array(statusSchema).meta({ description: "Próximos status que o membro logado pode aplicar" }),
  })
  .meta({ id: "OrderListItem" });

export const staffOrderSchema = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    version: z.number().int(),
    ...enums,
    customer: z.object({ id: z.uuid(), name: z.string(), phone: z.string().nullable().meta({ description: "Só para quem atende ou entrega" }) }),
    items: z.array(orderItemSchema),
    ...amounts,
    couponCode: z.string().nullable(),
    notes: z.string().nullable(),
    estimatedMinutes: z.number().int().nullable(),
    delivery: z
      .object({
        status: z.string(),
        courier: z.object({ id: z.uuid(), name: z.string(), phone: z.string().nullable() }).nullable(),
        assignedAt: z.iso.datetime().nullable(),
        pickedUpAt: z.iso.datetime().nullable(),
        failedAt: z.iso.datetime().nullable(),
        failureReason: z.string().nullable(),
        zoneName: z.string().nullable(),
        fee: moneyOut,
        distanceKm: z.string().nullable(),
        district: z.string(),
        city: z.string(),
        address: z.record(z.string(), z.string().nullable()).nullable().meta({ description: "Só para quem atende ou entrega" }),
      })
      .nullable(),
    payments: z.array(
      z.object({ id: z.uuid(), provider: z.string(), method: z.string(), status: z.string(), amount: moneyOut, approvedAt: z.iso.datetime().nullable(), createdAt: z.iso.datetime() }),
    ),
    history: z.array(
      z.object({
        fromStatus: statusSchema.nullable(),
        toStatus: statusSchema,
        actorType: z.string(),
        actorName: z.string(),
        reason: z.string().nullable(),
        createdAt: z.iso.datetime(),
      }),
    ),
    allowedTransitions: z.array(statusSchema),
    cancellationReason: z.string().nullable(),
    ...timestamps,
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "StaffOrder" });
