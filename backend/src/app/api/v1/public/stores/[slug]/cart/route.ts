import { publicCartParamsSchema } from "@/modules/carts/carts.schemas";
import { clearCart, getCart } from "@/modules/carts/carts.service";
import { withGuestCookie } from "@/modules/guest/guest-session";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";

type Params = { slug: string };

/** GET /api/v1/public/stores/{slug}/cart — carrinho do visitante, revalidado com o catálogo atual. */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicCartParamsSchema);
  const { cart, cookie } = await getCart(slug, request);
  return withGuestCookie(ok(cart), cookie);
});

/** DELETE /api/v1/public/stores/{slug}/cart — esvazia o carrinho. */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicCartParamsSchema);
  const { cart, cookie } = await clearCart(slug, request);
  return withGuestCookie(ok(cart), cookie);
});
