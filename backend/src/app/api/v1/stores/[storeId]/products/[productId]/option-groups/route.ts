import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { productOptionGroupsBodySchema, productParamsSchema } from "@/modules/products/products.schemas";
import { setProductOptionGroups } from "@/modules/products/products.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; productId: string };

/** PUT /api/v1/stores/{storeId}/products/{productId}/option-groups — grupos usados e sua ordem (catalog.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId } = parseParams(params, productParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { optionGroupIds } = await parseJsonBody(request, productOptionGroupsBodySchema);
  return ok(await setProductOptionGroups(access, productId, optionGroupIds, getClientInfo(request)));
});
