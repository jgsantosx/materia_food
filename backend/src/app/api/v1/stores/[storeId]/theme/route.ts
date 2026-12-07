import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { getStoreTheme, updateStoreTheme } from "@/modules/stores/store-settings.service";
import { storeThemeInputSchema } from "@/modules/stores/store-theme";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/theme — tema da loja virtual com as cores derivadas (store.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  return ok(await getStoreTheme(await requireStoreAccess(auth, storeId, "store.read")));
});

/** PUT /api/v1/stores/{storeId}/theme — define o tema (store.settings.manage). Cores só em #RRGGBB; fundo precisa de contraste AA. */
export const PUT = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "store.settings.manage");
  const input = await parseJsonBody(request, storeThemeInputSchema);
  return ok(await updateStoreTheme(access, input, getClientInfo(request)));
});
