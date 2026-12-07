import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createDeliveryZoneBodySchema } from "@/modules/delivery/delivery-zones.schemas";
import { createDeliveryZone, listDeliveryZones } from "@/modules/delivery/delivery-zones.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { created, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/delivery-zones — zonas de entrega (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await listDeliveryZones(await requireStoreAccess(auth, storeId, "store.read")));
});

/** POST /api/v1/stores/{storeId}/delivery-zones — cria zona por bairro ou raio (delivery.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "delivery.manage");
  const zone = await createDeliveryZone(access, await parseJsonBody(request, createDeliveryZoneBodySchema));
  return created(zone, `/api/v1/stores/${storeId}/delivery-zones/${zone.id}`);
});
