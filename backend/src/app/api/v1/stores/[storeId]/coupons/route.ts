import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createCouponBodySchema } from "@/modules/coupons/coupons.schemas";
import { createCoupon, listCoupons } from "@/modules/coupons/coupons.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { created, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/coupons — cupons da loja (coupons.manage). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await listCoupons(await requireStoreAccess(auth, storeId, "coupons.manage")));
});

/** POST /api/v1/stores/{storeId}/coupons — cria cupom (coupons.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "coupons.manage");
  const coupon = await createCoupon(access, await parseJsonBody(request, createCouponBodySchema), getClientInfo(request));
  return created(coupon, `/api/v1/stores/${storeId}/coupons/${coupon.id}`);
});
