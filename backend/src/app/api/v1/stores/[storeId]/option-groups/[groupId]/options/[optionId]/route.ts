import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { optionParamsSchema, updateOptionBodySchema } from "@/modules/option-groups/option-groups.schemas";
import { deleteOption, updateOption } from "@/modules/option-groups/option-groups.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; groupId: string; optionId: string };

/** PATCH /api/v1/stores/{storeId}/option-groups/{groupId}/options/{optionId} (catalog.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId, optionId } = parseParams(params, optionParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, updateOptionBodySchema);
  return ok(await updateOption(access, groupId, optionId, input, getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/option-groups/{groupId}/options/{optionId} — exclusão lógica (catalog.manage). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId, optionId } = parseParams(params, optionParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  await deleteOption(access, groupId, optionId, getClientInfo(request));
  return noContent();
});
