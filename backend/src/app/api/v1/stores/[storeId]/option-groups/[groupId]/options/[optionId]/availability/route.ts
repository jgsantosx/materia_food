import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { optionAvailabilityBodySchema, optionParamsSchema } from "@/modules/option-groups/option-groups.schemas";
import { setOptionAvailability } from "@/modules/option-groups/option-groups.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; groupId: string; optionId: string };

/** PATCH .../options/{optionId}/availability — esgotar/reativar uma opção (catalog.availability.update). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, groupId, optionId } = parseParams(params, optionParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.availability.update");
  const { isAvailable } = await parseJsonBody(request, optionAvailabilityBodySchema);
  return ok(await setOptionAvailability(access, groupId, optionId, isAvailable, getClientInfo(request)));
});
