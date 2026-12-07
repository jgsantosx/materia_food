import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createOptionBodySchema, optionGroupParamsSchema } from "@/modules/option-groups/option-groups.schemas";
import { createOption } from "@/modules/option-groups/option-groups.service";
import { apiHandler } from "@/shared/http/api-handler";
import { created } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; groupId: string };

/** POST /api/v1/stores/{storeId}/option-groups/{groupId}/options — preço adicional como string decimal (catalog.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId } = parseParams(params, optionGroupParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, createOptionBodySchema);
  const option = await createOption(access, groupId, input, getClientInfo(request));
  return created(option, `/api/v1/stores/${storeId}/option-groups/${groupId}/options/${option.id}`);
});
