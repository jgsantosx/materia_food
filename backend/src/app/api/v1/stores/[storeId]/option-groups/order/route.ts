import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { reorderOptionGroupsBodySchema } from "@/modules/option-groups/option-groups.schemas";
import { reorderOptionGroups } from "@/modules/option-groups/option-groups.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { storeId: string };

/** PUT /api/v1/stores/{storeId}/option-groups/order — ordem dos grupos no painel (catalog.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { optionGroupIds } = await parseJsonBody(request, reorderOptionGroupsBodySchema);
  return ok(await reorderOptionGroups(access, optionGroupIds));
});
