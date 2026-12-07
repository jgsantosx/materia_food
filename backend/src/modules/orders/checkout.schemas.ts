import { PaymentMethod } from "@/generated/prisma/enums";
import { cartSchema } from "@/modules/carts/carts.schemas";
import { couponCodeSchema } from "@/modules/coupons/coupons.schemas";
import {
  coordinateSchema,
  customerPhoneSchema,
  moneySchema,
  optionalText,
  personNameSchema,
  postalCodeSchema,
  stateSchema,
} from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const IDEMPOTENCY_KEY_HEADER = "idempotency-key";
export const idempotencyKeySchema = z
  .string({ error: "envie o cabeçalho Idempotency-Key (ex.: um UUID gerado ao abrir a revisão do pedido)" })
  .regex(/^[A-Za-z0-9_-]{16,100}$/, "Idempotency-Key: 16 a 100 caracteres (letras, números, - e _)");

export const checkoutAddressSchema = z
  .object({
    street: z.string().trim().min(2).max(200).meta({ example: "Rua das Laranjeiras" }),
    number: z.string().trim().min(1).max(20).meta({ example: "120" }),
    complement: optionalText(120).optional(),
    district: z.string().trim().min(2).max(120).meta({ example: "Laranjeiras" }),
    city: z.string().trim().min(2).max(120).meta({ example: "Rio de Janeiro" }),
    state: stateSchema.meta({ example: "RJ" }),
    postalCode: postalCodeSchema.nullable().optional(),
    reference: optionalText(255).optional(),
    /** Do navegador ("usar minha localização"); exigidas quando a loja cobra por distância. */
    latitude: coordinateSchema(90).optional(),
    longitude: coordinateSchema(180).optional(),
  })
  .refine((address) => (address.latitude === undefined) === (address.longitude === undefined), {
    path: ["longitude"],
    message: "latitude e longitude devem ser informadas juntas",
  });
export type CheckoutAddress = z.output<typeof checkoutAddressSchema>;

const fulfillmentTypeSchema = z.enum(["DELIVERY", "PICKUP"]);
const paymentMethodSchema = z.enum(Object.values(PaymentMethod) as [PaymentMethod, ...PaymentMethod[]]);

function requireAddressForDelivery(input: { fulfillmentType: string; address?: unknown }, context: z.RefinementCtx) {
  if (input.fulfillmentType === "DELIVERY" && !input.address) {
    context.addIssue({ code: "custom", path: ["address"], message: "informe o endereço de entrega" });
  }
}

function changeOnlyForCash(input: { paymentMethod?: string; changeFor?: string | null }, context: z.RefinementCtx) {
  if (input.changeFor && input.paymentMethod !== "CASH") {
    context.addIssue({ code: "custom", path: ["changeFor"], message: "troco só se aplica a pagamento em dinheiro" });
  }
}

export const checkoutPreviewBodySchema = z
  .object({
    fulfillmentType: fulfillmentTypeSchema,
    address: checkoutAddressSchema.optional(),
    paymentMethod: paymentMethodSchema.optional(),
    changeFor: moneySchema.nullable().optional(),
    /** Cupom digitado (Fase 5). O desconto é calculado no servidor. */
    couponCode: couponCodeSchema.optional(),
  })
  .superRefine((input, context) => {
    requireAddressForDelivery(input, context);
    changeOnlyForCash(input, context);
  });
export type CheckoutPreviewInput = z.output<typeof checkoutPreviewBodySchema>;

export const checkoutBodySchema = z
  .object({
    customer: z.object({ name: personNameSchema, phone: customerPhoneSchema }),
    fulfillmentType: fulfillmentTypeSchema,
    address: checkoutAddressSchema.optional(),
    paymentMethod: paymentMethodSchema,
    changeFor: moneySchema.nullable().optional(),
    notes: optionalText(500).optional(),
    couponCode: couponCodeSchema.optional(),
    /** Total que o cliente viu na revisão. Se o servidor calcular outro valor, o pedido não é criado (409). */
    expectedTotal: moneySchema,
  })
  .superRefine((input, context) => {
    requireAddressForDelivery(input, context);
    changeOnlyForCash(input, context);
  });
export type CheckoutInput = z.output<typeof checkoutBodySchema>;

// ----------------------------------------------------------------------------- saída

const moneyOut = z.string().meta({ example: "29.90" });

export const checkoutIssueSchema = z.object({ code: z.string(), message: z.string() }).meta({ id: "CheckoutIssue" });

export const checkoutPreviewSchema = z
  .object({
    cart: cartSchema,
    fulfillmentType: fulfillmentTypeSchema,
    subtotal: moneyOut,
    discountTotal: moneyOut,
    deliveryFee: moneyOut,
    total: moneyOut,
    minimumOrderAmount: moneyOut,
    estimatedMinutes: z.number().int(),
    deliveryZone: z.object({ name: z.string(), estimatedMinMinutes: z.number().int(), estimatedMaxMinutes: z.number().int() }).nullable(),
    coupon: z.object({ code: z.string(), discount: moneyOut }).nullable().meta({ description: "Cupom aplicado (null se não informado ou inválido — ver issues COUPON_*)" }),
    canPlaceOrder: z.boolean(),
    issues: z.array(checkoutIssueSchema),
  })
  .meta({ id: "CheckoutPreview" });
