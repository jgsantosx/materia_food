import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { deliveryZoneParamsSchema, updateDeliveryZoneBodySchema } from "@/modules/delivery/delivery-zones.schemas";
import { deleteDeliveryZone, getDeliveryZone, updateDeliveryZone } from "@/modules/delivery/delivery-zones.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { storeId: string; zoneId: string };

/** GET /api/v1/stores/{storeId}/delivery-zones/{zoneId} (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, zoneId } = parseParams(params, deliveryZoneParamsSchema);
  return ok(await getDeliveryZone(await requireStoreAccess(auth, storeId, "store.read"), zoneId));
});

/** PATCH /api/v1/stores/{storeId}/delivery-zones/{zoneId} (delivery.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, zoneId } = parseParams(params, deliveryZoneParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "delivery.manage");
  return ok(await updateDeliveryZone(access, zoneId, await parseJsonBody(request, updateDeliveryZoneBodySchema)));
});

/** DELETE /api/v1/stores/{storeId}/delivery-zones/{zoneId} — exclusão lógica (delivery.manage). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, zoneId } = parseParams(params, deliveryZoneParamsSchema);
  await deleteDeliveryZone(await requireStoreAccess(auth, storeId, "delivery.manage"), zoneId);
  return noContent();
});
