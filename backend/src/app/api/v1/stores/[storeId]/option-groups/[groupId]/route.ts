import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { optionGroupParamsSchema, updateOptionGroupBodySchema } from "@/modules/option-groups/option-groups.schemas";
import { deleteOptionGroup, getOptionGroup, updateOptionGroup } from "@/modules/option-groups/option-groups.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; groupId: string };

/** GET /api/v1/stores/{storeId}/option-groups/{groupId} (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId } = parseParams(params, optionGroupParamsSchema);
  return ok(await getOptionGroup(await requireStoreAccess(auth, storeId, "store.read"), groupId));
});

/** PATCH /api/v1/stores/{storeId}/option-groups/{groupId} — nome, mínimo/máximo, ativo (catalog.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId } = parseParams(params, optionGroupParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, updateOptionGroupBodySchema);
  return ok(await updateOptionGroup(access, groupId, input, getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/option-groups/{groupId} — exclui o grupo e o desvincula dos produtos (catalog.manage). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId } = parseParams(params, optionGroupParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  await deleteOptionGroup(access, groupId, getClientInfo(request));
  return noContent();
});
