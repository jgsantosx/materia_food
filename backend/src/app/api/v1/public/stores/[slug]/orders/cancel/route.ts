import { publicCartParamsSchema } from "@/modules/carts/carts.schemas";
import { cancelOrderBodySchema } from "@/modules/orders/orders.schemas";
import { cancelOrderByCustomer } from "@/modules/orders/orders.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { slug: string };

/** POST /api/v1/public/stores/{slug}/orders/cancel — o cliente cancela antes de a loja aceitar. */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicCartParamsSchema);
  const { token, reason } = await parseJsonBody(request, cancelOrderBodySchema);
  return ok(await cancelOrderByCustomer(slug, token, reason ?? null, getClientInfo(request)));
});
