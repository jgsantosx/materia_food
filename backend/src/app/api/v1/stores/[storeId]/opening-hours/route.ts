import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { getOpeningHours, replaceOpeningHours } from "@/modules/stores/store-schedule.service";
import { replaceOpeningHoursBodySchema, storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/opening-hours — grade semanal e situação agora (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await getOpeningHours(await requireStoreAccess(auth, storeId, "store.read")));
});

/** PUT /api/v1/stores/{storeId}/opening-hours — substitui a grade semanal (store.settings.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "store.settings.manage");
  const input = await parseJsonBody(request, replaceOpeningHoursBodySchema);
  return ok(await replaceOpeningHours(access, input, getClientInfo(request)));
});
