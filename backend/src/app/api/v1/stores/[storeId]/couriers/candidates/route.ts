import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { listCourierCandidates } from "@/modules/delivery/couriers.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/couriers/candidates — membros com papel Entregador que podem ser vinculados (delivery.manage). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await listCourierCandidates(await requireStoreAccess(auth, storeId, "delivery.manage")));
});
