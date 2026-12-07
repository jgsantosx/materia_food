import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { IMAGE_MAX_BYTES } from "@/modules/media/image-processing";
import { removeStoreImage, setStoreImage } from "@/modules/stores/store-branding.service";
import { brandingParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseFileUpload, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; image: string };

/** PUT /api/v1/stores/{storeId}/branding/{logo|banner} — multipart, campo "file" (store.settings.manage). */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, image } = parseParams(params, brandingParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "store.settings.manage");
  const { data } = await parseFileUpload(request, { maxFileBytes: IMAGE_MAX_BYTES });
  return ok(await setStoreImage(access, image, data, getClientInfo(request)));
});

/** DELETE /api/v1/stores/{storeId}/branding/{logo|banner} (store.settings.manage). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, image } = parseParams(params, brandingParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "store.settings.manage");
  return ok(await removeStoreImage(access, image, getClientInfo(request)));
});
