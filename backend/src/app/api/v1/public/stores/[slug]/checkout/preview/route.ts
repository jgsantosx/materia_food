import { publicCartParamsSchema } from "@/modules/carts/carts.schemas";
import { withGuestCookie } from "@/modules/guest/guest-session";
import { checkoutPreviewBodySchema } from "@/modules/orders/checkout.schemas";
import { previewCheckout } from "@/modules/orders/checkout.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { slug: string };

/** POST /api/v1/public/stores/{slug}/checkout/preview — valores calculados no servidor e impedimentos, sem criar nada. */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicCartParamsSchema);
  const input = await parseJsonBody(request, checkoutPreviewBodySchema);
  const { preview, cookie } = await previewCheckout(slug, request, input);
  return withGuestCookie(ok(preview), cookie);
});
