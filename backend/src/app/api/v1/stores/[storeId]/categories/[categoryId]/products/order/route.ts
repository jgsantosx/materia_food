import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { categoryProductsParamsSchema, reorderProductsBodySchema } from "@/modules/products/products.schemas";
import { reorderProducts } from "@/modules/products/products.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { storeId: string; categoryId: string };

/** PUT /api/v1/stores/{storeId}/categories/{categoryId}/products/order — ordem dos produtos na categoria (catalog.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, categoryId } = parseParams(params, categoryProductsParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { productIds } = await parseJsonBody(request, reorderProductsBodySchema);
  return ok(await reorderProducts(access, categoryId, productIds));
});
