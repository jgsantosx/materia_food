import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createProductBodySchema, listProductsQuerySchema } from "@/modules/products/products.schemas";
import { createProduct, listProducts } from "@/modules/products/products.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { created, paginated } from "@/shared/http/api-response";
import { parseJsonBody, parseParams, parseQuery } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/products — paginado, filtros categoryId/q/isAvailable/isFeatured (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "store.read");
  const { items, meta } = await listProducts(access, parseQuery(request, listProductsQuerySchema));
  return paginated(items, meta);
});

/** POST /api/v1/stores/{storeId}/products — preços como string decimal ("29.90") (catalog.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, createProductBodySchema);
  const product = await createProduct(access, input, getClientInfo(request));
  return created(product, `/api/v1/stores/${storeId}/products/${product.id}`);
});
