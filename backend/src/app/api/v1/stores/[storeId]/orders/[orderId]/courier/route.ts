import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { assignCourierBodySchema, orderCourierParamsSchema } from "@/modules/delivery/couriers.schemas";
import { assignCourier } from "@/modules/delivery/couriers.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; orderId: string };

/** PUT /api/v1/stores/{storeId}/orders/{orderId}/courier — atribui/troca/remove o entregador (delivery.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, orderId } = parseParams(params, orderCourierParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "delivery.manage");
  return ok(await assignCourier(access, orderId, await parseJsonBody(request, assignCourierBodySchema), getClientInfo(request)));
});
