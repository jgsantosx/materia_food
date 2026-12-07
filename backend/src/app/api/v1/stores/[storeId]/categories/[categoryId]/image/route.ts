import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { categoryParamsSchema } from "@/modules/categories/categories.schemas";
import { removeCategoryImage, setCategoryImage } from "@/modules/categories/categories.service";
import { IMAGE_MAX_BYTES } from "@/modules/media/image-processing";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseFileUpload, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; categoryId: string };

/** PUT /api/v1/stores/{storeId}/categories/{categoryId}/image — multipart, campo "file" (catalog.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, categoryId } = parseParams(params, categoryParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const { data } = await parseFileUpload(request, { maxFileBytes: IMAGE_MAX_BYTES });
  return ok(await setCategoryImage(access, categoryId, data, getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/categories/{categoryId}/image (catalog.manage). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, categoryId } = parseParams(params, categoryParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  return ok(await removeCategoryImage(access, categoryId, getClientInfo(request)));
});
