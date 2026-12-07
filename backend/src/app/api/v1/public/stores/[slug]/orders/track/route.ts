import { publicCartParamsSchema } from "@/modules/carts/carts.schemas";
import { trackOrderBodySchema } from "@/modules/orders/orders.schemas";
import { trackOrder } from "@/modules/orders/orders.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { slug: string };

/**
 * POST /api/v1/public/stores/{slug}/orders/track — andamento do pedido pelo token.
 * POST (e não GET) para o token não aparecer em URLs, logs de acesso nem Referer.
 */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicCartParamsSchema);
  const { token } = await parseJsonBody(request, trackOrderBodySchema);
  return ok(await trackOrder(slug, token, getClientInfo(request)));
});
