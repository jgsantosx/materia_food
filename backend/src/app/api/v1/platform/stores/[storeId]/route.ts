import { requirePlatformAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { platformUpdateStoreBodySchema, storeParamsSchema } from "@/modules/stores/stores.schemas";
import { platformSetStoreStatus } from "@/modules/stores/stores.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** PATCH /api/v1/platform/stores/{storeId} — altera o status de qualquer loja (inclusive DISABLED). */
export const PATCH = apiHandler<{ storeId: string }>(async (request, { params }) => {
  const auth = await requireSession(request);
  const platform = await requirePlatformAccess(auth, "platform.stores.manage");
  const { storeId } = parseParams(params, storeParamsSchema);
  const { status } = await parseJsonBody(request, platformUpdateStoreBodySchema);
  return ok(await platformSetStoreStatus(platform, storeId, status, getClientInfo(request)));
});
