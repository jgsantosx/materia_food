import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { courierParamsSchema, updateCourierBodySchema } from "@/modules/delivery/couriers.schemas";
import { deleteCourier, updateCourier } from "@/modules/delivery/couriers.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; courierId: string };

/** PATCH /api/v1/stores/{storeId}/couriers/{courierId} — altera, ativa/desativa, vincula membro (delivery.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, courierId } = parseParams(params, courierParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "delivery.manage");
  return ok(await updateCourier(access, courierId, await parseJsonBody(request, updateCourierBodySchema), getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/couriers/{courierId} — remove (409 se tiver entrega em andamento). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, courierId } = parseParams(params, courierParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "delivery.manage");
  await deleteCourier(access, courierId, getClientInfo(request));
  return noContent();
});
