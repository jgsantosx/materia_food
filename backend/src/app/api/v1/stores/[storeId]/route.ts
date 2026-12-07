import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { storeParamsSchema, updateStoreBodySchema } from "@/modules/stores/stores.schemas";
import { getStore, updateStore } from "@/modules/stores/stores.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId} — dados da loja (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await getStore(await requireStoreAccess(auth, storeId, "store.read")));
});

/** PATCH /api/v1/stores/{storeId} — edita dados, endereço e status da loja (store.settings.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "store.settings.manage");
  const input = await parseJsonBody(request, updateStoreBodySchema);
  return ok(await updateStore(access, input, getClientInfo(request)));
});
