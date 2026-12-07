import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createCourierBodySchema } from "@/modules/delivery/couriers.schemas";
import { createCourier, listCouriers } from "@/modules/delivery/couriers.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { created, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/couriers — entregadores da empresa (delivery.manage). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await listCouriers(await requireStoreAccess(auth, storeId, "delivery.manage")));
});

/** POST /api/v1/stores/{storeId}/couriers — cadastra entregador (delivery.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "delivery.manage");
  const courier = await createCourier(access, await parseJsonBody(request, createCourierBodySchema), getClientInfo(request));
  return created(courier, `/api/v1/stores/${storeId}/couriers/${courier.id}`);
});
