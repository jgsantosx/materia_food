import { publicCartItemParamsSchema, updateCartItemBodySchema } from "@/modules/carts/carts.schemas";
import { removeCartItem, updateCartItem } from "@/modules/carts/carts.service";
import { withGuestCookie } from "@/modules/guest/guest-session";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { slug: string; itemId: string };

/** PATCH /api/v1/public/stores/{slug}/cart/items/{itemId} — quantidade, adicionais ou observação. */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const { slug, itemId } = parseParams(params, publicCartItemParamsSchema);
  const input = await parseJsonBody(request, updateCartItemBodySchema);
  const { cart, cookie } = await updateCartItem(slug, request, getClientInfo(request), itemId, input);
  return withGuestCookie(ok(cart), cookie);
});

/** DELETE /api/v1/public/stores/{slug}/cart/items/{itemId} — remove o item. */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const { slug, itemId } = parseParams(params, publicCartItemParamsSchema);
  const { cart, cookie } = await removeCartItem(slug, request, getClientInfo(request), itemId);
  return withGuestCookie(ok(cart), cookie);
});
