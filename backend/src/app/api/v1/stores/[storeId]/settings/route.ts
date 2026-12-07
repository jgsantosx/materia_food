import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { getStoreSettings, updateStoreSettings } from "@/modules/stores/store-settings.service";
import { storeParamsSchema, updateStoreSettingsBodySchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/settings — configurações de pedidos (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await getStoreSettings(await requireStoreAccess(auth, storeId, "store.read")));
});

/** PATCH /api/v1/stores/{storeId}/settings — altera as configurações de pedidos (store.settings.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "store.settings.manage");
  const input = await parseJsonBody(request, updateStoreSettingsBodySchema);
  return ok(await updateStoreSettings(access, input, getClientInfo(request)));
});
