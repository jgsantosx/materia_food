import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { productAvailabilityBodySchema, productParamsSchema } from "@/modules/products/products.schemas";
import { setProductAvailability } from "@/modules/products/products.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; productId: string };

/** PATCH /api/v1/stores/{storeId}/products/{productId}/availability — esgotar/reativar, estoque (catalog.availability.update). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId } = parseParams(params, productParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.availability.update");
  const input = await parseJsonBody(request, productAvailabilityBodySchema);
  return ok(await setProductAvailability(access, productId, input, getClientInfo(request)));
});
