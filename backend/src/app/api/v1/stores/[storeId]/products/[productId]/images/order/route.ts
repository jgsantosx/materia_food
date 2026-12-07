import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { productParamsSchema, reorderImagesBodySchema } from "@/modules/products/products.schemas";
import { reorderProductImages } from "@/modules/products/products.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { storeId: string; productId: string };

/** PUT /api/v1/stores/{storeId}/products/{productId}/images/order — a primeira é a foto de capa (catalog.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId } = parseParams(params, productParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { imageIds } = await parseJsonBody(request, reorderImagesBodySchema);
  return ok(await reorderProductImages(access, productId, imageIds));
});
