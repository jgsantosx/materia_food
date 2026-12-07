import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { IMAGE_MAX_BYTES } from "@/modules/media/image-processing";
import { imageFieldsSchema, productParamsSchema } from "@/modules/products/products.schemas";
import { addProductImage } from "@/modules/products/products.service";
import { apiHandler } from "@/shared/http/api-handler";
import { created } from "@/shared/http/api-response";
import { parseFileUpload, parseFormFields, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; productId: string };

/** POST /api/v1/stores/{storeId}/products/{productId}/images — multipart: "file" + "altText" opcional (catalog.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, productId } = parseParams(params, productParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "catalog.manage");
  const upload = await parseFileUpload(request, { maxFileBytes: IMAGE_MAX_BYTES });
  const { altText } = parseFormFields(upload.fields, imageFieldsSchema);
  const image = await addProductImage(access, productId, upload.data, altText ?? null, getClientInfo(request));
  return created(image, `/api/v1/stores/${storeId}/products/${productId}/images/${image.id}`);
});
