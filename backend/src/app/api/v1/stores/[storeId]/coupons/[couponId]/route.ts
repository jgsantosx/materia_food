import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { couponParamsSchema, updateCouponBodySchema } from "@/modules/coupons/coupons.schemas";
import { deleteCoupon, getCoupon, updateCoupon } from "@/modules/coupons/coupons.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; couponId: string };

/** GET /api/v1/stores/{storeId}/coupons/{couponId} (coupons.manage). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, couponId } = parseParams(params, couponParamsSchema);
  return ok(await getCoupon(await requireStoreAccess(auth, storeId, "coupons.manage"), couponId));
});

/** PATCH /api/v1/stores/{storeId}/coupons/{couponId} — altera, ativa ou desativa (coupons.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, couponId } = parseParams(params, couponParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "coupons.manage");
  return ok(await updateCoupon(access, couponId, await parseJsonBody(request, updateCouponBodySchema), getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/coupons/{couponId} — apaga (nunca usado) ou arquiva (com pedidos). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, couponId } = parseParams(params, couponParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "coupons.manage");
  return ok(await deleteCoupon(access, couponId, getClientInfo(request)));
});
