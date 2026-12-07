import { addCartItemBodySchema, publicCartParamsSchema } from "@/modules/carts/carts.schemas";
import { addCartItem } from "@/modules/carts/carts.service";
import { withGuestCookie } from "@/modules/guest/guest-session";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { slug: string };

/** POST /api/v1/public/stores/{slug}/cart/items — adiciona um item (cria a sessão de visitante se preciso). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicCartParamsSchema);
  const input = await parseJsonBody(request, addCartItemBodySchema);
  const { cart, cookie } = await addCartItem(slug, request, getClientInfo(request), input);
  return withGuestCookie(ok(cart), cookie);
});
