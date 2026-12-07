import { publicCartParamsSchema } from "@/modules/carts/carts.schemas";
import { withGuestCookie } from "@/modules/guest/guest-session";
import { checkoutBodySchema, IDEMPOTENCY_KEY_HEADER, idempotencyKeySchema } from "@/modules/orders/checkout.schemas";
import { placeOrder } from "@/modules/orders/checkout.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { ValidationError } from "@/shared/errors";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { slug: string };

/**
 * POST /api/v1/public/stores/{slug}/orders — fecha o pedido a partir do carrinho
 * do visitante. Exige Idempotency-Key. 201 no pedido novo; 200 (+ Idempotent-Replayed)
 * quando a mesma chave é repetida.
 */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicCartParamsSchema);
  const key = idempotencyKeySchema.safeParse(request.headers.get(IDEMPOTENCY_KEY_HEADER) ?? undefined);
  if (!key.success) {
    throw new ValidationError("Dados inválidos.", [
      { location: "header", path: "Idempotency-Key", message: key.error.issues[0]?.message ?? "cabeçalho inválido" },
    ]);
  }
  const input = await parseJsonBody(request, checkoutBodySchema);
  const { result, cookie } = await placeOrder(slug, request, getClientInfo(request), key.data, input);
  const response = ok(result, { status: result.replayed ? 200 : 201, headers: result.replayed ? { "Idempotent-Replayed": "true" } : undefined });
  return withGuestCookie(response, cookie);
});
