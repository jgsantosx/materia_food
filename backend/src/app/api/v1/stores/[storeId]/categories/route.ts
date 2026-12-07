import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createCategoryBodySchema } from "@/modules/categories/categories.schemas";
import { createCategory, listCategories } from "@/modules/categories/categories.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { created, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/categories — todas as categorias, na ordem do cardápio (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await listCategories(await requireStoreAccess(auth, storeId, "store.read")));
});

/** POST /api/v1/stores/{storeId}/categories — cria categoria no fim da lista (catalog.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, createCategoryBodySchema);
  const category = await createCategory(access, input, getClientInfo(request));
  return created(category, `/api/v1/stores/${storeId}/categories/${category.id}`);
});
