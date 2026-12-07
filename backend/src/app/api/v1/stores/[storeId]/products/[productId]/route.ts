import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { productParamsSchema, updateProductBodySchema } from "@/modules/products/products.schemas";
import { deleteProduct, getProduct, updateProduct } from "@/modules/products/products.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; productId: string };

/** GET /api/v1/stores/{storeId}/products/{productId} (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId } = parseParams(params, productParamsSchema);
  return ok(await getProduct(await requireStoreAccess(auth, storeId, "store.read"), productId));
});

/** PATCH /api/v1/stores/{storeId}/products/{productId} — edição parcial (catalog.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId } = parseParams(params, productParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, updateProductBodySchema);
  return ok(await updateProduct(access, productId, input, getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/products/{productId} — exclusão lógica (catalog.manage). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId } = parseParams(params, productParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  await deleteProduct(access, productId, getClientInfo(request));
  return noContent();
});
