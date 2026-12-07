import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { productImageParamsSchema, updateImageBodySchema } from "@/modules/products/products.schemas";
import { deleteProductImage, updateProductImage } from "@/modules/products/products.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; productId: string; imageId: string };

/** PATCH /api/v1/stores/{storeId}/products/{productId}/images/{imageId} — texto alternativo (catalog.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId, imageId } = parseParams(params, productImageParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { altText } = await parseJsonBody(request, updateImageBodySchema);
  return ok(await updateProductImage(access, productId, imageId, altText));
});

/** DELETE /api/v1/stores/{storeId}/products/{productId}/images/{imageId} (catalog.manage). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId, imageId } = parseParams(params, productImageParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  await deleteProductImage(access, productId, imageId, getClientInfo(request));
  return noContent();
});
