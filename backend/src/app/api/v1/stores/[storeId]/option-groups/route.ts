import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createOptionGroupBodySchema } from "@/modules/option-groups/option-groups.schemas";
import { createOptionGroup, listOptionGroups } from "@/modules/option-groups/option-groups.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { created, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/option-groups — grupos de adicionais com as opções (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await listOptionGroups(await requireStoreAccess(auth, storeId, "store.read")));
});

/** POST /api/v1/stores/{storeId}/option-groups — cria grupo (catalog.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, createOptionGroupBodySchema);
  const group = await createOptionGroup(access, input, getClientInfo(request));
  return created(group, `/api/v1/stores/${storeId}/option-groups/${group.id}`);
});
