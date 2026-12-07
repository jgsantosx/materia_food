import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { optionGroupParamsSchema, reorderOptionsBodySchema } from "@/modules/option-groups/option-groups.schemas";
import { reorderOptions } from "@/modules/option-groups/option-groups.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { storeId: string; groupId: string };

/** PUT /api/v1/stores/{storeId}/option-groups/{groupId}/options/order (catalog.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId } = parseParams(params, optionGroupParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { optionIds } = await parseJsonBody(request, reorderOptionsBodySchema);
  return ok(await reorderOptions(access, groupId, optionIds));
});
