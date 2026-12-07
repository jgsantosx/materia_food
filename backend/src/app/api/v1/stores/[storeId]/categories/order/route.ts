import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { reorderCategoriesBodySchema } from "@/modules/categories/categories.schemas";
import { reorderCategories } from "@/modules/categories/categories.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";

type Params = { storeId: string };

/** PUT /api/v1/stores/{storeId}/categories/order — nova ordem (lista completa de IDs) (catalog.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { categoryIds } = await parseJsonBody(request, reorderCategoriesBodySchema);
  return ok(await reorderCategories(access, categoryIds));
});
