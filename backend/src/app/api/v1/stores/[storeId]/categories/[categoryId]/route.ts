import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { categoryParamsSchema, updateCategoryBodySchema } from "@/modules/categories/categories.schemas";
import { deleteCategory, getCategory, updateCategory } from "@/modules/categories/categories.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; categoryId: string };

/** GET /api/v1/stores/{storeId}/categories/{categoryId} (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, categoryId } = parseParams(params, categoryParamsSchema);
  return ok(await getCategory(await requireStoreAccess(auth, storeId, "store.read"), categoryId));
});

/** PATCH /api/v1/stores/{storeId}/categories/{categoryId} — nome, descrição, ativa/inativa (catalog.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, categoryId } = parseParams(params, categoryParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const input = await parseJsonBody(request, updateCategoryBodySchema);
  return ok(await updateCategory(access, categoryId, input, getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/categories/{categoryId} — só categoria vazia (409 CATEGORY_NOT_EMPTY). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, categoryId } = parseParams(params, categoryParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  await deleteCategory(access, categoryId, getClientInfo(request));
  return noContent();
});
