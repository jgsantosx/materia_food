import { requireTenantAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { createStoreBodySchema } from "@/modules/stores/stores.schemas";
import { createStore, listTenantStores } from "@/modules/stores/stores.service";
import { tenantParamsSchema } from "@/modules/tenants/tenants.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { created, paginated } from "@/shared/http/api-response";
import { paginationQuerySchema } from "@/shared/http/pagination";
import { parseJsonBody, parseParams, parseQuery } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { tenantId: string };

/** GET /api/v1/tenants/{tenantId}/stores — lojas que o membro pode acessar. */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId } = parseParams(params, tenantParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "store.read" });
  const { items, meta } = await listTenantStores(access, parseQuery(request, paginationQuerySchema));
  return paginated(items, meta);
});

/** POST /api/v1/tenants/{tenantId}/stores — cria uma nova loja/unidade (stores.create). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId } = parseParams(params, tenantParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "stores.create", tenantWide: true });
  const input = await parseJsonBody(request, createStoreBodySchema);
  const store = await createStore(access, input, getClientInfo(request));
  return created(store, `/api/v1/stores/${store.id}`);
});
